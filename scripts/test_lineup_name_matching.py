"""Offline regression checks for NHL player-name normalization."""
import ast
from html.parser import HTMLParser
import re
import unicodedata
import unittest
from pathlib import Path

source=Path("scripts/update_lineups.py").read_text(encoding="utf-8")
tree=ast.parse(source)
nodes=[n for n in tree.body if isinstance(n,(ast.FunctionDef,ast.ClassDef)) and n.name in {"normalize","split_projection_row","projection_aliases","TableParser","strip_player","parse_secondary","validate_special_units"}]
module=ast.Module(body=nodes,type_ignores=[])
namespace={"re":re,"unicodedata":unicodedata,"HTMLParser":HTMLParser}
exec(compile(ast.fix_missing_locations(module),"<normalize>","exec"),namespace)
normalize=namespace["normalize"]

class NameNormalizationTests(unittest.TestCase):
 def test_nhl_spacing_and_hyphenated_names(self):
  split = namespace["split_projection_row"]
  self.assertEqual(split("Trevor Zegras --Sean Couturier -- Noel Acciari"), ["Trevor Zegras", "Sean Couturier", "Noel Acciari"])
  self.assertEqual(split("Jean-Gabriel Pageau -- Ty Dellandrea --Adam Gaudette"), ["Jean-Gabriel Pageau", "Ty Dellandrea", "Adam Gaudette"])
  self.assertEqual(split("Parker Kelly -- Fedor Svechkov"), ["Parker Kelly", "Fedor Svechkov"])
 def test_alias_requires_roster_id_team_and_role(self):
  resolve = namespace["projection_aliases"]
  player = {"id":8482516,"firstName":{"default":"Matthew"},"lastName":{"default":"Kessel"}}
  self.assertEqual(resolve("NYI", {"defensemen":[player]}), {"Matt Kessel":"Matthew Kessel"})
  self.assertFalse(resolve("NYI", {"forwards":[player]}))
  self.assertFalse(resolve("NYI", {"defensemen":[dict(player,id=1)]}))
  self.assertFalse(resolve("MTL", {"defensemen":[player]}))
 def test_multiple_aliases_and_identity_guards(self):
  resolve = namespace["projection_aliases"]
  def player(i, first, last):
   return {"id":i,"firstName":{"default":first},"lastName":{"default":last}}
  wood=player(8484241,"Matthew","Wood")
  mahura=player(8479372,"Josh","Mahura")
  ritchie=player(8484221,"Calum","Ritchie")
  kessel=player(8482516,"Matthew","Kessel")
  roster={"forwards":[wood],"defensemen":[mahura]}
  self.assertEqual(resolve("SEA",roster),{"Mathew Wood":"Matthew Wood","Joshua Mahura":"Josh Mahura"})
  self.assertEqual(resolve("NYI",{"forwards":[ritchie],"defensemen":[kessel]}),{"Cal Ritchie":"Calum Ritchie","Matt Kessel":"Matthew Kessel"})
  self.assertFalse(resolve("SEA",{"forwards":[mahura],"defensemen":[wood]}))
  self.assertFalse(resolve("SEA",{"forwards":[dict(wood,id=1)],"defensemen":[dict(mahura,id=2)]}))
  self.assertFalse(resolve("SEA",{"forwards":[player(8484241,"Other","Wood")]}))
  self.assertFalse(resolve("NYI",roster))
  self.assertFalse(resolve("SEA",{}))
 def test_projected_line_heading_variants(self):
  headings = ["Blackhawks projected lines", "Bruins projected lineup"]
  for heading in headings:
   self.assertIsNotNone(re.fullmatch(r"(.{2,55}?) projected (?:lineup|lines)", heading, re.I))
 def test_accents(self):
  self.assertEqual(normalize("Tim Stützle"),normalize("Tim Stutzle"))
  self.assertEqual(normalize("Juuso Välimäki"),normalize("Juuso Valimaki"))
  self.assertEqual(normalize("Alexis Lafrenière"),normalize("Alexis Lafreniere"))
 def test_distinct_players_stay_distinct(self):
  self.assertNotEqual(normalize("Jacob Slavin"),normalize("Jalen Chatfield"))
  self.assertNotEqual(normalize("Tim Stutzle"),normalize("Shane Pinto"))
 def test_verified_full_name_aliases(self):
  self.assertEqual(normalize("Mikey Eyssimont"),normalize("Michael Eyssimont"))
  self.assertEqual(normalize("William Borgen"),normalize("Will Borgen"))
  self.assertNotEqual(normalize("William Borgen"),normalize("William Nylander"))
  self.assertEqual(normalize("Jacob Slavin"),normalize("Jaccob Slavin"))
  self.assertEqual(normalize("Ivan Stenberg"),normalize("Ivar Stenberg"))
 def test_punctuation(self):
  self.assertEqual(normalize("O’Reilly"),normalize("O'Reilly"))


class SpecialTeamsTests(unittest.TestCase):
 def row(self,label,players):
  return "<tr>"+"".join("<td>"+p+"</td>" for p in [label]+players)+"</tr>"
 def test_explicit_units_out_of_order(self):
  a=["A","B","C","D","E"]
  b=["F","G","H","I","J"]
  raw="<h2>Power Play</h2><table>"+self.row("PP2",b)+self.row("PP1",a)+"</table><h2>Penalty Kill</h2><table>"+self.row("PK2",b[:4])+self.row("PK1",a[:4])+"</table>"
  _,_,pp,pk,_=namespace["parse_secondary"](raw)
  self.assertEqual(pp,{1:a,2:b})
  self.assertEqual(pk,{1:a[:4],2:b[:4]})
 def test_reject_incomplete_and_duplicate_players(self):
  raw="<h2>Power Play</h2><table>"+self.row("PP1",["A","B","C","D"])+self.row("PP2",["A","a","C","D","E"])+"</table>"
  self.assertEqual(namespace["parse_secondary"](raw)[2],{})
 def test_duplicate_unit_label_is_ambiguous(self):
  row=self.row("PK1",["A","B","C","D"])
  raw="<h2>Penalty Kill</h2><table>"+row+row+row+"</table>"
  self.assertEqual(namespace["parse_secondary"](raw)[3],{1:None})


class SpecialUnitIdentityTests(unittest.TestCase):
 def roster(self):
  return {"forwards":[{"id":i,"firstName":{"default":"Player"},"lastName":{"default":chr(64+i)}} for i in range(1,11)],"goalies":[{"id":99,"firstName":"Goalie","lastName":"Test"}]}
 def units(self):
  return [["Player "+chr(64+i) for i in range(1,6)],["Player "+chr(64+i) for i in range(6,11)]]
 def test_verified_ids(self):
  team={"powerplay":self.units()}
  namespace["validate_special_units"](team,self.roster())
  self.assertEqual(team["powerplayPlayerIds"],[list(range(1,6)),list(range(6,11))])
 def test_unknown_or_goalie_rejected(self):
  for name in ("Other Club","Goalie Test"):
   team={"powerplay":self.units(),"forwards":[["unchanged"]]}
   team["powerplay"][0][0]=name
   namespace["validate_special_units"](team,self.roster())
   self.assertNotIn("powerplay",team)
   self.assertEqual(team["forwards"],[["unchanged"]])
 def test_ambiguous_identity_rejected(self):
  roster=self.roster()
  roster["forwards"].append(dict(roster["forwards"][0],id=100))
  team={"powerplay":self.units()}
  namespace["validate_special_units"](team,roster)
  self.assertNotIn("powerplay",team)

class SpecialCoverageTests(unittest.TestCase):
 def setUp(self):
  import unicodedata
  tree=ast.parse(Path("scripts/check_lineups_coverage.py").read_text(encoding="utf-8"))
  fn=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="special_verified")
  env={"re":re,"unicodedata":unicodedata}
  exec(compile(ast.Module(body=[fn],type_ignores=[]),"<coverage>","exec"),env)
  self.verify=env["special_verified"]
  names=["Player "+chr(65+i) for i in range(10)]
  self.roster={"forwards":names[:6],"defense":names[6:],"goalies":["Goalie Test"],"playerIds":dict(zip(names,range(1,11)),**{"Goalie Test":99})}
  self.record={"powerplay":[names[:5],names[5:]],"powerplayPlayerIds":[list(range(1,6)),list(range(6,11))],"powerplaySource":{"status":"undated_projection"}}
 def test_verified_roster_coverage(self):
  self.assertTrue(self.verify(self.record,self.roster,"powerplay",5))
 def test_wrong_team_id_or_mismatched_player(self):
  self.record["powerplayPlayerIds"][0][0]=999
  self.assertFalse(self.verify(self.record,self.roster,"powerplay",5))
  self.record["powerplayPlayerIds"][0]=[2,1,3,4,5]
  self.assertFalse(self.verify(self.record,self.roster,"powerplay",5))
 def test_goalie_rejected(self):
  self.record["powerplay"][0][0]="Goalie Test"
  self.record["powerplayPlayerIds"][0][0]=99
  self.assertFalse(self.verify(self.record,self.roster,"powerplay",5))
 def test_missing_roster_and_invalid_record(self):
  self.assertFalse(self.verify(self.record,{},"powerplay",5))
  self.assertFalse(self.verify(None,self.roster,"powerplay",5))
 def test_missing_source_and_duplicate_ids(self):
  self.record["powerplaySource"]={}
  self.assertFalse(self.verify(self.record,self.roster,"powerplay",5))
  self.record["powerplaySource"]={"status":"undated_projection"}
  self.record["powerplayPlayerIds"][0][0]=2
  self.assertFalse(self.verify(self.record,self.roster,"powerplay",5))

class IndependentSpecialPublicationTests(unittest.TestCase):
 def setUp(self):
  from copy import deepcopy
  self.base={"stars":{"publishedAt":"2026-12-05T12:00:00Z","forwards":[["A","B","C"]],"defense":[["D","E"]]}}
  self.selected=deepcopy(self.base)
  self.special={"stars":{"powerplay":[["A","B","C","D","E"],["F","G","H","I","J"]],"powerplayPlayerIds":[list(range(1,6)),list(range(6,11))],"powerplaySource":{"status":"undated_projection"}}}
 def test_special_only_preserves_dated_projection(self):
  from scripts.lineups_team_selection import apply_special_units
  self.assertTrue(apply_special_units(self.selected,self.special,self.base))
  for k,v in self.base["stars"].items():
   self.assertEqual(self.selected["stars"][k],v)
  self.assertEqual(self.selected["stars"]["powerplay"],self.special["stars"]["powerplay"])
  self.assertNotIn("powerplay",self.base["stars"])
 def test_unverified_removal_does_not_authorize_publication(self):
  from scripts.lineups_team_selection import apply_special_units
  self.selected["stars"].update(self.special["stars"])
  self.assertFalse(apply_special_units(self.selected,{},self.base))
  self.assertNotIn("powerplay",self.selected["stars"])
 def test_identical_verified_units_are_not_new(self):
  from copy import deepcopy
  from scripts.lineups_team_selection import apply_special_units
  self.base["stars"].update(deepcopy(self.special["stars"]))
  self.selected=deepcopy(self.base)
  self.assertFalse(apply_special_units(self.selected,self.special,self.base))
 def test_unrelated_fields_not_overwritten(self):
  from scripts.lineups_team_selection import apply_special_units
  self.special["stars"]["publishedAt"]="2026-12-09T12:00:00Z"
  apply_special_units(self.selected,self.special,self.base)
  self.assertEqual(self.selected["stars"]["publishedAt"],self.base["stars"]["publishedAt"])

if __name__=="__main__":unittest.main()
