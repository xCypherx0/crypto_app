"""Запуск внешней модели Capital Wars v6 на приватной копии ее кеша."""
import json
import os
import shutil
import sys
from pathlib import Path

import pandas as pd
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
WORK = ROOT / ".local" / "gli"
OUTPUT = WORK / "latest.json"


def main():
    source = Path(os.environ["GLI_MODEL_DIR"]).resolve(strict=True)
    WORK.mkdir(parents=True, exist_ok=True)
    for name in ("cw_fetch.py", "cw_gli.py"):
        shutil.copy2(source / name, WORK / name)
    if not (WORK / "cache").exists():
        shutil.copytree(source / "cache", WORK / "cache")
    shutil.copytree(source / "src4", WORK / "src4", dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    sys.path.insert(0, str(WORK))
    import cw_fetch
    import cw_gli

    if "--offline" not in sys.argv:
        # Берем только источники для построения GLI, без исследовательских серий.
        required = """pboc_afre imf_cn_credit us_bank_credit ecb_loans_g bis_cbta_usd
            bis_cbta_xdc bis_tc_xdc bis_tc_usd bis_lbs bis_eurodollar us_fed_assets
            us_reserves us_custody us_soma us_tga us_rrp us_bank_ust ofr_mmf ofr_tri_repo
            us_rates ofr_fsi h15_ed3m h15_tb3m h15_fcp3m bis_tc_gdp us_rrp_h41
            us_rbc us_cic us_remit pboc_cbbs z1 us_debt_public pd_w yd_move bis_xru
            ecb_m3_g bis_lbs_cp bis_tc_usd_cty tic_m bop_q""".split()
        cw_fetch.JOBS = {k: v for k, v in cw_fetch.JOBS.items() if k in required}
        cw_fetch.fetch_all(workers=3)
        print("\n".join(cw_fetch.LOG))
        if any(line.startswith("FAIL") for line in cw_fetch.LOG):
            raise RuntimeError("GLI: incomplete refresh, preserving previous result")

    result = cw_gli.build()
    closed = pd.Timestamp.today().to_period("M") - 1
    end = closed.to_timestamp("M")
    gli = result["gli"].loc[:end].dropna()
    if gli.index[-1] != end or not 0 <= gli.iloc[-1] <= 100:
        raise ValueError("Invalid GLI or missing month")

    def pairs(series, digits):
        return [[d.strftime("%Y-%m"), round(x, digits)] for d, x in series.loc[:end].dropna().items()]

    index = pd.date_range("2011-01-31", end, freq="ME")
    dg = result["gz_rt"].diff(6).reindex(index)
    phases = result["phase"].reindex(index)
    if pd.isna(dg.iloc[-1]) or pd.isna(phases.iloc[-1]):
        raise ValueError("Incomplete GLI")
    payload = {
        "now": {"closed": {"month": str(closed)}},
        "gli": pairs(gli, 1),
        "blocks": {k: pairs(v, 2) for k, v in result["blocks"].items()},
        "sig": {"dg": {"s": "2011-01", "v": [None if pd.isna(v) else round(v, 2) for v in dg]}},
        "phase": {"s": "2011-01", "v": [None if pd.isna(v) else v[0] for v in phases]},
    }
    print(closed, payload["gli"][-1], payload["sig"]["dg"]["v"][-1])
    path = OUTPUT.with_suffix(".tmp")
    path.write_text(json.dumps(payload, allow_nan=False), encoding="utf-8")
    path.replace(OUTPUT)


if __name__ == "__main__":
    main()
