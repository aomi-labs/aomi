"""Give one GitHub Actions run attempt its Daytona runners.

A repository's `ci-daytona-runners.yml` starts this for every requested run.
For each queued job whose only label is this run's Daytona label it forks one
sandbox from the repository's newest seed (or boots the base image) and
registers one GitHub JIT runner in it. The runner takes one job and exits; its
wrapper then deletes the sandbox with a token that can delete only that
sandbox. A hard sandbox lifetime bounds everything else.

A seed is a stopped, persistent sandbox holding main's warm caches. A run of
the seed workflow on main refreshes a fork of the previous seed; when its job
succeeds that sandbox is sanitized, stopped and sealed as the newest seed.

This process holds no state outside one run attempt. It exits once no
non-Daytona job is left that could still queue a Daytona job.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import json
import os
import re
import sys
import threading
import time

# A fork keeps its seed's size, so there is one size. Daytona counts cores of
# two vCPUs. Runners with one label are interchangeable across runs, so seed
# runners, and every runner of a public repository, join an organization
# runner group that only trusted workflows on main can use (--runner-group).
LABEL = "daytona-16vcpu-ubuntu-2404"
SEED_LABEL = f"{LABEL}-seed"
CORES = 8
MEMORY_GIB = 32
# Sealed seeds kept; older ones are deleted once a new one is sealed.
SEED_KEEP = 2
# Daytona caps a lifetime at a day, and a start re-arms it: a sealed seed's
# lifetime stops it, which it already is. Jobs ignore a seed older than
# SEED_MAX_AGE_SECONDS and boot the base image cold; the next seal deletes it.
SEED_LIFETIME_SECONDS = 86400
SEED_MAX_AGE_SECONDS = 7 * 86400
# A seed refresh forks the previous seed until this many refreshes have piled
# up old dependency versions and BuildKit layers, or its disk is this full;
# then it starts cold from the base image.
SEED_GENERATIONS = 7
SEED_DISK_PERCENT = 70
SEED_WORKFLOW = ".github/workflows/ci-daytona-seed.yml"
MAIN_EVENTS = {"push", "schedule", "workflow_dispatch"}
# Repository -> workflow file -> events whose runs may use Daytona job runners.
# Pull requests from forks are refused below; other events must run on main.
WORKFLOWS = {
    "aomi-labs/product-mono": {
        ".github/workflows/ci-core.yml": {"pull_request"},
        ".github/workflows/publish-repowiki.yml": MAIN_EVENTS,
    },
    "aomi-labs/aomi": {".github/workflows/ci.yml": {"pull_request"}},
}
MAX_SANDBOXES = 30
LIFETIME_SECONDS = 2 * 3600
POLL_SECONDS = 10
# Exit only after the run has looked finished for this long: GitHub creates a
# dependent job a moment after its needs complete.
SETTLE_SECONDS = 30
# A sandbox whose runner GitHub has not listed by then failed to start.
BOOT_SECONDS = 600
# A fork starts in about five seconds; now and then Daytona leaves one stopped,
# and a fresh fork starts at once.
START_SECONDS = 45
# GitHub marks a runner busy a moment before the jobs API shows its job
# started. A busy runner whose job is not visible yet covers a queued job for
# this long; after that it is taken to run another run's job.
ASSIGN_SECONDS = 60
# Failed attempts with queued work trigger the separate recovery job.
MAX_LAUNCH_FAILURES = 5
DAYTONA_API = "https://api.daytona.com"
GITHUB_API = "https://api.github.com"

RUNNER_START = """set -u
IFS= read -r jit
IFS= read -r token || token=
# Ubuntu's git first: the sandbox agent's /usr/local/bin/git has no submodule
# command, which actions/checkout runs.
export PATH="$HOME/.cargo/bin:/opt/node/bin:/usr/bin:/bin:/usr/local/bin"
# GitHub's runners' pnpm store path: an Actions cache entry matches only the
# paths it was saved with, so this shares main's pnpm cache with PR jobs.
export npm_config_store_dir=/home/runner/.local/share/pnpm/store
./run.sh --jitconfig "$jit"
status=$?
if [ -n "$token" ]; then
  curl -fsS -m 30 --retry 5 --retry-all-errors -o /dev/null -X DELETE \\
    -H "Authorization: Bearer $token" "$1/sandboxes/$2"
fi
exit "$status"
"""
# The runner joins the docker group in the image; the socket appears at boot.
# A configured docker-container builder makes useblacksmith/setup-docker-builder
# use it: that action's own fallback builder points BuildKit's DNS at a
# systemd-resolved the sandbox does not run. A seed's fork already has the
# builder, with main's BuildKit state. Garbage collection is off so that the
# seed keeps every image's Cargo cache mounts: by default BuildKit keeps about
# a tenth of the disk. A seed's growth is bounded by SEED_GENERATIONS and
# SEED_DISK_PERCENT instead, and job sandboxes are discarded.
DOCKER_PREFLIGHT = """set -eu
install -d -o ci-runner -g ci-runner /home/runner
chgrp docker /var/run/docker.sock
chmod 0660 /var/run/docker.sock
runuser -u ci-runner -- docker version --format '{{.Server.APIVersion}}'
if ! runuser -u ci-runner -- docker buildx inspect daytona >/dev/null 2>&1; then
  printf '[worker.oci]\n  gc = false\n' > /etc/buildkitd-daytona.toml
  runuser -u ci-runner -- docker buildx create --name daytona --driver docker-container \\
    --buildkitd-config /etc/buildkitd-daytona.toml --use >/dev/null
fi
"""
# Before a seed is sealed: drop the runner registration, the job's scratch
# state with the tests' files in /tmp, and every container but the BuildKit
# builder, with their networks and anonymous volumes (the test database).
# Refuse a seed that kept a credential. Keep the checkout, tool cache,
# downloaded actions, package caches, warm target and BuildKit state. Prints
# the disk's used percentage.
SEED_CLEANUP = """set -eu
cd /opt/actions-runner
rm -rf .runner .credentials .credentials_rsaparams _diag _work/_temp
find /tmp -mindepth 1 -maxdepth 1 -user ci-runner -exec rm -rf {} +
for container in $(docker ps -aq); do
  case "$(docker inspect --format '{{.Name}}' "$container")" in
    /buildx_buildkit_*) ;;
    *) docker rm --force --volumes "$container" >/dev/null ;;
  esac
done
docker volume prune --force >/dev/null
docker network prune --force >/dev/null
for config in _work/*/*/.git/config; do
  if grep -qi extraheader "$config"; then echo "$config keeps a credential" >&2; exit 1; fi
done
for file in /home/ci-runner/.git-credentials /home/ci-runner/.docker/config.json /root/.docker/config.json; do
  if grep -qs '"auth\\|://' "$file"; then echo "$file keeps a credential" >&2; exit 1; fi
done
sync
df --output=pcent / | tail -1 | tr -dc 0-9
"""


def log(event: str, **details) -> None:
    print(json.dumps({"event": event, "t": round(time.time(), 1), **details}), flush=True)


class GitHub:
    def __init__(self, token: str):
        import httpx

        self.transport_error = httpx.TransportError
        self.http = httpx.Client(base_url=f"{GITHUB_API}/", timeout=30, headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {token}",
            "X-GitHub-Api-Version": "2022-11-28",
        })

    def call(self, method: str, path: str, body=None, missing_ok=False):
        # JIT generation has no idempotency key, so only reads and deletes retry.
        attempts = 4 if method in ("GET", "DELETE") else 1
        for attempt in range(attempts):
            try:
                response = self.http.request(method, path, json=body)
            except self.transport_error:
                if attempt == attempts - 1:
                    raise
            else:
                if missing_ok and response.status_code == 404:
                    return None
                if response.status_code < 500 or attempt == attempts - 1:
                    if response.is_error:
                        # Never echo a JIT response body; errors carry no credential.
                        raise RuntimeError(f"GitHub {method} {path}: HTTP {response.status_code} {response.text[:200]}")
                    return response.json() if response.content else None
            time.sleep(2 ** attempt)

    def runners(self, scope: str, prefix: str) -> dict[str, dict]:
        found, page = {}, 1
        while True:
            batch = self.call("GET", f"{scope}actions/runners?per_page=100&page={page}")["runners"]
            found.update({r["name"]: r for r in batch if r["name"].startswith(prefix)})
            if len(batch) < 100:
                return found
            page += 1


@dataclass
class Runner:
    name: str
    sandbox: object = None
    runner_id: int | None = None
    generation: int = 0  # of the seed this sandbox would become
    seen: bool = False  # GitHub has listed the registration at least once
    busy_since: float | None = None
    created: float = field(default_factory=time.monotonic)


def admit(run: dict, repository: str, main: str) -> str | None:
    """'jobs' or 'seed' for a run this provisioner serves, else None."""
    path = run["path"].split("@")[0]
    if (run["repository"]["full_name"] != repository
            or (run.get("head_repository") or {}).get("full_name") != repository):
        return None
    if repository == "aomi-labs/product-mono" and path == SEED_WORKFLOW:
        return "seed" if run["event"] in MAIN_EVENTS and run["head_branch"] == main else None
    event = run["event"]
    if event not in WORKFLOWS.get(repository, {}).get(path, ()):
        return None
    return "jobs" if event == "pull_request" or run["head_branch"] == main else None


def queued(jobs: list[dict], label: str) -> int:
    """Queued jobs whose only label is label."""
    return sum(1 for job in jobs if job.get("labels") == [label] and job["status"] == "queued")


def seed_parent(seeds: list, mode: str):
    """The sealed seed a new sandbox forks, or None to boot the base image.

    seeds: the repository's sealed seeds of the base image, newest first."""
    if not seeds:
        return None
    newest = seeds[0]
    if mode == "seed" and (int(newest.labels["generation"]) + 1 >= SEED_GENERATIONS
                           or int(newest.labels["disk"]) >= SEED_DISK_PERCENT):
        return None
    return newest


def settled(run: dict, jobs: list[dict], label: str) -> bool:
    """No job is left that could still queue a job for label."""
    if run["status"] == "completed":
        return True
    return all(job["status"] == "completed" or (job.get("labels") == [label] and job["status"] == "in_progress")
               for job in jobs)


class Provisioner:
    def __init__(self, github: GitHub, daytona, args, repository: str, mode: str):
        self.github = github
        self.daytona = daytona
        self.args = args
        self.repository = repository
        self.mode = mode
        self.label = SEED_LABEL if mode == "seed" else LABEL
        # With a group, runners join that organization group; without one they
        # register on the repository (private repositories' job runners only).
        group = args.runner_group
        self.scope = f"orgs/{repository.split('/')[0]}/" if group else f"repos/{repository}/"
        self.group = group or 1
        self.prefix = f"dt-{args.run_id}-{args.attempt}-"
        self.runners: dict[str, Runner] = {}
        self.seq = 0
        self.pool = ThreadPoolExecutor(max_workers=8)
        self.failures = 0
        # Daytona runs one fork of a sandbox at a time.
        self.fork_lock = threading.Lock()

    def seeds(self, base: str | None) -> list:
        """This repository's sealed seeds, newest first; of one base image unless base is None."""
        labels = {"aomi-ci": "seed", "repo": self.repository.split("/")[1]} | ({"base": base} if base else {})
        found = self.daytona.search(labels=labels, limit=100).items
        if base:
            fresh = time.time() - SEED_MAX_AGE_SECONDS
            found = [s for s in found if s.state == "stopped" and int(s.labels["sealed"]) > fresh]
        return sorted(found, key=lambda s: int(s.labels["sealed"]), reverse=True)

    def fork(self, runner: Runner):
        """Fork the newest seed, or return None when there is none to fork.

        The seed is looked up per fork: a seal may have pruned the one an
        earlier fork used. The fork rests stopped."""
        from daytona.v2.errors import ConflictError, NotFoundError

        deadline = time.monotonic() + 120
        with self.fork_lock:
            while True:
                parent = seed_parent(self.seeds(self.args.image), self.mode)
                if parent is None:
                    return None
                try:
                    sandbox = parent.fork(name=runner.name, memory=False, wait_seconds=120)
                    break
                except (ConflictError, NotFoundError) as error:
                    # Another provisioner is forking the same seed, or a seal
                    # just pruned it.
                    if time.monotonic() > deadline:
                        raise
                    log("fork_retry", runner=runner.name, seed=parent.id, error=type(error).__name__)
                    time.sleep(2)
        runner.generation = int(parent.labels["generation"]) + 1
        if sandbox.state != "stopped":
            raise RuntimeError(f"fork rests {sandbox.state}")
        log("sandbox_forked", runner=runner.name, sandbox=sandbox.id, seed=parent.id)
        return sandbox

    def active_sandboxes(self) -> int:
        result = self.daytona.search(labels={"aomi-ci": "runner"},
                                     states=["creating", "starting", "started"], limit=1)
        return result.total

    def reserve(self) -> None:
        """Count a new runner as booting now and boot it in the background."""
        while True:
            self.seq += 1
            name = f"{self.prefix}{self.seq}"
            if name not in self.existing:
                break
        self.existing.add(name)
        runner = Runner(name)
        self.runners[name] = runner
        self.pool.submit(self.launch, runner)

    def launch(self, runner: Runner) -> None:
        from daytona.v2 import Resources
        from daytona.v2.errors import ConflictError

        name = runner.name
        labels = {"aomi-ci": "runner", "repo": self.repository.split("/")[1], "run": str(self.args.run_id),
                  "attempt": str(self.args.attempt), "mode": self.mode}
        lifecycle = {"timeout_seconds": LIFETIME_SECONDS, "on_timeout": "delete"}
        try:
            runner.sandbox = sandbox = self.fork(runner)
            if sandbox is not None:
                # A fork is persistent, copies the seed's disk and resources,
                # carries no labels and inherits the seed's long lifetime: label
                # it and bound it before it starts. finish() deletes a fork
                # left unlabelled.
                sandbox.set_labels(labels)
                sandbox.update_lifecycle_policy(**lifecycle)
                for attempt in range(15):
                    try:
                        sandbox.start(timeout=START_SECONDS)
                        break
                    except ConflictError:
                        if attempt == 14:
                            raise
                        time.sleep(2)
            else:
                # A captured base image sets the disk size.
                runner.sandbox = sandbox = self.daytona.create(
                    self.args.image, name=name, cpu_arch="amd64", region="earth", labels=labels,
                    lifecycle_policy=lifecycle,
                    resources=Resources(cpu=CORES, cpu_max=CORES, memory=MEMORY_GIB, memory_max=MEMORY_GIB),
                    # Only a persistent sandbox can be forked: a seed must be one.
                    persistent=self.mode == "seed", wait_seconds=0, create_timeout_seconds=BOOT_SECONDS,
                )
                log("sandbox_created", runner=name, sandbox=sandbox.id, image=self.args.image)
                sandbox.wait(until="started", timeout=BOOT_SECONDS)
            sandbox.docker.wait_until_ready(timeout=120)
            preflight = sandbox.process.run(DOCKER_PREFLIGHT, user="root", timeout=30, execution_timeout=20)
            if preflight.exit_code:
                raise RuntimeError(f"nested Docker unavailable: {preflight.stderr.strip()[:200]}")
            # A seed sandbox outlives its job until it is sealed.
            token = "" if self.mode == "seed" else self.delete_token(sandbox.id)
            jit = self.github.call("POST", f"{self.scope}actions/runners/generate-jitconfig", {
                "name": name, "runner_group_id": self.group, "labels": [self.label], "work_folder": "_work",
            })
            runner.runner_id = jit["runner"]["id"]
            agent = sandbox.process.start(
                argv=["/usr/sbin/runuser", "-u", "ci-runner", "--", "/bin/bash", "-c", RUNNER_START,
                      "runner", DAYTONA_API, sandbox.id],
                stdin="open", user="root", cwd="/opt/actions-runner", keep_logs="on_exit_ttl",
                execution_timeout=LIFETIME_SECONDS,
            )
            agent.write_stdin(f"{jit['encoded_jit_config']}\n{token}\n")
            agent.close_stdin()
            del jit, token
            self.failures = 0
            log("runner_started", runner=name, runner_id=runner.runner_id,
                boot_s=round(time.monotonic() - runner.created, 1))
        except Exception as error:
            self.failures += 1
            log("launch_failed", runner=name, failures=self.failures,
                error=f"{type(error).__name__}: {str(error)[:300]}")
            self.retire(runner)

    def delete_token(self, sandbox_id: str) -> str:
        import httpx

        response = httpx.post(
            f"{DAYTONA_API}/sandboxes/{sandbox_id}/access-token", timeout=30,
            headers={"Authorization": f"Bearer {os.environ['DAYTONA_API_KEY']}"},
            json={"operations": ["sandbox:delete"], "ports": [], "ttl_seconds": LIFETIME_SECONDS},
        )
        response.raise_for_status()
        return response.json()["access_token"]

    def retire(self, runner: Runner) -> None:
        """Remove an unused runner registration and its sandbox."""
        if runner.runner_id is not None:
            try:
                self.github.call("DELETE", f"{self.scope}actions/runners/{runner.runner_id}", missing_ok=True)
            except RuntimeError as error:
                # 422: GitHub assigned it a job after all; its wrapper cleans up.
                if "HTTP 422" in str(error):
                    return
                raise
        try:
            # A fork or create that raised may still have landed under its name.
            sandboxes = [runner.sandbox] if runner.sandbox else self.daytona.find_by_name(runner.name)
            for sandbox in sandboxes:
                sandbox.delete(timeout=60)
        except Exception as error:
            if "NotFound" not in type(error).__name__:
                log("sandbox_delete_failed", runner=runner.name, error=type(error).__name__)
        self.runners.pop(runner.name, None)
        log("runner_retired", runner=runner.name)

    def seal(self, runner: Runner) -> bool:
        """Make a successful seed's sandbox the newest seed; False if it is unfit."""
        sandbox = runner.sandbox
        try:
            cleanup = sandbox.process.run(SEED_CLEANUP, user="root", timeout=300, execution_timeout=280)
            if cleanup.exit_code:
                log("seed_rejected", runner=runner.name, error=cleanup.stderr.strip()[:200])
                return False
            disk = int(cleanup.stdout.strip().splitlines()[-1])
            started = time.monotonic()
            sandbox.update_lifecycle_policy(timeout_seconds=SEED_LIFETIME_SECONDS, on_timeout="stop")
            sandbox.stop(timeout=600)
            # The seed label comes last: jobs fork only stopped, labelled seeds.
            sandbox.set_labels({"aomi-ci": "seed", "repo": self.repository.split("/")[1], "base": self.args.image,
                                "sealed": str(int(time.time())), "generation": str(runner.generation),
                                "disk": str(disk), "run": str(self.args.run_id), "attempt": str(self.args.attempt)})
        except Exception as error:
            log("seed_rejected", runner=runner.name, error=f"{type(error).__name__}: {str(error)[:300]}")
            return False
        log("seed_sealed", runner=runner.name, sandbox=sandbox.id, generation=runner.generation, disk_percent=disk,
            seal_s=round(time.monotonic() - started, 1))
        # A search may not list the seed just labelled yet. A fork outlives
        # its deleted seed, and a fork in progress retries on the next seed.
        older = [seed for seed in self.seeds(self.args.image) if seed.id != sandbox.id]
        keep = {sandbox.id} | {seed.id for seed in older[:SEED_KEEP - 1]}
        for old in self.seeds(base=None):
            if old.id not in keep:
                old.delete(timeout=60)
                log("seed_deleted", sandbox=old.id, run=old.labels.get("run"))
        return True

    def serve(self) -> int:
        log("serving", repository=self.repository, mode=self.mode, label=self.label)
        self.existing = set(self.github.runners(self.scope, self.prefix))
        # The App installation token lasts an hour.
        deadline = time.monotonic() + 55 * 60
        settled_since = None
        sealed = set()
        while True:
            run = self.github.call("GET", f"repos/{self.repository}/actions/runs/{self.args.run_id}")
            if run["run_attempt"] != self.args.attempt:
                return 0
            jobs = self.github.call("GET", f"repos/{self.repository}/actions/runs/{self.args.run_id}"
                                    f"/attempts/{self.args.attempt}/jobs?per_page=100")["jobs"]
            registered = self.github.runners(self.scope, self.prefix) if self.runners else {}
            assigned = {job.get("runner_name") for job in jobs}
            available = 0
            for runner in list(self.runners.values()):
                remote = registered.get(runner.name)
                if remote is not None:
                    runner.seen = True
                    if remote["busy"]:
                        runner.busy_since = runner.busy_since or time.monotonic()
                    if not remote["busy"] or (
                            runner.name not in assigned and time.monotonic() - runner.busy_since < ASSIGN_SECONDS):
                        available += 1
                elif runner.seen:
                    # An ephemeral runner leaves the list when its job ends,
                    # and its wrapper deletes the sandbox.
                    if self.mode != "seed":
                        self.runners.pop(runner.name)
                elif time.monotonic() - runner.created > BOOT_SECONDS:
                    log("runner_never_registered", runner=runner.name)
                    self.pool.submit(self.retire, runner)
                else:
                    available += 1
            if self.mode == "seed":
                # An ephemeral runner takes one job, so a sandbox is sealed
                # only when that job was this run's seed and succeeded.
                for job in jobs:
                    runner = self.runners.get(job.get("runner_name") or "")
                    if job["status"] == "completed" and runner and runner.name not in sealed:
                        sealed.add(runner.name)
                        if job["conclusion"] == "success" and self.seal(runner):
                            self.runners.pop(runner.name)
                        else:
                            self.retire(runner)
                for runner in list(self.runners.values()):
                    if (runner.seen and runner.name not in registered and runner.name not in sealed
                            and runner.name not in assigned):
                        # It ran some other run's job; nothing to seal.
                        sealed.add(runner.name)
                        self.retire(runner)
            demand = queued(jobs, self.label)
            exhausted = self.failures >= MAX_LAUNCH_FAILURES
            if time.monotonic() >= deadline or (exhausted and not self.runners):
                log("launches_stopped", failures=self.failures, queued=demand)
                return int(demand > 0 and run["status"] != "completed")
            for _ in range(demand - available):
                if self.failures >= MAX_LAUNCH_FAILURES:
                    break
                if self.active_sandboxes() >= MAX_SANDBOXES:
                    log("capacity_reached", limit=MAX_SANDBOXES)
                    break
                self.reserve()
            if settled(run, jobs, self.label) and not (self.mode == "seed" and set(self.runners) - sealed):
                settled_since = settled_since or time.monotonic()
                if time.monotonic() - settled_since >= SETTLE_SECONDS:
                    break
            else:
                settled_since = None
            time.sleep(POLL_SECONDS)
        return 0

    def finish(self) -> None:
        """Retire runners nobody took, then forget runners and sandboxes of finished runs."""
        self.pool.shutdown(wait=True)
        registered = self.github.runners(self.scope, self.prefix)
        for runner in list(self.runners.values()):
            remote = registered.get(runner.name)
            if remote is None and runner.runner_id is not None:
                continue
            if remote is None or not remote["busy"]:
                self.retire(runner)
        for name, remote in self.github.runners(self.scope, "dt-").items():
            match = re.fullmatch(r"dt-(\d+)-(\d+)-\d+", name)
            if not match or remote["busy"] or remote["status"] != "offline":
                continue
            # An organization runner may belong to another repository's run.
            run = self.github.call("GET", f"repos/{self.repository}/actions/runs/{match[1]}", missing_ok=True)
            if run is not None and (run["status"] == "completed" or run["run_attempt"] != int(match[2])):
                self.github.call("DELETE", f"{self.scope}actions/runners/{remote['id']}", missing_ok=True)
                log("orphan_runner_removed", runner=name)
        # A sandbox outliving every job lifetime that is not a seed was left
        # by a crash: an unlabelled fork, or a seed whose seal stopped short.
        # Best effort: the next provisioner sweeps again.
        cutoff = datetime.now(timezone.utc) - timedelta(seconds=LIFETIME_SECONDS + 600)
        try:
            for sandbox in self.daytona.search(name_prefix="dt-", created_end_at=cutoff, limit=100).items:
                if (sandbox.labels or {}).get("aomi-ci") != "seed":
                    sandbox.delete(timeout=60)
                    log("orphan_sandbox_deleted", sandbox=sandbox.id, name=sandbox.name)
        except Exception as error:
            log("orphan_sweep_failed", error=type(error).__name__)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", required=True)
    parser.add_argument("--run-id", type=int, required=True)
    parser.add_argument("--attempt", type=int, required=True)
    parser.add_argument("--runner-group", type=int,
                        help="organization runner group restricted to this run's trusted workflow")
    parser.add_argument("--main", default="main", help="the branch whose runs are trusted")
    args = parser.parse_args()
    repository = os.environ["GITHUB_REPOSITORY"]
    if not os.environ.get("GH_TOKEN") or not os.environ.get("DAYTONA_API_KEY"):
        parser.error("GH_TOKEN (runner App installation) and DAYTONA_API_KEY are required")
    github = GitHub(os.environ["GH_TOKEN"])
    run = github.call("GET", f"repos/{repository}/actions/runs/{args.run_id}")
    mode = admit(run, repository, args.main)
    if mode is None or run["run_attempt"] != args.attempt:
        log("not_admitted", path=run["path"], trigger=run["event"], branch=run["head_branch"])
        return 0
    if (mode == "seed" or not run["repository"]["private"]) and not args.runner_group:
        # A repository runner is open to every job of the repository that asks
        # for its label: a PR's job could take a seed runner, and a fork PR's
        # job could take a public repository's runner.
        log("not_admitted", reason="seed and public repository runners need --runner-group")
        return 1
    from daytona import Daytona

    with Daytona() as client:
        provisioner = Provisioner(github, client.v2, args, repository, mode)
        try:
            return provisioner.serve()
        finally:
            # Also after a crash: retire what this attempt booted.
            provisioner.finish()


if __name__ == "__main__":
    sys.exit(main())
