import unittest
from datetime import datetime
import json
from unittest.mock import patch
from urllib.error import URLError
from scripts import parse_rotowire_goalies as parser
from scripts.parse_rotowire_goalies import match_report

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

if __name__ == "__main__":
    unittest.main()
