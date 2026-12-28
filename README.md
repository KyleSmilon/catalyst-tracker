# Catalyst Map

A self-updating tracker for gene-editing and quantum stocks. Plain HTML, CSS and JS, with a scheduled GitHub job that refreshes the data. For research, not investment advice.

## Read the page

Each company is a row on one timeline. Marks are events: filled is confirmed, hollow is a target, a long shape is a window, and bigger matters more. The black line shows how long the cash lasts, and the striped area is after it runs out. Click a row for the decision, the case and the evidence.

- **Usual swing** is 0.8 x the past month's daily volatility x the square root of the trading days ahead. The page compares it with the options price to show whether traders are paying extra for an event.
- **On its own** means a stock is at least 3 points, and 1.5 normal daily moves, away from its group's median. Companies marked `yardstick` in the watchlist are left out.
- **`cashUntil`** in the watchlist is the earliest date in the company's own cash guidance. Update it with `statedRunway` after each earnings report.

## The radar

Runs once each weekday after the close. It screens about 2,000 US-listed companies worth $100M to $5B that trade at least $1M a day at $1 or more, using Yahoo Finance prices and SEC filings, and keeps two lists. Both need sales up at least 20% on a year before, over $5M in the quarter, and a price above the 200-day average. Banks, insurers, real estate, shipping, oil and gas, retail and similar industries are left out.

- **Just starting:** top 30% over three months, bottom 60% over the prior year, and within 30% of the 52-week high.
- **Steady climbers:** the best 25 on an equal mix of sales growth, closeness to the high, share of up days, no large single-day jump, and share of the industry above its 200-day average. A company stays until it drops out of the top 60.

**How it was tested.** Monthly from January 2023, using prices and filings as they would have been known then (filings assumed public 60 days after the quarter ends, 105 for year-end), measured six months ahead against IWM. About ten versions were tried, and this pair was chosen because it fits the aim and held up in both halves of the period. That choice flatters the results. So does the data, which only has companies still listed today. Treat the test as a rough guide and the live record on the page as the real one.

Claude groups the companies into trends and describes what they sell. The filing counts come from SEC full-text search.

## Stock search

Press `/` or click "Search stocks". It covers companies on the main US exchanges worth at least $20M. A job runs before the market opens, Tuesday to Saturday, using Yahoo Finance and the SEC's nightly bulk files. It publishes one small file per group of tickers to the `stock-data` branch, replacing the last set so the repo does not grow. Price and headlines come live from Finnhub. Descriptions fill in over several nights.

## Options

The Options page breaks down one contract or a vertical spread: breakeven, odds, the Greeks in dollars, a profit chart, what-ifs and nearby strikes. The math runs in the browser with the Black-Scholes model, using the price you enter to work out implied volatility.

A job stores option prices from Yahoo Finance on the `options-data` branch: twice an hour in market hours for the watchlist, the radar lists and `optionTickers` in `data/watchlist.json`, and once a day for the most traded stocks. The page then brings each price up to date itself: it works out the volatility behind the saved price and reapplies it with the live stock price. In a test on 26,000 contracts about 15 minutes apart, 94% of the estimates fell inside the real bid and ask. They will be further off over longer gaps or after news. Saved trades stay in the browser. Any other contract works by typing it in or pasting it from Schwab (`NTLA 04/16/2027 10.00 C`), thinkorswim (`BUY +1 NTLA 100 16 APR 27 10 CALL @2.10 LMT`) or as an OCC symbol.

## Put it online

1. Create an empty **public** repo on GitHub named `catalyst-tracker`.
2. From this folder:

   ```bash
   git init -b main
   git add .
   git commit -m "Catalyst HQ"
   git remote add origin https://github.com/kylesmilon/catalyst-tracker.git
   git push -u origin main
   ```
3. In the repo: **Settings > Pages**, deploy from branch `main`, folder `/ (root)`.
4. **Actions > Refresh tracker > Run workflow** to load the first data.

The page will be at https://kylesmilon.github.io/catalyst-tracker/.

## Turn on SEC filings and cash data

The SEC asks automated tools for a real contact email and refuses GitHub's no-reply address. Add a repo secret named `SEC_CONTACT` with your email (Settings > Secrets and variables > Actions). It is hidden from the public logs and sent only to the SEC. Until then, filing and cash alerts are off.

## Optional extras

- **Claude:** add a repo secret named `ANTHROPIC_API_KEY` (Settings > Secrets and variables > Actions). The job then does two things:
  - writes a short read on what changed, at most once every 4 hours and only when there is a new medium or high alert;
  - reads each new company filing and multi-outlet news alert, and suggests edits to event dates, outcomes and cash guidance. Each set of edits arrives as a pull request. Merge it to accept, or close it to reject. Nothing changes until you merge.
- **Let the job open pull requests:** Settings > Actions > General > Workflow permissions, tick "Allow GitHub Actions to create and approve pull requests". Without it, suggestions arrive as an issue with a link that opens the pull request.
- **Live prices:** on by default through a shared free Finnhub key (`SHARED_KEY` in `app.js`), which is public. Each open tab uses 10 of its 60 calls a minute. If it gets used up, make a new key at Finnhub and replace it there.

## What raises an alert

| Kind | Rule |
| --- | --- |
| Price | A move of at least 2x the normal daily move and 3%. High at 3x and 7%. |
| Volume | At least 2.5x the 20-day average |
| Filing | SEC filings that matter: share sales, deals, results, delisting notices |
| Trial | A ClinicalTrials.gov status or main results date changes |
| News | Two or more outlets report the same kind of event within 3 days |
| Cash | Under 18 months at the past year's spending. High under 12. |
| Calendar | A dated event is 30, 14, 7 or 1 day away, or has passed with no result |

New high alerts also open a GitHub issue, which GitHub can email to you. To stop that, set `githubIssueAlerts` to `false` in `data/watchlist.json`.

## Edit it

Everything you maintain is in `data/watchlist.json`: companies, theses and dates. When an event happens, change its `result` from `null` to a short note, such as `"Approved"`, and it leaves the calendar. If a company raises money after its last balance sheet, add a `raised` entry like IonQ's so the cash estimate counts it. To add a company, copy an existing entry; `cik` is its SEC number, from [EDGAR company search](https://www.sec.gov/edgar/searchedgar/companysearch). Do not edit `data/latest.json`, because the job rewrites it.

Catalyst dates were last checked on December 28, 2026.

## Limits

- GitHub can start scheduled jobs late, sometimes by hours.
- Yahoo Finance and Google News have no official free API, so either can stop working. The page keeps the last good data and names the failed source at the bottom.
- The repo and page are public. Do not put your positions or any paid or private keys in the files.

## Run it locally

```bash
pip install yfinance
python3 scripts/update.py
python3 -m http.server 5173   # then open http://localhost:5173
```
