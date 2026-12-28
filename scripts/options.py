"""Delayed option prices for the options page. Writes optionsdata/, published to the options-data branch as one commit.

Two sizes of run. The usual one covers the watchlist, the radar lists and settings.optionTickers in data/watchlist.json.
With WIDE=1, once a day, it adds the most traded US stocks and funds. The page brings older prices up to date itself, using
the live stock price and each option's saved volatility, and works out the Greeks.
"""
import datetime as dt, json, os, sys, time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import yfinance as yf

import radar as r
import update as u

OUT = u.ROOT / "optionsdata"
WIDE = os.environ.get("WIDE") == "1"
FUNDS = "SPY QQQ IWM DIA TLT HYG GLD SLV USO XLF XLE XLK XLV XBI SMH KRE ARKK EEM FXI TQQQ SQQQ SOXL SOXS IBIT VXX".split()


def most_traded():
    """The biggest companies and the busiest stocks, about 450 in all."""
    out = []
    for sort, pages in (("intradaymarketcap", 1), ("dayvolume", 2)):
        for page in range(pages):
            q = r.Q("and", [r.Q("eq", ["region", "us"]), r.Q("is-in", ["exchange", "NMS", "NYQ", "NGM", "NCM", "ASE"]), r.Q("gt", ["intradaymarketcap", 5e8]), r.Q("gte", ["intradayprice", 3])])
            got = r.retry(lambda: yf.screen(q, offset=page * 250, size=250, sortField=sort, sortAsc=False)).get("quotes", [])
            out += [x["symbol"] for x in got if x.get("quoteType") == "EQUITY" and "-" not in x["symbol"]]
    return FUNDS + out


def pick_dates(all_dates, most):
    """The next four expirations, then one a month (the third Friday when there is one), up to two years out."""
    d = [e for e in all_dates if e >= u.TODAY.isoformat()]
    keep, months = d[:4], {e[:7] for e in d[:4]}
    for e in d[4:]:
        if e[:7] not in months or 15 <= int(e[8:]) <= 21:
            if e[:7] in months and any(k[:7] == e[:7] and 15 <= int(k[8:]) <= 21 for k in keep):
                continue
            keep.append(e)
            months.add(e[:7])
    return sorted(set(keep))[:most]


def side(df, price):
    rows = []
    for x in df.itertuples():
        bid, ask, last = u.num(x.bid) or 0, u.num(x.ask) or 0, u.num(x.lastPrice) or 0
        oi, vol = int(u.num(x.openInterest) or 0), int(u.num(x.volume) or 0)
        if 0.35 * price <= x.strike <= 2.6 * price and (ask > 0 or oi > 0):
            rows.append([round(float(x.strike), 3), bid, ask, last, vol, oi])
    return rows


def fetch(t, p, most):
    """Every option for one stock, written to its own file. Returns contracts seen and how many had an asking price."""
    k = yf.Ticker(t)
    dates = pick_dates(k.options, most)
    if not dates or len(p) < 30:
        return 0, 0
    exps, under, price = {}, {}, float(p.iloc[-1])
    for e in dates:
        ch = r.retry(lambda: k.option_chain(e), 2)
        under = ch.underlying or under
        price = u.num(under.get("regularMarketPrice")) or price
        exps[e] = {"c": side(ch.calls, price), "p": side(ch.puts, price)}
        time.sleep(0.1)
    rows = [x for e in exps.values() for s in e.values() for x in s]
    asked = sum(x[2] > 0 for x in rows)
    if not rows or asked < len(rows) / 2:
        return len(rows), asked  # outside market hours the quotes go blank, so leave the last good file alone
    lr = np.log(p / p.shift(1)).dropna()
    (OUT / f"{t}.json").write_text(json.dumps({"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "name": under.get("longName") or t, "price": round(price, 4),
                                               "yield": u.num(under.get("trailingAnnualDividendYield")) or 0, "vol21": round(float(lr.iloc[-21:].std() * 252 ** 0.5), 4),
                                               "vol252": round(float(lr.std() * 252 ** 0.5), 4), "exps": exps}, separators=(",", ":"), allow_nan=False))
    return len(rows), asked


def main():
    cfg = json.loads(u.WATCH.read_text())
    radar = json.loads(r.FILE.read_text()) if r.FILE.exists() else {}
    core = list(dict.fromkeys([c["ticker"] for c in cfg["companies"]] + cfg["settings"].get("optionTickers", []) + [n["t"] for n in radar.get("names", [])]))
    ts = list(dict.fromkeys(core + most_traded())) if WIDE else core
    close = yf.download([*ts, "^IRX"], period="1y", auto_adjust=True, progress=False, threads=4)["Close"]
    rate = u.num(close["^IRX"].dropna().iloc[-1])
    OUT.mkdir(exist_ok=True)

    limited = []

    def one(t):
        if len(limited) >= 8:  # Yahoo has had enough for now
            return 0, 0
        try:
            return fetch(t, close[t].dropna(), 14 if t in core else 9)
        except Exception as e:
            if "RateLimit" in type(e).__name__:
                limited.append(t)
            print(f"{t}: {type(e).__name__}: {str(e)[:120]}", file=sys.stderr)
            return 0, 0
    with ThreadPoolExecutor(3) as ex:
        got = list(ex.map(one, ts))
    total, asked = sum(a for a, _ in got), sum(b for _, b in got)
    good = sum(1 for a, b in got if a and b >= a / 2)
    print(f"{good} of {len(ts)} tickers updated, {total} contracts, {asked / total if total else 0:.0%} with an asking price, rate {rate}")
    if good < len(core) / 3:
        sys.exit("Quotes look empty, probably outside market hours, so keeping the last good set")
    old = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=6)).strftime("%Y-%m-%dT%H:%M:%SZ")
    keep = []
    for f in sorted(OUT.glob("*.json")):
        if f.name == "index.json":
            continue
        if json.loads(f.read_text())["at"] < old:
            f.unlink()
        else:
            keep.append(f.stem)
    first = [t for t in core if t in keep]
    (OUT / "index.json").write_text(json.dumps({"at": u.iso(), "rate": round((rate or 3.7) / 100, 5), "core": first, "tickers": first + [t for t in keep if t not in first]}))


if __name__ == "__main__":
    main()
