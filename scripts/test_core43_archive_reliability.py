import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
FILES = ("core43-v2-automatic-dryrun.yml", "core43-pregame-readiness.yml")

class ArchiveReliabilityContract(unittest.TestCase):
    def test_workflow_contracts(self):
        for name in FILES:
            with self.subTest(workflow=name):
                source = (ROOT / ".github/workflows" / name).read_text()
                for fragment in (
                    "workflows: ['CORE 4.3 confirmed starter feed']",
                    "types: [completed]", "branches: [main]",
                    "github.event.workflow_run.conclusion == 'success'",
                    "github.event.workflow_run.head_branch == 'main'",
                    "github.event.workflow_run.head_repository.full_name == github.repository",
                    "github.event.workflow_run.event == 'schedule'",
                    "github.event.workflow_run.event == 'workflow_dispatch'",
                    "github.event.workflow_run.event == 'push'",
                    "github.event_name != 'workflow_run'",
                    "schedule:", "workflow_dispatch:", "cancel-in-progress: false",
                    "contents: read", "upstream_completion_age_seconds",
                    "uses: actions/checkout@v4",
                ):
                    self.assertIn(fragment, source)
                self.assertNotIn("ref: ${{ github.event.workflow_run", source)
                self.assertNotIn("method:'POST'", source)

if __name__ == "__main__":
    unittest.main()
