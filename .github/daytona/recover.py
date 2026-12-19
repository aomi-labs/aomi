"""Cancel a stranded attempt with the recovery job's repository token."""
import json
import os
import subprocess

from provision import LABEL, SEED_LABEL, admit, log, queued


def recover(repository: str, run_id: int, attempt: int) -> None:
    path = f"repos/{repository}/actions/runs/{run_id}"
    pages = json.loads(subprocess.check_output([
        "gh", "api", "--paginate", "--slurp", f"{path}/attempts/{attempt}/jobs?per_page=100",
    ]))
    # Cancellation targets the run ID, so check the current attempt last.
    run = json.loads(subprocess.check_output(["gh", "api", path]))
    mode = admit(run, repository, "main")
    if not mode or run["run_attempt"] != attempt or run["status"] == "completed":
        return
    label = SEED_LABEL if mode == "seed" else LABEL
    if any(queued(page["jobs"], label) for page in pages):
        subprocess.run(["gh", "api", "-X", "POST", f"{path}/cancel"], check=True)
        log("cancellation_requested", run=run_id, attempt=attempt, label=label)


if __name__ == "__main__":
    recover(os.environ["GITHUB_REPOSITORY"], int(os.environ["RUN_ID"]), int(os.environ["ATTEMPT"]))
