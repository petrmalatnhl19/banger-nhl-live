import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).with_name("update_rosters.py").resolve()

def player(i):
    return {"id": i, "firstName": {"default": "Player"}, "lastName": {"default": str(i)}}

class RosterSourceTests(unittest.TestCase):
    def refresh(self, goalies):
        raw = {"forwards": [player(i) for i in range(1, 9)],
               "defensemen": [player(i) for i in range(9, 13)],
               "goalies": goalies}
        old = {"abbrev": "ANA", "updatedAt": "2020-01-01T00:00:00+00:00"}
        def response(req, **kwargs):
            if "/ANA/" in req.full_url:
                return io.BytesIO(json.dumps(raw).encode())
            raise OSError("offline fixture")
        with tempfile.TemporaryDirectory() as tmp:
            cwd = os.getcwd()
            try:
                os.chdir(tmp)
                Path("nhl_rosters.json").write_text(json.dumps({"teams": {"ducks": old}}))
                with patch("urllib.request.urlopen", side_effect=response), contextlib.redirect_stdout(io.StringIO()):
                    runpy.run_path(str(SCRIPT), run_name="__main__")
                return json.loads(Path("nhl_rosters.json").read_text())["teams"]["ducks"], old
            finally:
                os.chdir(cwd)

    def test_valid(self):
        actual, old = self.refresh([player(13)])
        self.assertNotEqual(actual, old)
        self.assertEqual(actual["playerIds"]["Player 13"], 13)

    def test_invalid_preserves_cache(self):
        for goalies in ([], [player(0)], [player(True)], [player(13), player(13)], [player(1)], [{"id": 13}]):
            with self.subTest(goalies=goalies):
                actual, old = self.refresh(goalies)
                self.assertEqual(actual, old)
