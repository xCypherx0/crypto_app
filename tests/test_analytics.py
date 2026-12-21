import json
import unittest

import numpy as np
import pandas as pd

from app.analytics import analyze


def sample(days=2600):
    idx = pd.date_range("2018-01-01", periods=days, freq="D")
    x = np.arange(days, dtype=float)
    df = pd.DataFrame(index=idx)
    for name, value in {"btc": 10000 + x * 4 + np.sin(x / 8) * 200,
                        "dxy": 95 + np.sin(x / 70), "dgs2": 2 + np.sin(x / 100),
                        "baa10y": 1 + np.sin(x / 80), "vix": 20 + np.sin(x / 11),
                        "move": 90 + np.sin(x / 13) * 4, "ovx": 30 + np.sin(x / 17) * 3,
                        "audjpy": 80 + np.sin(x / 40), "hyg": 80 + np.sin(x / 50)}.items():
        df[name] = value
    df["nfci"] = np.where(idx.weekday == 2, np.sin(x / 200), np.nan)
    df["gli"] = np.where(idx.is_month_end, 100 + x / 1000, np.nan)
    df["dg"] = np.where(idx.is_month_end, np.sin(x / 300), np.nan)
    return df


class AnalyticsTests(unittest.TestCase):
    def test_comparisons_keep_observation_dates_and_gaps(self):
        data = sample()
        data.loc["2018-01-02", "dxy"] = np.nan
        data.loc["2018-01-03", "dxy"] = 0
        data.loc["2018-01-04", "dgs2"] = 0
        result = analyze(data)["comparisons"]
        self.assertEqual(result["dxy"]["2018-01-01"], 95)
        self.assertNotIn("2018-01-02", result["dxy"])
        self.assertNotIn("2018-01-03", result["dxy"])
        self.assertEqual(result["dgs2"]["2018-01-04"], 0)
        self.assertEqual(len(result["nfci"]), data.nfci.count())

    def test_strict_json_and_results(self):
        result = analyze(sample())
        json.dumps(result, allow_nan=False, ensure_ascii=False)
        self.assertEqual(len(result["signals"]), 8)
        self.assertEqual([x["weeks"] for x in result["analogs"]], [4, 13, 26])
        self.assertGreater(result["summary"]["available_signals"], 3)
        self.assertIsNone(next(s for s in result["signals"] if s["id"] == "btc_vol")["score"])

    def test_chart_series_are_consistent_with_summary(self):
        result = analyze(sample())
        history = result["signal_history"]
        self.assertEqual(len(history), 104)
        self.assertEqual(history[-1]["score"], result["summary"]["score"])
        for signal in result["signals"]:
            self.assertEqual(history[-1][signal["id"]], signal["value"])
        for mode, field in (("score", "analogs"), ("factors", "factor_analogs")):
            for row in result[field]:
                points = result["observations"][mode][str(row["weeks"])]
                self.assertEqual(len(points), row["count"])
                self.assertEqual(points[-5:], row["examples"])
                self.assertNotIn("samples", row)
                if points:
                    self.assertAlmostEqual(np.median([p["return"] for p in points]),
                                           row["median_return"], places=3)

    def test_historical_points_do_not_change_with_future_data(self):
        df = sample()
        cutoff = pd.Timestamp("2023-12-29")
        early = analyze(df.loc[:cutoff])
        full = analyze(df)
        series = {row["date"]: row for row in full["series"]}
        self.assertEqual(early["series"][-1], series["2023-12-29"])

    def test_monthly_delay_and_stale_market(self):
        idx = pd.date_range("2024-01-01", "2024-04-30")
        df = pd.DataFrame(index=idx, columns=["btc", "gli", "dg"], dtype=float)
        df.loc["2024-01-31", ["gli", "dg"]] = [100, 2]
        df.loc["2024-01-01", "btc"] = 100
        result = analyze(df)
        series = {row["date"]: row for row in result["series"]}
        self.assertIsNone(series["2024-02-16"]["dg"])
        self.assertEqual(series["2024-02-23"]["dg"], 2)
        self.assertIsNone(series["2024-04-26"]["btc"])
        self.assertEqual(result["gli"][0]["date"], "2024-02-20")

    def test_missing_and_empty_data(self):
        self.assertEqual(analyze(pd.DataFrame(index=pd.DatetimeIndex([])))["series"], [])
        df = pd.DataFrame(index=pd.date_range("2024-01-01", periods=60))
        result = analyze(df)
        self.assertIsNone(result["summary"]["score"])
        self.assertTrue(all(x["count"] == 0 for x in result["analogs"]))


if __name__ == "__main__":
    unittest.main()
