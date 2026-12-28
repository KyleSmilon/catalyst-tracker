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


def parse_sales(facts, whole_only):
    """Latest quarter's sales, growth on the same quarter a year before, and the past four quarters.

    Annual reports give only the full year, so the last quarter is the year less the first nine months. That works for any
    fiscal year. Banks, insurers and property companies tag parts of their sales separately, so for them use totals only."""
    g, d, best = facts["facts"].get("us-gaap", {}), dt.date.fromisoformat, None
    for tag in ["Revenues", "RevenuesNetOfInterestExpense"] if whole_only else r.REV:
        f = {}
        for x in sorted(g.get(tag, {}).get("units", {}).get("USD", []), key=lambda x: x["filed"]):
            if "start" in x:
                f[(d(x["start"]), d(x["end"]))] = x["val"]
        q = {e: v for (s, e), v in f.items() if 80 <= (e - s).days <= 100}
        for (s, e), v in f.items():
            if 350 <= (e - s).days <= 380 and e not in q:
                nine = [w for (a, b), w in f.items() if a == s and 255 <= (b - a).days <= 290]
                three = [w for b, w in q.items() if s < b < e - dt.timedelta(days=60)]
                if nine or len(three) == 3:
                    q[e] = v - (nine[0] if nine else sum(three))
        if q and (best is None or (max(q), q[max(q)]) > (max(best), best[max(best)])):
            best = q
    if not best or (u.TODAY - max(best)).days > 240:
        return None
    near = lambda day: next((v for e, v in best.items() if abs((e - day).days) <= 12), None)
    end = max(best)
    now, was, year = best[end], near(end - dt.timedelta(days=364)), [near(end - dt.timedelta(days=91 * k)) for k in range(4)]
    return {"rev": now, "end": end.isoformat(), "g": now / was - 1 if was and was > 1e6 and now > 0 else None, "year": sum(year) if all(v is not None for v in year) else None}


def read_sec(job):
    """Cash and recent filings for a batch of companies, out of the bulk files."""
    ciks, out = job, {}
    with zipfile.ZipFile(TMP / "facts.zip") as f, zipfile.ZipFile(TMP / "subs.zip") as s:
        for cik, big, fin, prop in ciks:
            name, rec = f"CIK{cik:010d}.json", {}
            try:
                facts = json.loads(f.read(name))
                rec["sales"] = parse_sales(facts, fin or prop)
                rec["cash"] = None if fin else u.parse_cash(facts)  # deposits and claims make this meaningless for banks and insurers
            except Exception:
                rec.setdefault("cash", None)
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
    sh = r.facts(r.SHARES, True)
    say("prices")
    for k in BULK:
        download(k)
    say("bulk files")
    todo = [(int(q.cik), q.cap > 1e10, q.sec == "Financial Services", q.sec == "Real Estate") for _, q in x.drop_duplicates("cik").iterrows()]
    sec = {}
    with ProcessPoolExecutor(4) as ex:
        for part in ex.map(read_sec, [todo[i::40] for i in range(40)]):
            sec.update(part)
    say("sec", sum(1 for s in sec.values() if s["cash"]), "with cash", sum(1 for s in sec.values() if s.get("sales")), "with sales", sum(1 for s in sec.values() if s["filings"]), "with filings")
    ab = abouts(list(x.index))
    say("descriptions", len(ab))
    if len(x) < 3000:
        sys.exit(f"Only {len(x)} stocks, so keeping the last good set")
    shards, date = {}, c.index[-1].date().isoformat()
    blank = pd.Series(np.nan, index=sh.columns)
    rnd = lambda val, d=4: None if u.num(val) is None else round(float(val), d)
    for t, q in x.iterrows():
        ss = sh.loc[q.cik] if q.cik in sh.index else blank
        s, a = sec.get(q.cik, {}), ab.get(t, {})
        m = s.get("sales") or {}
        four = m.get("year")
        line = p[t].dropna()
        rec = {"name": q["name"], "ind": q.ind, "sec": q.sec, "cap": q.cap, "price": rnd(q.p), "date": date, "earn": dt.datetime.fromtimestamp(q.earn, dt.timezone.utc).date().isoformat() if u.num(q.earn) else None,
               "rating": q.rating if isinstance(q.rating, str) else None, "g": rnd(m.get("g")), "rev": rnd(m.get("rev"), 0), "per": m.get("end"), "issued": rnd(r.growth(ss)[0]), "ps": rnd(q.cap / four, 2) if four and four > 1e6 else None,
               "new": bool(q.new), "cash": s.get("cash"), "filings": s.get("filings", []), "selling": s.get("selling"), "about": a.get("a"), "analysts": a.get("n"), "country": a.get("c"),
               **{k: rnd(q[k]) for k in ("d1", "r3", "r6", "r12", "y1", "lo", "hi", "ext", "sd", "spike", "fresh3", "past12", "indmove", "ind3", "breadth")}, "dv": rnd(q.dv, 0),
               "spark": [float(f"{z:.6g}") for z in line.iloc[::-1].iloc[::3].iloc[::-1]]}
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
