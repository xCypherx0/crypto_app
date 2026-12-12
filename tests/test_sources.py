import json
from pathlib import Path
from unittest.mock import patch

import pandas as pd

from app.sources import COLUMNS, load_seed, read_gli, refresh


def test_seed_is_sparse_and_has_closed_months():
    frame = load_seed()
    assert list(frame.columns) == COLUMNS
    assert frame.index.is_unique and frame.index.is_monotonic_increasing
    assert frame["btc"].notna().any() and frame["gli"].notna().any()
    assert frame["gli"].dropna().index.is_month_end.all()
    assert frame.isna().any().any()


def test_import_excludes_partial_month_and_uses_supplied_dg():
    pairs = [["2020-01", 50], ["2020-02", 52]]
    payload = {"now": {"closed": {"month": "2020-01"}}, "gli": pairs,
               "blocks": {key: pairs for key in ("cb", "psl", "xb", "spr")},
               "sig": {"dg": {"s": "2020-01", "v": [0.7, 0.9]}}}
    with patch.object(Path, "read_text", return_value=json.dumps(payload)):
        result = read_gli(Path("gli.json"))
    assert list(result.index) == [pd.Timestamp("2020-01-31")]
    assert result.loc["2020-01-31", "dg"] == 0.7


def test_refresh_is_sparse_and_isolates_failed_source():
    old = pd.DataFrame(index=pd.DatetimeIndex(["2020-01-01"], name="date"), columns=COLUMNS, dtype=float)
    old.loc["2020-01-01", "dgs2"] = 1.0
    def fred(name, symbol, start):
        if name == "nfci":
            raise OSError("offline")
        return pd.Series([1.0, 2.0], index=pd.to_datetime(["2020-01-01", "2020-01-02"]), name=name)
    with patch("app.sources._fred", side_effect=fred), patch("app.sources._yahoo", side_effect=OSError("offline")), patch("app.sources.read_gli", side_effect=OSError("offline")):
        changed, status = refresh(old)
    assert pd.isna(changed.loc["2020-01-01", "dgs2"])
    assert changed.loc["2020-01-02", "dgs2"] == 2.0
    assert status["nfci"].startswith("error:") and status["dgs2"].startswith("ok:")
