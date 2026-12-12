"""Rebuild the bundled snapshot from local read-only cache and GLI JSON."""
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.sources import COLUMNS, DEFAULT_GLI, SEED, _clean, read_gli  # noqa: E402

CACHE = Path(r"D:\macro_dashboard\cache")
FILES = {"btc": "btc_y", **{key: key for key in ("dxy", "dgs2", "nfci", "baa10y", "vix", "move", "ovx", "audjpy", "hyg")}}


def main():
    series = []
    for name, filename in FILES.items():
        raw = pd.read_csv(CACHE / f"{filename}.csv", index_col="date")["value"]
        if name == "btc":
            earlier = pd.read_csv(CACHE / "cm_btc.csv", index_col="date")["PriceUSD"]
            raw = raw.combine_first(earlier)
        series.append(_clean(raw, name))
    data = pd.concat(series + [read_gli(DEFAULT_GLI)], axis=1).reindex(columns=COLUMNS).sort_index()
    data.index.name = "date"
    SEED.parent.mkdir(parents=True, exist_ok=True)
    data.to_csv(SEED, date_format="%Y-%m-%d", compression="gzip")
    print(f"{len(data)} dates, {data.index.min():%Y-%m-%d} to {data.index.max():%Y-%m-%d}: {SEED}")


if __name__ == "__main__":
    main()
