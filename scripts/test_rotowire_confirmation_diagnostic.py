import unittest
from datetime import datetime
import json
from unittest.mock import patch
from urllib.error import URLError
from scripts import parse_rotowire_goalies as parser
from scripts.parse_rotowire_goalies import match_report
from scripts.audit_core43_rotowire_evidence import confirmation_events

class ConfirmationTests(unittest.TestCase):
    def setUp(self):
        self.row = dict(goalie="Example Allen", status="confirmed", venue="home",
                        date="2026-11-27", startTimeUTC="2026-11-27T20:00:00Z")
        self.article = dict(about={"name": "Example Allen"},
                            datePublished="2026-11-27T15:00:00Z",
                            dateModified="2026-11-27T15:00:00Z")
        self.observed = datetime.fromisoformat("2026-11-27T16:00:00Z")
    def check(self, wording, row=None, article=None, observed=None):
        return match_report({**self.article, "description": wording, **(article or {})},
                            {**self.row, **(row or {})}, ["Jets", "Winnipeg"],
                            observed or self.observed)
    def test_explicit_forms(self):
        for wording in (
            "Allen will guard the home net in Friday's clash against the Jets, per A Reporter of NHL.com.",
            "Allen will patrol the home crease against Winnipeg on Friday, A Reporter of NHL.com reports.",
            "Allen will patrol the home net in Friday's clash against the Jets, per A Reporter.",
            "Allen will defend the home net against Winnipeg on Friday.",
        ):
            with self.subTest(wording=wording):
                self.assertEqual(self.check(wording)["sourcePublishedAt"], "2026-11-27T15:00:00Z")
    def test_reject_ambiguous_and_wrong_match(self):
        for wording in (
            "Allen is expected to start at home against Winnipeg on Friday.",
            "Allen is set to start at home against Winnipeg on Friday.",
            "Allen will patrol the road net against Winnipeg on Friday.",
            "Allen will patrol the home net against Calgary on Friday.",
            "Allen will patrol the home net against Winnipeg on Saturday.",
            "Allen patrolled the home net against Winnipeg on Friday.",
        ):
            with self.subTest(wording=wording):
                self.assertIsNone(self.check(wording))
    def test_provenance_and_status(self):
        wording = "Allen will patrol the home net against Winnipeg on Friday."
        for article in (
            {"datePublished": None},
            {"datePublished": "2026-11-27T17:00:00Z"},
            {"dateModified": "2026-11-27T15:01:00Z"},
            {"dateModified": "invalid"},
            {"about": {"name": "Other Allen"}},
        ):
            with self.subTest(article=article):
                self.assertIsNone(self.check(wording, article=article))
        self.assertIsNone(self.check(wording, row={"status": "projected"}))
        self.assertIsNone(self.check(wording, observed=datetime.fromisoformat("2026-11-27T20:00:00Z")))

    def test_road_pipes_requires_explicit_same_game_report(self):
        # RotoWire 603600. Fixture timestamps exercise the existing time checks.
        wording = ("Hildeby will be between the road pipes against the Blues on Sunday, "
                   "according to Gabby Shirley of the Lightning's official site.")
        row = dict(goalie="Dennis Hildeby", status="confirmed", venue="away",
                   date="2026-12-13", startTimeUTC="2026-12-14T01:00:00Z")
        article = dict(about={"name": "Dennis Hildeby"}, description=wording,
                       datePublished="2026-12-14T00:41:00Z")
        observed = datetime.fromisoformat("2026-12-14T00:46:00Z")
        self.assertEqual(match_report(article, row, ["Blues", "St. Louis"], observed)["confirmationEvidence"], wording)
        for override in (
            {"description": wording.replace("will", "may")},
            {"description": wording.replace("Blues", "Stars")},
            {"description": wording.replace("Sunday", "Monday")},
            {"description": wording.replace("Hildeby", "Binnington")},
            {"dateModified": "2026-12-14T00:42:00Z"},
        ):
            with self.subTest(override=override):
                self.assertIsNone(match_report({**article, **override}, row, ["Blues", "St. Louis"], observed))
        self.assertIsNone(match_report(article, {**row, "venue": "home"}, ["Blues"], observed))
        self.assertIsNone(match_report(article, row, ["Blues"], datetime.fromisoformat(row["startTimeUTC"])))

    def test_exact_rejection_reasons_without_changing_acceptance(self):
        wording = "Allen will patrol the home net against Winnipeg on Friday."
        cases = [
            ({"datePublished": None}, "missing_or_invalid_publication_time"),
            ({"datePublished": "2026-11-27T15:00:00"}, "publication_timezone_missing"),
            ({"datePublished": "2026-11-27T17:00:00Z"}, "publication_after_observation"),
            ({"dateModified": "invalid"}, "invalid_modification_time"),
            ({"dateModified": "2026-11-27T15:01:00Z"}, "article_modified_or_timezone_missing"),
            ({"about": {"name": "Other Allen"}}, "article_player_mismatch"),
            ({"description": ""}, "missing_article_description"),
            ({"description": wording.replace("will", "may")}, "unsupported_or_mismatched_start_wording"),
        ]
        for override, reason in cases:
            with self.subTest(reason=reason):
                reasons = []
                article = {**self.article, "description": wording, **override}
                self.assertIsNone(match_report(article, self.row, ["Jets", "Winnipeg"],
                                               self.observed, rejection=reasons.append))
                self.assertEqual(reasons, [reason])
        reasons = []
        self.assertIsNotNone(match_report({**self.article, "description": wording},
                                          self.row, ["Jets", "Winnipeg"], self.observed,
                                          rejection=reasons.append))
        self.assertEqual(reasons, [])

    def test_headline_diagnostics_distinguish_missing_and_rejected_articles(self):
        row = {**self.row, "team": "CBJ", "opponent": "WPG", "gameId": 123}
        schedule = {"gameWeek": [{"games": [{"awayTeam": {"abbrev": "WPG",
                     "commonName": {"default": "Jets"}, "placeName": {"default": "Winnipeg"}},
                     "homeTeam": {"abbrev": "CBJ"}}]}]}
        path = "/hockey/headlines/example-allen-news-123"
        index = '<a href="' + path + '">Example Allen</a>'
        with patch.object(parser, "load", side_effect=URLError("offline")):
            result = parser.attach_reports([row.copy()], schedule, self.observed)
            self.assertEqual(result[0]["reason"], "news_index_unavailable")
        with patch.object(parser, "load", return_value=""):
            result = parser.attach_reports([row.copy()], schedule, self.observed)
            self.assertEqual(result[0]["reason"], "no_player_headline_link")
        for page, reason in [
            ("<html></html>", "no_json_ld"),
            ('<script type="application/ld+json">{bad}</script>', "invalid_article_json"),
            ('<script type="application/ld+json">{}</script>', "no_news_article"),
        ]:
            with self.subTest(reason=reason), patch.object(parser, "load", side_effect=[index, page]):
                target = row.copy()
                result = parser.attach_reports([target], schedule, self.observed)
                self.assertEqual(result[0]["status"], "rejected")
                self.assertEqual(result[0]["attempts"][0]["reasons"], [reason])
                self.assertNotIn("confirmationEvidence", target)
        article = {**self.article, "@type": "NewsArticle",
                   "description": "Allen will patrol the home net against Winnipeg on Friday."}
        page = '<script type="application/ld+json">' + json.dumps(article) + '</script>'
        with patch.object(parser, "load", side_effect=[index, page]):
            target = row.copy()
            result = parser.attach_reports([target], schedule, self.observed)
            self.assertEqual(result[0]["status"], "accepted")
            self.assertTrue(result[0]["attempts"][0]["accepted"])
            self.assertEqual(target["confirmationEvidence"], article["description"])


    def test_schedule_roster_fallback_and_v2_timing(self):
        kickoff = "2026-12-14T01:00:00Z"
        game = {"id": 2026020530, "startTimeUTC": kickoff,
                "awayTeam": {"abbrev": "TBL"},
                "homeTeam": {"abbrev": "STL", "commonName": {"default": "Blues"}}}
        schedule = {"gameWeek": [{"date": "2026-12-13", "games": [game]}]}
        rosters = {"Tampa": {"abbrev": "TBL", "goalies": ["Dennis Hildeby", "Example Starter"]},
                   "St. Louis": {"abbrev": "STL", "goalies": ["Example Home"]}}
        observed = datetime.fromisoformat("2026-12-14T00:46:00Z")
        missing = list(parser.missing_card_sides([], [], schedule, rosters, observed))
        self.assertEqual({row["team"] for row in missing}, {"TBL", "STL"})
        away = next(row for row in missing if row["team"] == "TBL")
        path = "/hockey/headlines/dennis-hildeby-news-getting-start-in-st-louis-603600"
        index = f"<a href='https://www.rotowire.com{path}'>Hildeby</a>"
        article = {"@type": "NewsArticle", "about": {"name": "Dennis Hildeby"},
                   "description": "Hildeby will be between the road pipes against the Blues on Sunday."}
        for publication, read_time, wording, expected in (
            ("00:41", "00:46", article["description"], "published_after_v2_cutoff"),
            ("00:10", "00:46", article["description"], "observed_after_v2_cutoff"),
            ("00:10", "00:15", article["description"], "observed_by_v2_cutoff"),
            ("00:10", "00:15", "Hildeby will tend the road twine against the Blues on Sunday.", "observed_by_v2_cutoff"),
            ("00:10", "00:15", "Hildeby is expected to start Sunday.", "observed_by_v2_cutoff"),
        ):
            with self.subTest(publication=publication, read_time=read_time, wording=wording):
                target = dict(away)
                current = {**article, "datePublished": f"2026-12-14T{publication}:00Z", "description": wording}
                page = '<script type="application/ld+json">' + json.dumps(current) + '</script>'
                seen = datetime.fromisoformat(f"2026-12-14T{read_time}:00Z")
                run_start = datetime.fromisoformat("2026-12-14T00:00:00Z")
                with patch.object(parser, "load", side_effect=[index, page]):
                    diagnostics = parser.attach_reports([target], schedule, run_start, rosters, lambda: seen)
                self.assertEqual(diagnostics[0]["attempts"][0]["v2Timing"], expected)
                if wording == article["description"]:
                    self.assertEqual((target["goalie"], target["status"]), ("Dennis Hildeby", "confirmed"))
                    if expected != "observed_by_v2_cutoff":
                        self.assertIn((game["id"], "TBL", expected), confirmation_events(diagnostics))
                    else:
                        self.assertFalse(confirmation_events(diagnostics))
                else:
                    self.assertEqual(target["status"], "missing")
                    self.assertEqual((game["id"], "TBL", "unrecognized_wording_before_v2_cutoff")
                                     in confirmation_events(diagnostics), " will " in wording)
        issue = {"gameId": game["id"], "team": "TBL", "reason": "conflicting_goalies"}
        self.assertEqual([r["team"] for r in parser.missing_card_sides([], [issue], schedule, rosters, observed)], ["STL"])

    def test_projected_garand_card_and_disagreeing_starters(self):
        row = dict(gameId=2026020528, goalie="Dylan Garand", status="projected", team="NYR",
                   opponent="CBJ", date="2026-12-13", venue="home", startTimeUTC="2026-12-13T23:00:00Z")
        schedule = {"gameWeek": [{"games": [{"awayTeam": {"abbrev": "CBJ",
                     "placeName": {"default": "Columbus"}}, "homeTeam": {"abbrev": "NYR"}}]}]}
        rosters = {"Rangers": {"abbrev": "NYR", "goalies": ["Dylan Garand", "Example Allen"]}}
        observed = datetime.fromisoformat("2026-12-13T22:00:00Z")
        def article(name, text):
            data = {"@type": "NewsArticle", "about": {"name": name},
                    "description": text, "datePublished": "2026-12-13T15:51:18Z"}
            return '<script type="application/ld+json">' + json.dumps(data) + '</script>'

        garand_link = '<a href="/hockey/headlines/dylan-garand-news-603521">Garand</a>'
        allen_link = '<a href="/hockey/headlines/example-allen-news-603522">Allen</a>'
        garand = article("Dylan Garand", "Garand will patrol the home crease against Columbus on Sunday, "
                         "Peter Baugh of The Athletic reports.")
        allen = article("Example Allen", "Allen will patrol the home crease against Columbus on Sunday.")
        target = dict(row)
        with patch.object(parser, "load", side_effect=[garand_link, garand]):
            result = parser.attach_reports([target], schedule, observed, rosters)
        self.assertEqual(result[0]["status"], "accepted")
        self.assertEqual(target["status"], "confirmed")
        for card_status, responses in (
            ("projected", [garand_link + allen_link, garand, allen]),
            ("confirmed", [allen_link, allen]),
        ):
            with self.subTest(card_status=card_status), patch.object(parser, "load", side_effect=responses):
                target = {**row, "status": card_status}
                result = parser.attach_reports([target], schedule, observed, rosters)
                self.assertEqual(result[0]["reason"], "conflicting_starter_claims")
                self.assertNotIn("confirmationEvidence", target)

if __name__ == "__main__":
    unittest.main()
