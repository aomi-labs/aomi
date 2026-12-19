import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from provision import (LABEL, MAX_LAUNCH_FAILURES, SEED_DISK_PERCENT, SEED_GENERATIONS, SEED_LABEL,
                       Provisioner, admit, queued, seed_parent, settled)

REPO = "aomi-labs/product-mono"
SEED = ".github/workflows/ci-daytona-seed.yml"


def run(path=".github/workflows/ci-core.yml", event="pull_request", branch="feature", head=None, status="in_progress", repo=REPO):
    return {"run_attempt": 1, "path": f"{path}@refs/heads/{branch}", "event": event, "head_branch": branch, "status": status,
            "repository": {"full_name": repo}, "head_repository": {"full_name": head or repo}}


def job(label, status="queued"):
    return {"labels": [label], "status": status}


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
        jobs = [job(LABEL), job(LABEL), job(B8), job(LABEL, "in_progress"), job(SEED_LABEL),
                {"labels": [LABEL, "gpu"], "status": "queued"}]
        self.assertEqual(queued(jobs, LABEL), 2)
        self.assertEqual(queued(jobs, SEED_LABEL), 1)


def seed(generation=0, disk=30):
    return SimpleNamespace(labels={"generation": str(generation), "disk": str(disk)})


class SeedChoice(unittest.TestCase):
    def test_jobs_fork_the_newest_seed_or_boot_the_base_image(self):
        newest, older = seed(), seed()
        self.assertIs(seed_parent([newest, older], "jobs"), newest)
        self.assertIsNone(seed_parent([], "jobs"))

    def test_a_refresh_forks_the_previous_seed(self):
        newest = seed(generation=SEED_GENERATIONS - 2)
        self.assertIs(seed_parent([newest], "seed"), newest)

    def test_a_refresh_starts_cold_after_its_generations_or_a_full_disk(self):
        self.assertIsNone(seed_parent([seed(generation=SEED_GENERATIONS - 1)], "seed"))
        self.assertIsNone(seed_parent([seed(disk=SEED_DISK_PERCENT)], "seed"))
        self.assertIsNotNone(seed_parent([seed(generation=SEED_GENERATIONS - 1)], "jobs"))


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


if __name__ == "__main__":
    unittest.main()
