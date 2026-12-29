import json
import unittest
from unittest.mock import patch

from provision import LABEL, run_label
from recover import recover
from test_provision import REPO, SEED, job, run


class Recovery(unittest.TestCase):
    def cancel(self, current, jobs, repo=REPO):
        pages = [{"jobs": [job("ubuntu-latest")]}, {"jobs": jobs}]
        with patch("recover.subprocess.check_output", side_effect=[json.dumps(pages), json.dumps(current)]), \
                patch("recover.subprocess.run") as post:
            recover(repo, 42, 1)
            return post

    def test_only_the_triggering_run_is_cancelled(self):
        for repo, current, label in [
            (REPO, run(), LABEL),
            (REPO, run(SEED, "push", "main"), run_label("seed", 42)),
            ("aomi-labs/aomi", run(".github/workflows/ci.yml", repo="aomi-labs/aomi"), LABEL),
        ]:
            with self.subTest(repo=repo, label=label):
                self.cancel(current, [job(label)], repo).assert_called_once_with(
                    ["gh", "api", "-X", "POST", f"repos/{repo}/actions/runs/42/cancel"], check=True)

    def test_leave_new_attempts_completed_runs_and_untrusted_events_alone(self):
        for current in (run() | {"run_attempt": 2}, run(status="completed"),
                        run(head="someone/fork"), run(event="push"), run(path="other.yml")):
            self.cancel(current, [job(LABEL)]).assert_not_called()

    def test_leave_claimed_jobs_and_other_queues_alone(self):
        self.cancel(run(), [job(LABEL, "in_progress"), job(run_label("seed", 42)), job("ubuntu-latest")]).assert_not_called()
