"""Delayed option prices for the options page. Writes optionsdata/, published to the options-data branch as one commit.

Covers the watchlist, the radar lists and settings.optionTickers in data/watchlist.json. The page works out the Greeks itself.
"""
import json, sys, time

import numpy as np
import yfinance as yf

import radar as r
import update as u

OUT = u.ROOT / "optionsdata"


def pick_dates(all_dates):
    """The next four expirations, then one a month (the third Friday when there is one), up to two years out."""
    d = [e for e in all_dates if e >= u.TODAY.isoformat()]
    keep, months = d[:4], {e[:7] for e in d[:4]}
    for e in d[4:]:
        if e[:7] not in months or 15 <= int(e[8:]) <= 21:
            if e[:7] in months and any(k[:7] == e[:7] and 15 <= int(k[8:]) <= 21 for k in keep):
                continue
            keep.append(e)
            months.add(e[:7])
    return sorted(set(keep))[:14]


def side(df, price):
    rows = []
    for x in df.itertuples():
        bid, ask, last = u.num(x.bid) or 0, u.num(x.ask) or 0, u.num(x.lastPrice) or 0
        oi, vol = int(u.num(x.openInterest) or 0), int(u.num(x.volume) or 0)
        if 0.35 * price <= x.strike <= 2.6 * price and (ask > 0 or oi > 0):
            rows.append([round(float(x.strike), 3), bid, ask, last, vol, oi])
    return rows


def main():
    cfg = json.loads(u.WATCH.read_text())
    radar = json.loads(r.FILE.read_text()) if r.FILE.exists() else {}
    ts = list(dict.fromkeys([c["ticker"] for c in cfg["companies"]] + cfg["settings"].get("optionTickers", []) + [n["t"] for n in radar.get("names", [])]))
    close = yf.download([*ts, "^IRX"], period="1y", auto_adjust=True, progress=False, threads=4)["Close"]
    rate = u.num(close["^IRX"].dropna().iloc[-1])
    OUT.mkdir(exist_ok=True)
    done, quoted, total = [], 0, 0
    for t in ts:
        try:
            k = yf.Ticker(t)
            dates = pick_dates(k.options)
            if not dates:
                continue
            p, exps, under = close[t].dropna(), {}, {}
            price = float(p.iloc[-1])
            for e in dates:
                ch = r.retry(lambda: k.option_chain(e), 2)
                under = ch.underlying or under
                price = u.num(under.get("regularMarketPrice")) or price
                exps[e] = {"c": side(ch.calls, price), "p": side(ch.puts, price)}
                time.sleep(0.12)
            rows = [x for e in exps.values() for s in e.values() for x in s]
            quoted, total = quoted + sum(x[2] > 0 for x in rows), total + len(rows)
            lr = np.log(p / p.shift(1)).dropna()
            (OUT / f"{t}.json").write_text(json.dumps({"at": u.iso(), "name": under.get("longName") or t, "price": round(price, 4), "yield": u.num(under.get("trailingAnnualDividendYield")) or 0,
                                                       "vol21": round(float(lr.iloc[-21:].std() * 252 ** 0.5), 4), "vol252": round(float(lr.std() * 252 ** 0.5), 4), "exps": exps}, separators=(",", ":"), allow_nan=False))
            done.append(t)
        except Exception as e:
            print(f"{t}: {type(e).__name__}: {e}", file=sys.stderr)
    share = quoted / total if total else 0
    print(f"{len(done)} of {len(ts)} tickers, {total} contracts, {share:.0%} with a live asking price, rate {rate}")
    if len(done) < len(ts) / 3 or share < 0.5:
        sys.exit("Quotes look empty, probably outside market hours, so keeping the last good set")
    (OUT / "index.json").write_text(json.dumps({"at": u.iso(), "rate": round((rate or 3.7) / 100, 5), "tickers": done}))


if __name__ == "__main__":
    main()
