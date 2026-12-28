"""Nightly facts for every US-listed stock, for the search box. Writes stockdata/, which the workflow publishes to the
stock-data branch as a single commit, so the history does not grow.

Sources: Yahoo Finance (prices, industry, descriptions) and the SEC's nightly bulk files (filings, cash, sales).
"""
import datetime as dt, json, os, sys, time, urllib.request, zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import yfinance as yf

import radar as r
import update as u

OUT, TMP = u.ROOT / "stockdata", Path(os.environ.get("RUNNER_TEMP", "/tmp"))
BULK = {"facts": "https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip", "subs": "https://www.sec.gov/Archives/edgar/daily-index/bulkdata/submissions.zip"}
ABOUT_PER_RUN = int(os.environ.get("ABOUT_PER_RUN", "700"))


def download(name):
    path = TMP / f"{name}.zip"
    req = urllib.request.Request(BULK[name], headers={"User-Agent": f"Catalyst Tracker {u.CONTACT}"})
    with urllib.request.urlopen(req, timeout=120) as src, open(path, "wb") as dst:
        while chunk := src.read(1 << 20):
            dst.write(chunk)
    return path


def read_sec(job):
    """Cash and recent filings for a batch of companies, out of the bulk files."""
    ciks, out = job, {}
    with zipfile.ZipFile(TMP / "facts.zip") as f, zipfile.ZipFile(TMP / "subs.zip") as s:
        for cik, big in ciks:
            name, rec = f"CIK{cik:010d}.json", {}
            try:
                rec["cash"] = u.parse_cash(json.loads(f.read(name)))
            except Exception:
                rec["cash"] = None
            try:
                fl = u.parse_filings(json.loads(s.read(name)), cik, not big)
                rec["filings"] = [{k: x[k] for k in ("form", "date", "what", "url")} for x in fl[:6]]
                rec["selling"] = next((x["date"] for x in fl if x["form"] == "424B5" and (u.TODAY - dt.date.fromisoformat(x["date"])).days <= 90), None)
            except Exception:
                rec["filings"] = []
            out[cik] = rec
    return out


def abouts(ts):
    """Company descriptions hardly change, so fill them in over several nights and keep them."""
    path = TMP / "old/about.json"
    have = json.loads(path.read_text()) if path.exists() else {}
    bad = 0
    for t in [t for t in ts if t not in have][:ABOUT_PER_RUN]:
        try:
            i = yf.Ticker(t).info or {}
            text = (i.get("longBusinessSummary") or "").strip()
            cut = text[:420]
            have[t] = {"a": cut if len(text) <= 420 else cut[:cut.rfind(" ")] + "…", "n": i.get("numberOfAnalystOpinions") or 0, "c": i.get("country")}
            bad = 0
        except Exception:
            bad += 1
            if bad >= 8:
                print("descriptions stopped early", file=sys.stderr)
                break
        time.sleep(0.15)
    return {t: v for t, v in have.items() if t in set(ts)}


def main():
    t0 = time.time()
    say = lambda *a: print(round(time.time() - t0), *a, flush=True)
    ciks = {v["ticker"]: v["cik_str"] for v in u.get_json("https://www.sec.gov/files/company_tickers.json").values()}
    un = r.universe(low=2e7, high=1e14, floor=0.05, skip={"Shell Companies"}, classes=True)
    un = un[un.t.isin(ciks)].assign(cik=lambda d: d.t.map(ciks)).set_index("t").sort_values("cap", ascending=False)
    say("stocks", len(un))
    c, v = r.prices([*un.index, "IWM", "SPY"])
    un = un[un.index.isin(c.columns)]
    p, vol = c[un.index], v[un.index]
    ret, last = p.pct_change(fill_method=None), p.iloc[-1]
    n = p.notna().sum()
    back = lambda k: (last / p.iloc[-1 - k] - 1).where(n > k)
    x = un.assign(p=last, d1=back(1), r3=back(63), r6=back(126), r12=(p.iloc[-22] / p.iloc[0] - 1), y1=last / p.iloc[0] - 1, lo=p.min(), hi=p.max(), ext=last / p.iloc[-200:].mean(),
                  sd=ret.iloc[-21:].std(), spike=ret.iloc[-63:].max(), dv=(p * vol).iloc[-50:].mean(), days=n)
    x = x[x.p.notna() & (x.days >= 5)]
    base = x[x.cap.between(r.CAP_LOW, r.CAP_HIGH) & (x.p >= 1) & (x.dv >= 1e6)]
    # Rank every stock against the same small companies the radar uses.
    rank = lambda k: pd.Series(np.searchsorted(np.sort(base[k].dropna()), x[k]) / base[k].notna().sum(), x.index).where(x[k].notna())
    x["fresh3"], x["past12"] = rank("r3"), rank("r12")
    x["indmove"] = x.groupby("ind").d1.transform("median").where(x.groupby("ind").p.transform("size") >= 5)
    x["ind3"] = x.groupby("ind").r3.transform("median").where(x.groupby("ind").p.transform("size") >= 5)
    x["breadth"] = x.groupby("ind").ext.transform(lambda s: (s > 1).mean()).where(x.groupby("ind").p.transform("size") >= 5)
    x["new"] = ~x.sec.isin(r.OUT_SECTORS) & ~x.ind.str.contains(r.OUT_INDUSTRIES)
    rev, sh = r.facts(r.REV, False), r.facts(r.SHARES, True)
    say("prices and sales")
    for k in BULK:
        download(k)
    say("bulk files")
    todo = [(int(k), bool(b)) for k, b in x.groupby("cik").cap.max().gt(1e10).items()]
    sec = {}
    with ProcessPoolExecutor(4) as ex:
        for part in ex.map(read_sec, [todo[i::40] for i in range(40)]):
            sec.update(part)
    say("sec", sum(1 for s in sec.values() if s["cash"]), "with cash", sum(1 for s in sec.values() if s["filings"]), "with filings")
    ab = abouts(list(x.index))
    say("descriptions", len(ab))
    if len(x) < 3000:
        sys.exit(f"Only {len(x)} stocks, so keeping the last good set")
    shards, date = {}, c.index[-1].date().isoformat()
    blank = pd.Series(np.nan, index=rev.columns)
    rnd = lambda val, d=4: None if u.num(val) is None else round(float(val), d)
    for t, q in x.iterrows():
        rr, ss = (rev.loc[q.cik] if q.cik in rev.index else blank), (sh.loc[q.cik] if q.cik in sh.index else blank)
        g, sales, per = r.growth(rr)
        four = rr.iloc[:4].sum() if rr.iloc[:4].notna().all() else rr.iloc[1:5].sum() if rr.iloc[1:5].notna().all() else None
        s, a = sec.get(q.cik, {}), ab.get(t, {})
        line = p[t].dropna()
        rec = {"name": q["name"], "ind": q.ind, "sec": q.sec, "cap": q.cap, "price": rnd(q.p), "date": date, "earn": dt.datetime.fromtimestamp(q.earn, dt.timezone.utc).date().isoformat() if u.num(q.earn) else None,
               "rating": q.rating if isinstance(q.rating, str) else None, "g": rnd(g), "rev": rnd(sales, 0), "per": per, "issued": rnd(r.growth(ss)[0]), "ps": rnd(q.cap / four, 2) if four and four > 1e6 else None,
               "new": bool(q.new), "cash": s.get("cash"), "filings": s.get("filings", []), "selling": s.get("selling"), "about": a.get("a"), "analysts": a.get("n"), "country": a.get("c"),
               **{k: rnd(q[k]) for k in ("d1", "r3", "r6", "r12", "y1", "lo", "hi", "ext", "sd", "spike", "fresh3", "past12", "indmove", "ind3", "breadth")}, "dv": rnd(q.dv, 0),
               "spark": [float(f"{z:.4g}") for z in line.iloc[::-1].iloc[::3].iloc[::-1]]}
        shards.setdefault(t[:2].replace("-", "_"), {})[t] = rec
    OUT.mkdir(exist_ok=True)
    dump = lambda name, d: (OUT / name).write_text(json.dumps(d, separators=(",", ":"), allow_nan=False, default=float))
    for k, d in shards.items():
        dump(f"{k}.json", d)
    dump("about.json", ab)
    dump("index.json", {"at": u.iso(), "date": date, "stocks": [[t, q["name"]] for t, q in x.iterrows()]})
    say("wrote", len(x), "stocks in", len(shards), "files", sum(f.stat().st_size for f in OUT.iterdir()) // 1000, "KB")


if __name__ == "__main__":
    main()
