import sys
import time
import unittest
from types import ModuleType, SimpleNamespace
from unittest.mock import Mock, patch

from provision import (BOOT_SECONDS, LABEL, MAX_LAUNCH_FAILURES, SEED_DISK_PERCENT, Provisioner,
                       Runner, admit, queued, run_label, settled, submission_key)

REPO = "aomi-labs/product-mono"
SEED = ".github/workflows/ci-daytona-seed.yml"


def run(path=".github/workflows/ci-core.yml", event="pull_request", branch="feature", head=None, status="in_progress", repo=REPO):
    return {"run_attempt": 1, "path": f"{path}@refs/heads/{branch}", "event": event, "head_branch": branch, "status": status,
            "repository": {"full_name": repo}, "head_repository": {"full_name": head or repo}}


def job(label, status="queued"):
    return {"labels": [label], "status": status}


SEED_1 = run_label("seed", 1)
B8 = "blacksmith-8vcpu-ubuntu-2404"


class Admission(unittest.TestCase):
    def test_same_repository_pull_requests_get_job_runners(self):
        self.assertEqual(admit(run(), REPO, "main"), "jobs")

    def test_forks_pushes_and_other_workflows_are_refused(self):
        self.assertIsNone(admit(run(head="someone/product-mono"), REPO, "main"))
        self.assertIsNone(admit(run(event="push", branch="main"), REPO, "main"))
        self.assertIsNone(admit(run(path=".github/workflows/_build.yml"), REPO, "main"))
        self.assertIsNone(admit(run(), "aomi-labs/aomi", "main"))

    def test_main_only_workflows_run_on_main(self):
        wiki = ".github/workflows/publish-repowiki.yml"
        self.assertEqual(admit(run(path=wiki, event="push", branch="main"), REPO, "main"), "jobs")
        self.assertIsNone(admit(run(path=wiki, event="workflow_dispatch", branch="feature"), REPO, "main"))

    def test_only_main_refreshes_the_seed(self):
        self.assertEqual(admit(run(path=SEED, event="push", branch="main"), REPO, "main"), "seed")
        self.assertEqual(admit(run(path=SEED, event="schedule", branch="main"), REPO, "main"), "seed")
        self.assertIsNone(admit(run(path=SEED, event="push", branch="feature"), REPO, "main"))
        self.assertIsNone(admit(run(path=SEED, event="pull_request", branch="main"), REPO, "main"))


class Demand(unittest.TestCase):
    def test_counts_queued_jobs_with_exactly_this_label(self):
        jobs = [job(LABEL), job(LABEL), job(B8), job(LABEL, "in_progress"), job(SEED_1), job(run_label("seed", 2)),
                {"labels": [LABEL, "gpu"], "status": "queued"}]
        self.assertEqual(queued(jobs, LABEL), 2)
        self.assertEqual(queued(jobs, SEED_1), 1)


class Settling(unittest.TestCase):
    def test_an_old_provisioner_stops_before_reading_jobs_for_a_rerun(self):
        github = Mock()
        github.runners.return_value = {}
        github.call.return_value = run() | {"run_attempt": 2}
        args = SimpleNamespace(run_id=1, attempt=1, runner_group=None)
        provisioner = Provisioner(github, None, args, REPO, "jobs")
        with provisioner.pool:
            self.assertEqual(provisioner.serve(), 0)
        github.call.assert_called_once_with("GET", f"repos/{REPO}/actions/runs/1")

    def test_stopping_with_queued_work_fails_only_for_active_runs(self):
        github = Mock()
        github.runners.return_value = {}
        args = SimpleNamespace(run_id=1, attempt=1, runner_group=None)
        for failures, now in [(0, 3600), (MAX_LAUNCH_FAILURES, 1)]:
            for status, jobs, expected in [("in_progress", [job(LABEL)], 1),
                                           ("completed", [job(LABEL)], 0),
                                           ("in_progress", [job(B8)], 0)]:
                with self.subTest(now=now, status=status, jobs=jobs):
                    github.call.side_effect = [run(status=status), {"jobs": jobs}]
                    provisioner = Provisioner(github, None, args, REPO, "jobs")
                    provisioner.failures = failures
                    with patch("provision.time.monotonic", side_effect=[0, now]), provisioner.pool:
                        self.assertEqual(provisioner.serve(), expected)


    def test_waits_while_another_job_can_still_queue_one(self):
        self.assertFalse(settled(run(), [job(B8, "in_progress"), job(LABEL, "in_progress")], LABEL))
        self.assertFalse(settled(run(), [job(B8, "completed"), job(LABEL, "queued")], LABEL))

    def test_settles_when_only_its_jobs_are_running(self):
        self.assertTrue(settled(run(), [job(B8, "completed"), job(LABEL, "in_progress")], LABEL))
        self.assertTrue(settled(run(status="completed"), [job(LABEL, "queued")], LABEL))


# CI policy tests intentionally run without installing or contacting Daytona.
# These doubles expose only the SDK types/calls used by the shared provisioner.
class ConnectionError(Exception):
    pass


class ClientTimeoutError(Exception):
    pass


class RequestTimeoutError(Exception):
    pass


class InternalServerError(Exception):
    pass


class ServiceUnavailableError(Exception):
    pass


class ConflictError(Exception):
    pass


class NotFoundError(Exception):
    pass


class Launch(unittest.TestCase):
    def setUp(self):
        api = ModuleType("daytona.v2")
        errors = ModuleType("daytona.v2.errors")
        for error in (ConnectionError, ClientTimeoutError, RequestTimeoutError, InternalServerError,
                      ServiceUnavailableError, ConflictError, NotFoundError):
            setattr(errors, error.__name__, error)
        api.Resources = lambda **kwargs: kwargs
        api.errors = errors
        daytona = ModuleType("daytona")
        daytona.v2 = api
        modules = patch.dict(sys.modules, {"daytona": daytona, "daytona.v2": api, "daytona.v2.errors": errors})
        modules.start()
        self.addCleanup(modules.stop)
        self.github, self.daytona = Mock(), Mock()
        self.github.call.return_value = {"runner": {"id": 7}, "encoded_jit_config": "fixture"}
        self.github.runners.return_value = {}
        self.daytona.search.return_value = SimpleNamespace(items=[], total=0)
        args = SimpleNamespace(run_id=1, attempt=1, runner_group=None, image="fixture-image")
        self.p = Provisioner(self.github, self.daytona, args, REPO, "jobs")
        self.addCleanup(self.p.pool.shutdown)
        self.p.seeds = Mock(return_value=[])
        self.p.delete_token = Mock(return_value="fixture-token")
        self.p.stop_launches.wait = Mock(return_value=False)  # no retry sleep
        self.runner = Runner("dt-1-1-1")
        self.p.runners[self.runner.name] = self.runner

    def sandbox(self, state="queued", name=None, labels=None, forked_from=None):
        box = Mock(id="fixture-sandbox", state=state, labels=labels or {}, forked_from=forked_from)
        box.name = name or self.runner.name
        box.wait.side_effect = lambda *, until, timeout: setattr(box, "state", until)
        box.start.side_effect = lambda **kwargs: setattr(box, "state", "started")
        box.process.run.return_value = SimpleNamespace(exit_code=0, stderr="")
        return box

    def parent(self, name="seed"):
        return Mock(id=name, labels={"disk": "20"})

    def jit_calls(self):
        return [c for c in self.github.call.call_args_list if c.args and c.args[0] == "POST"]

    def test_create_uncertain_replays_same_key_and_args_then_registers(self):
        box = self.sandbox()
        self.daytona.create.side_effect = [ConnectionError("response lost"), box]
        self.p.launch(self.runner)
        a, b = self.daytona.create.call_args_list
        self.assertEqual(a, b)
        self.assertEqual(a.kwargs["idempotency_key"], submission_key("dt-1-1-1", "create"))
        self.assertEqual(a.kwargs["resources"]["memory_mib"], 32 * 1024)
        self.assertIs(self.runner.sandbox, box)
        self.assertFalse(self.runner.launching)
        self.assertEqual(len(self.jit_calls()), 1)
        box.delete.assert_not_called()

    def test_fork_uncertain_replays_same_source_key_and_bounded_start(self):
        box, parent = self.sandbox(), self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.side_effect = [ClientTimeoutError(), box]
        self.p.launch(self.runner)
        a, b = parent.fork.call_args_list
        self.assertEqual(a, b)
        self.assertEqual(a.kwargs["idempotency_key"], submission_key("dt-1-1-1", "fork", "seed"))
        self.p.seeds.assert_called_once()
        box.start.assert_called_once()
        start = box.start.call_args.kwargs
        self.assertLessEqual(start["timeout"], 30)
        self.assertGreater(start["queue_timeout_seconds"], 0)
        self.assertLessEqual(start["queue_timeout_seconds"], 570)
        self.assertEqual(len(self.jit_calls()), 1)

    def test_ambiguous_fork_then_not_found_does_not_reselect_or_cold_create(self):
        parent = self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.side_effect = [ConnectionError(), NotFoundError()]
        with patch("provision.time.sleep"):
            self.p.launch(self.runner)
        self.p.seeds.assert_called_once()
        self.daytona.create.assert_not_called()
        self.assertTrue(self.runner.uncertain)
        self.assertIn(self.runner.name, self.p.unresolved)
        self.assertTrue(self.p.stop_launches.is_set())
        self.assertEqual(self.jit_calls(), [])

    def test_definite_missing_parent_can_reselect_before_any_uncertainty(self):
        box, old, new = self.sandbox(), self.parent("old"), self.parent("new")
        self.p.seeds.side_effect = [[old], [new]]
        old.fork.side_effect = NotFoundError()
        new.fork.return_value = box
        self.p.launch(self.runner)
        old.fork.assert_called_once()
        new.fork.assert_called_once()
        self.assertEqual(old.fork.call_args.kwargs["idempotency_key"], submission_key("dt-1-1-1", "fork", "old"))
        self.assertEqual(new.fork.call_args.kwargs["idempotency_key"], submission_key("dt-1-1-1", "fork", "new"))
        self.daytona.create.assert_not_called()
        self.assertEqual(len(self.jit_calls()), 1)

    def test_fork_conflict_does_not_change_parent_or_fall_back_to_create(self):
        parent = self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.side_effect = ConflictError()
        with patch("provision.time.sleep"):
            self.p.launch(self.runner)
        self.p.seeds.assert_called_once()
        parent.fork.assert_called_once()
        self.daytona.create.assert_not_called()
        self.assertTrue(self.runner.uncertain)
        self.assertTrue(self.p.stop_launches.is_set())

    def test_fork_already_in_progress_clears_and_replays_same_parent_and_key(self):
        box, parent = self.sandbox(), self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.side_effect = [ConflictError("conflict: a fork of this sandbox is already in progress"), box]
        self.p.launch(self.runner)
        a, b = parent.fork.call_args_list
        self.assertEqual(a, b)
        self.assertEqual(a.kwargs["idempotency_key"], submission_key("dt-1-1-1", "fork", "seed"))
        self.p.seeds.assert_called_once()
        self.p.stop_launches.wait.assert_called_once_with(2)
        self.daytona.create.assert_not_called()
        self.assertIs(self.runner.sandbox, box)
        self.assertFalse(self.runner.uncertain)
        self.assertEqual(self.p.failures, 0)
        self.assertEqual(len(self.jit_calls()), 1)

    def test_start_of_pending_fork_clears_and_starts_the_same_sandbox(self):
        box, parent = self.sandbox(), self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.return_value = box
        calls = []

        def start(**kwargs):
            calls.append(kwargs)
            if len(calls) == 1:
                raise ConflictError("conflict: sandbox is pending, not startable (must be stopped or paused)")
            box.state = "started"

        box.start.side_effect = start
        self.p.launch(self.runner)
        self.assertEqual(len(calls), 2)
        parent.fork.assert_called_once()
        box.delete.assert_not_called()
        self.assertEqual(self.p.failures, 0)
        self.assertEqual(len(self.jit_calls()), 1)

    def test_settling_conflict_that_never_clears_ends_within_the_budget(self):
        parent = self.parent()
        self.p.seeds.return_value = [parent]
        conflict = ConflictError("conflict: a fork of this sandbox is already in progress")
        parent.fork.side_effect = conflict
        clock = [0.0]
        self.runner.created = 0.0
        self.p.stop_launches.wait.side_effect = lambda seconds: clock.__setitem__(0, clock[0] + seconds)
        with patch("provision.time.monotonic", lambda: clock[0]):
            self.p.launch(self.runner)
        self.assertLessEqual(clock[0], BOOT_SECONDS)
        self.assertGreater(parent.fork.call_count, 1)
        self.assertEqual(len({c.kwargs["idempotency_key"] for c in parent.fork.call_args_list}), 1)
        self.p.seeds.assert_called_once()
        self.daytona.create.assert_not_called()
        self.assertEqual(self.p.failures, 1)
        self.assertEqual(self.jit_calls(), [])

    def test_submission_keys_are_stable_bounded_and_distinct(self):
        create = submission_key(self.runner.name, "create")
        self.assertEqual(create, submission_key(self.runner.name, "create"))
        fork = submission_key(self.runner.name, "fork", "seed")
        self.assertNotEqual(create, fork)
        self.assertNotEqual(fork, submission_key(self.runner.name, "fork", "other"))
        self.assertLessEqual(len(submission_key(self.runner.name, "fork", "p" * 256)), 256)

    def test_accepted_fork_failed_wait_deletes_known_handle(self):
        box, parent = self.sandbox("error"), self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.return_value = box
        box.wait.side_effect = RuntimeError("terminal")
        self.p.launch(self.runner)
        self.assertIs(self.runner.sandbox, box)
        box.delete.assert_called_once_with(timeout=60)
        box.start.assert_not_called()
        self.assertEqual(self.jit_calls(), [])

    def test_start_client_timeout_observes_accepted_start_without_resubmitting(self):
        box, parent = self.sandbox(), self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.return_value = box
        box.start.side_effect = RequestTimeoutError()
        self.p.launch(self.runner)
        box.start.assert_called_once()
        self.assertEqual([c.kwargs["until"] for c in box.wait.call_args_list], ["stopped", "started"])
        self.assertEqual(len(self.jit_calls()), 1)

    def test_fork_terminal_start_does_not_submit_start_again(self):
        box, parent = self.sandbox(), self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.return_value = box
        box.start.side_effect = ConflictError("terminal")
        self.p.launch(self.runner)
        box.start.assert_called_once()
        box.delete.assert_called_once_with(timeout=60)
        self.assertEqual(self.jit_calls(), [])

    def test_cancel_during_create_saves_late_handle_and_deletes_without_jit(self):
        box = self.sandbox()
        def accepted(*args, **kwargs):
            self.p.stop()
            return box
        self.daytona.create.side_effect = accepted
        self.p.launch(self.runner)
        self.assertIs(self.runner.sandbox, box)
        box.delete.assert_called_once_with(timeout=60)
        self.assertEqual(self.jit_calls(), [])

    def test_cancel_during_queued_start_deletes_known_handle_without_jit(self):
        box, parent = self.sandbox(), self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.return_value = box
        def cancelled(**kwargs):
            self.p.stop()
            raise RequestTimeoutError()
        box.start.side_effect = cancelled
        self.p.launch(self.runner)
        box.start.assert_called_once()
        box.delete.assert_called_once_with(timeout=60)
        self.assertEqual(self.jit_calls(), [])

    def test_cancel_before_jit_authorization_does_not_register(self):
        box = self.sandbox()
        self.daytona.create.return_value = box
        self.p.delete_token.side_effect = lambda *args: self.p.stop()
        self.p.launch(self.runner)
        self.assertEqual(self.jit_calls(), [])
        box.delete.assert_called_once_with(timeout=60)

    def test_wait_timeout_retries_observation_not_create(self):
        box = self.sandbox()
        self.daytona.create.return_value = box
        box.wait.side_effect = [RequestTimeoutError(), None]
        box.state = "started"
        self.p.launch(self.runner)
        self.daytona.create.assert_called_once()
        self.assertEqual(box.wait.call_count, 2)
        self.assertEqual(len(self.jit_calls()), 1)

    def test_uncertain_create_late_exact_owned_sandbox_is_deleted(self):
        box = self.sandbox(labels={"aomi-ci": "runner", "repo": "product-mono", "run": "1",
                                   "attempt": "1", "mode": "jobs"})
        self.daytona.create.side_effect = ConnectionError()
        self.daytona.search.side_effect = [SimpleNamespace(items=[]), SimpleNamespace(items=[box])]
        with patch("provision.time.sleep"):
            self.p.launch(self.runner)
        self.assertEqual(self.daytona.create.call_count, 3)
        box.delete.assert_called_once_with(timeout=60)
        self.assertFalse(self.p.stop_launches.is_set())
        self.assertEqual(self.p.unresolved, {})
        self.assertEqual(self.jit_calls(), [])

    def test_uncertain_foreign_exact_name_is_never_deleted_and_fences_admission(self):
        box = self.sandbox(labels={"aomi-ci": "runner", "repo": "foreign"})
        self.daytona.create.side_effect = ConnectionError()
        self.daytona.search.return_value = SimpleNamespace(items=[box])
        self.p.launch(self.runner)
        box.delete.assert_not_called()
        self.assertTrue(self.p.stop_launches.is_set())
        self.assertIn(self.runner.name, self.p.unresolved)
        self.p.reserve()
        self.assertEqual(self.daytona.create.call_count, 3)

    def test_uncertain_fork_needs_exact_name_and_matching_source_without_conflicting_labels(self):
        parent = self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.side_effect = ConnectionError()
        owned = self.sandbox(forked_from=parent.id)
        lookalike = self.sandbox(name=self.runner.name + "0", forked_from=parent.id)
        self.daytona.search.return_value = SimpleNamespace(items=[lookalike, owned])
        self.p.launch(self.runner)
        owned.delete.assert_called_once_with(timeout=60)
        lookalike.delete.assert_not_called()
        self.assertFalse(self.p.stop_launches.is_set())

    def test_uncertain_fork_with_conflicting_owner_is_not_deleted(self):
        parent = self.parent()
        self.p.seeds.return_value = [parent]
        parent.fork.side_effect = ConnectionError()
        foreign = self.sandbox(forked_from=parent.id, labels={"repo": "foreign"})
        self.daytona.search.return_value = SimpleNamespace(items=[foreign])
        self.p.launch(self.runner)
        foreign.delete.assert_not_called()
        self.assertTrue(self.p.stop_launches.is_set())

    def test_recovered_handle_is_retained_when_deletion_fails(self):
        box = self.sandbox(labels={"aomi-ci": "runner", "repo": "product-mono", "run": "1",
                                   "attempt": "1", "mode": "jobs"})
        self.daytona.create.side_effect = ConnectionError()
        self.daytona.search.return_value = SimpleNamespace(items=[box])
        box.delete.side_effect = [RequestTimeoutError(), None]
        self.p.launch(self.runner)
        self.assertEqual(self.p.unresolved[self.runner.name].recovered, [box])
        self.daytona.search.reset_mock()
        self.daytona.search.return_value = SimpleNamespace(items=[])
        self.p.retire(self.runner)
        self.daytona.search.assert_not_called()
        self.assertEqual(box.delete.call_count, 2)
        self.assertNotIn(self.runner.name, self.p.unresolved)

    def test_unknown_submission_error_is_treated_as_uncertain(self):
        self.daytona.create.side_effect = ValueError("unexpected response")
        with patch("provision.time.sleep"):
            self.p.launch(self.runner)
        self.assertTrue(self.runner.uncertain)
        self.assertTrue(self.p.stop_launches.is_set())
        self.assertIn(self.runner.name, self.p.unresolved)

    def test_delete_error_retains_cleanup_identity_and_fences_admission(self):
        box = self.sandbox()
        self.daytona.create.return_value = box
        box.wait.side_effect = RuntimeError("terminal")
        box.delete.side_effect = RequestTimeoutError()
        self.p.launch(self.runner)
        self.assertIs(self.p.unresolved[self.runner.name].sandbox, box)
        self.assertTrue(self.p.stop_launches.is_set())

    def test_capacity_includes_queued_and_local_unseen_without_double_count(self):
        visible = self.sandbox()
        self.runner.sandbox = visible
        unseen = Runner("dt-1-1-2", launching=False, sandbox=Mock(id="not-yet-indexed"))
        self.p.runners[unseen.name] = unseen
        self.daytona.search.return_value = SimpleNamespace(items=[visible], total=1)
        self.assertEqual(self.p.active_sandboxes(), 2)
        self.assertIn("queued", self.daytona.search.call_args.kwargs["states"])

    def serve_seed(self, disk=SEED_DISK_PERCENT - 1, status="completed", conclusion="success",
                   claimed=True, launching=False, listed=True):
        """serve() and finish() a seed run with one job and runner: the exit code and the sandbox."""
        self.p.mode, self.p.label = "seed", SEED_1
        box = self.sandbox("started")
        box.process.run.return_value = SimpleNamespace(exit_code=0, stderr="", stdout=str(disk))
        self.p.runners[self.runner.name] = Runner(self.runner.name, runner_id=7, launching=launching, sandbox=box)
        self.github.runners.return_value = {
            self.runner.name: {"id": 7, "status": "online", "busy": status == "in_progress"}} if listed else {}
        current = run(path=SEED, event="push", branch="main", status=status)
        jobs = {"jobs": [job(SEED_1, status) | {"runner_name": self.runner.name if claimed else None,
                                                "conclusion": conclusion}]}
        self.github.call.side_effect = lambda method, path, **_: jobs if "/jobs?" in path else current
        self.clock = 0.0
        with patch("provision.time.sleep", lambda seconds: setattr(self, "clock", self.clock + seconds)), \
                patch("provision.time.monotonic", lambda: self.clock):
            code = self.p.serve()
        self.p.finish()
        return code, box

    def test_seed_boots_the_base_image_even_when_a_seed_exists(self):
        self.p.mode, parent = "seed", self.parent()
        self.p.seeds.return_value = [parent]
        self.daytona.create.return_value = self.sandbox()
        self.p.launch(self.runner)
        parent.fork.assert_not_called()
        self.assertEqual(self.daytona.create.call_args.args, ("fixture-image",))
        self.assertEqual(len(self.jit_calls()), 1)

    def test_jobs_fork_the_newest_seed(self):
        newest, older = self.parent("newest"), self.parent("older")
        self.p.seeds.return_value = [newest, older]
        newest.fork.return_value = self.sandbox()
        self.p.launch(self.runner)
        newest.fork.assert_called_once()
        older.fork.assert_not_called()
        self.daytona.create.assert_not_called()

    def test_successful_seed_below_the_disk_limit_is_sealed(self):
        code, box = self.serve_seed()
        self.assertEqual(code, 0)
        self.assertEqual(box.set_labels.call_args.args[0]["aomi-ci"], "seed")
        box.delete.assert_not_called()

    def test_run_that_seals_no_seed_fails_and_labels_nothing(self):
        for case, deleted in [({"disk": SEED_DISK_PERCENT}, True), ({"conclusion": "cancelled"}, True),
                              ({"conclusion": "failure"}, True), ({"status": "in_progress"}, False)]:
            with self.subTest(case):
                code, box = self.serve_seed(**case)
                self.assertEqual(code, 1)
                box.set_labels.assert_not_called()
                self.assertEqual(box.delete.called, deleted)

    def test_cancelled_seed_run_drops_its_runner_and_leaves_no_label_for_the_next_run(self):
        self.assertNotEqual(run_label("seed", 1), run_label("seed", 2))
        # Its runner idles, or took the job and left while its launch had not returned.
        for case in ({"claimed": False}, {"launching": True, "listed": False}):
            with self.subTest(case):
                code, box = self.serve_seed(conclusion="cancelled", **case)
                self.assertEqual(code, 1)
                self.assertLess(self.clock, 60)
                box.delete.assert_called_once_with(timeout=60)

    def test_failed_deletion_of_an_old_seed_keeps_the_new_one_and_the_sweep_going(self):
        newest, kept, stuck, old, orphan = (Mock(id=name, labels={}) for name in ("new", "kept", "stuck", "old", "orphan"))
        stuck.delete.side_effect = InternalServerError()
        self.p.seeds.return_value = [newest, kept, stuck, old]
        self.daytona.search.return_value = SimpleNamespace(items=[orphan], total=0)
        code, box = self.serve_seed()
        self.assertEqual(code, 0)
        for sandbox, deleted in [(box, False), (newest, False), (kept, False), (stuck, True), (old, True), (orphan, True)]:
            self.assertEqual(sandbox.delete.called, deleted, sandbox.id)

    def test_overdue_offline_runner_is_retired_only_after_launch_returns(self):
        self.runner.created = time.monotonic() - 1000
        self.runner.ready_at = time.monotonic() - 1000
        self.runner.launching = False
        self.github.runners.return_value = {self.runner.name: {"status": "offline", "busy": False}}
        self.github.call.side_effect = [run(), {"jobs": [job(LABEL)]}, run(status="completed")]
        with patch("provision.time.sleep"), patch.object(self.p, "retire") as retire:
            self.assertEqual(self.p.serve(), 0)
            self.p.pool.shutdown(wait=True)
        retire.assert_called_once_with(self.runner)
        self.daytona.create.assert_not_called()

    def test_aged_launch_is_not_retired_by_main_loop(self):
        self.runner.created = time.monotonic() - 1000
        self.github.call.side_effect = [run(), {"jobs": [job(LABEL)]}, run(status="completed")]
        with patch("provision.time.sleep"), patch.object(self.p, "retire") as retire:
            self.assertEqual(self.p.serve(), 0)
        retire.assert_not_called()
        self.daytona.create.assert_not_called()


if __name__ == "__main__":
    unittest.main()
