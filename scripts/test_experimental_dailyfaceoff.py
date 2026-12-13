import unittest
from html import escape
from experimental_dailyfaceoff import parse, parse_lines, validate_roster

OTT = """Ottawa Senators NHL Line Combinations
Last updated: 2026-11-03T18:43:19.045Z
Forwards
LW
C
RW
Fabian Zetterlund
Tim Stützle
Dylan Cozens
Philip Tomasino
Shane Pinto
Drake Batherson
Michael Amadio
Ridly Greig
Claude Giroux
Nick Cousins
Stephen Halliday
Sammy Blais
Click player jersey for news, stats and more!
Defensive Pairings
Jake Sanderson
Artem Zub
Thomas Chabot
Jordan Spence
Nikolas Matinpalo
Carter Yakemchuk
Click player jersey for news, stats and more!
Ottawa Senators Team Cap Summary
Cap Summary
2026-27
1st Powerplay Unit
Drake Batherson
Stephen Halliday
Dylan Cozens
Tim Stützle
Jake Sanderson
Click player jersey for news, stats and more!
2nd Powerplay Unit
Ridly Greig
Shane Pinto
Claude Giroux
Fabian Zetterlund
Thomas Chabot
Click player jersey for news, stats and more!
1st Penalty Kill Unit
Shane Pinto
Ridly Greig
Jake Sanderson
Artem Zub
Click player jersey for news, stats and more!
2nd Penalty Kill Unit
Tim Stützle
Michael Amadio
Thomas Chabot
Nikolas Matinpalo
Click player jersey for news, stats and more!
Goalies
Samuel Ersson
Jonas Johansson
Click player jersey for news, stats and more!
Injuries
ir
Linus Ullmark
""".splitlines()

class DailyFaceoffPreviewTests(unittest.TestCase):
 def test_ottawa_chart(self):
  result=parse_lines(OTT,"OTT","https://example.test")
  self.assertEqual(result["status"],"parsed_unverified_do_not_publish")
  self.assertEqual(len(result["forwards"]),4)
  self.assertEqual(len(result["defense"]),3)
  self.assertEqual(result["forwards"][0],["Fabian Zetterlund","Tim Stützle","Dylan Cozens"])
  self.assertEqual(result["goalies"],["Samuel Ersson","Jonas Johansson"])
  self.assertEqual(len(result["powerplay"]),2)
  self.assertEqual(len(result["penaltykill"]),2)
  self.assertEqual(result["sourceUpdatedAt"],"2026-11-03T18:43:19.045Z")
  self.assertIsNone(result["startingGoalie"])
 def test_live_chart_ignores_editorial_sections_and_reads_visible_timestamp(self):
  before,stamp,*chart=OTT
  markup=(f"<div>{escape(before)}</div><div>Last updated: <time>{stamp.split()[-1]}</time></div>" +
          "".join(f"<div>{escape(line)}</div>" for line in chart) +
          "<div>Badges:</div><h2>Goalies</h2><p>Editorial commentary about the crease.</p>")
  result=parse(markup,"OTT","https://example.test")
  self.assertEqual(result["status"],"parsed_unverified_do_not_publish")
  self.assertEqual(result["sourceUpdatedAt"],"2026-11-03T18:43:19.045Z")
  self.assertEqual(result["goalies"],["Samuel Ersson","Jonas Johansson"])
  self.assertEqual((len(result["powerplay"]),len(result["penaltykill"])),(2,2))
  self.assertFalse(result["diagnostic"]["sourceReusePermissionVerified"])

 def test_missing_line_fails_closed(self):
  lines=OTT.copy()
  lines.remove("Sammy Blais")
  result=parse_lines(lines,"OTT","https://example.test")
  self.assertEqual(result["status"],"incomplete_or_unrecognized")
  self.assertEqual(result["forwards"],[])
 def test_no_goalies_fails_closed(self):
  lines=[s for s in OTT if s not in ("Samuel Ersson","Jonas Johansson")]
  result=parse_lines(lines,"OTT","https://example.test")
  self.assertEqual(result["status"],"incomplete_or_unrecognized")


class SpecialTeamsRosterTests(unittest.TestCase):
 def setUp(self):
  self.result=parse_lines(OTT,"OTT","https://example.test")
  self.roster={}
  next_id=1
  for field,group in (("forwards","forwards"),("defense","defensemen"),("goalies","goalies")):
   self.roster[group]=[]
   for unit in self.result[field]:
    for name in unit if isinstance(unit,list) else [unit]:
     first,last=name.split(" ",1)
     self.roster[group].append({"id":next_id,"firstName":{"default":first},"lastName":{"default":last}})
     next_id+=1
 def check(self):
  validate_roster(self.result,self.roster)
  self.assertFalse(self.result["diagnostic"]["sourceReusePermissionVerified"])
  self.assertIsNone(self.result["startingGoalie"])
  return self.result["diagnostic"]["specialTeamsRosterValidation"]
 def test_valid_units_have_unique_nhl_ids(self):
  reports=self.check()
  for field,size in (("powerplay",5),("penaltykill",4)):
   self.assertEqual(reports[field]["status"],"validated")
   self.assertEqual(len(reports[field]["playerIds"]),2)
   self.assertTrue(all(len(set(unit))==size for unit in reports[field]["playerIds"]))
  self.assertEqual(self.result["status"],"roster_validated_source_permission_pending")
 def test_unknown_player_or_goalie_rejected(self):
  self.result["powerplay"][0][0]="Unknown Skater"
  self.result["penaltykill"][0][0]=self.result["goalies"][0]
  reports=self.check()
  self.assertEqual(reports["powerplay"]["status"],"rejected")
  self.assertEqual(reports["penaltykill"]["status"],"rejected")
  self.assertEqual(self.result["status"],"parsed_unverified_do_not_publish")
 def test_duplicate_and_ambiguous_identity_rejected(self):
  self.result["powerplay"][0][0]=self.result["powerplay"][0][1]
  player=next(p for p in self.roster["forwards"] if p["firstName"]["default"]=="Shane")
  self.roster["forwards"].append(dict(player,id=999))
  reports=self.check()
  self.assertEqual(reports["powerplay"]["status"],"rejected")
  self.assertEqual(reports["penaltykill"]["status"],"rejected")
 def test_missing_id_and_missing_units_not_verified(self):
  player=next(p for p in self.roster["forwards"] if p["firstName"]["default"]=="Drake")
  player.pop("id")
  self.result["penaltykill"]=[]
  reports=self.check()
  self.assertEqual(reports["powerplay"]["status"],"rejected")
  self.assertEqual(reports["penaltykill"],{"status":"missing","playerIds":[]})

if __name__=="__main__":unittest.main()
