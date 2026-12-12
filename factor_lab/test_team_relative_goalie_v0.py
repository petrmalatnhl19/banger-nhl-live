import unittest
from factor_lab.team_relative_goalie_v0 import adjusted_sv, relative, transform, COEFFICIENT

class TeamRelativeGoalieTests(unittest.TestCase):
    def test_prior(self):
        self.assertAlmostEqual(adjusted_sv(12,120),90)
    def test_pooled_reference(self):
        self.assertAlmostEqual(relative("a",{"a":(10,200),"b":(30,200)}),
                               adjusted_sv(10,200)-adjusted_sv(40,400))
    def test_equal_samples(self):
        self.assertAlmostEqual(relative("a",{"a":(12,120),"b":(12,120)}),0)
    def test_direction(self):
        self.assertEqual(COEFFICIENT,.025)
        self.assertEqual(transform(3,3,2,-2),(3.05,2.95))
    def test_floor(self):
        self.assertEqual(transform(0,0,2,2),(0,0))
    def test_invalid(self):
        for ga,sa in [(-1,20),(21,20),(0,0),(float("nan"),20),(True,20)]:
            with self.assertRaises(ValueError):
                adjusted_sv(ga,sa)
    def test_missing(self):
        with self.assertRaises(ValueError):
            relative("a",{"a":(1,20)})
        with self.assertRaises(ValueError):
            relative("c",{"a":(1,20),"b":(2,20)})
    def test_nonfinite(self):
        with self.assertRaises(ValueError):
            transform(3,3,float("inf"),0)
