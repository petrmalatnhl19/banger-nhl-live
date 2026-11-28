import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).with_name("lineup_core_v2.py")

class AlignmentDiagnostics(unittest.TestCase):
    def test_report(self):
        base = {"forwards": [["f1","f2","f3"],["f4","f5","f6"],["f7","f8","f9"]],
                "defense": [["d1","d2"],["d3","d4"],["d5","d6"]],
                "projectedAlignment": {"forwards":11,"defense":7,
                    "extraForwardUnit":["f10","f11"],"extraDefenders":["d7"]}}
        import copy
        teams = {k: copy.deepcopy(base) for k in ("sabres","jets","devils","flames","kraken")}
        teams["devils"]["projectedAlignment"]["extraDefenders"] = ["f1"]
        teams["flames"]["partialFormations"] = [{"verifiedPlayers":["f10"]}]
        teams["kraken"]["projectedAlignment"]["extraForwardUnit"] = ["f10"]
        teams["stars"] = {"forwards":base["forwards"]+[["f10","f11","f12"]], "defense":base["defense"]}
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root/"scripts").mkdir()
            script = root/"scripts"/SCRIPT.name
            shutil.copyfile(SCRIPT, script)
            (root/"lineups.json").write_text(json.dumps({"teams":teams}), encoding="utf-8")
            subprocess.run([sys.executable,str(script)],check=True,capture_output=True)
            report = json.loads((root/"lineup_core_report.json").read_text())
        for slug in ("sabres","jets"):
            self.assertTrue(report["teams"][slug]["complete"])
            self.assertEqual(report["teams"][slug]["missingForwardLines"],0)
            self.assertFalse(report["teams"][slug]["alternativeFormationVerified"])
        for slug in ("devils","flames","kraken"):
            self.assertFalse(report["teams"][slug]["complete"])
        self.assertTrue(report["teams"]["stars"]["complete"])
        self.assertEqual(report["summary"]["complete"],3)

if __name__ == "__main__":
    unittest.main()
