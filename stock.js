'use strict';
// Search any US-listed stock. The nightly job publishes the facts to the stock-data branch; price and headlines are fetched live.
const STOCK_BASE = /^(localhost|127\.)/.test(location.hostname) ? 'stockdata/' : (() => { const o = location.hostname.match(/^([\w-]+)\.github\.io$/)?.[1] || 'KyleSmilon', r = location.pathname.split('/')[1] || 'catalyst-tracker'; return `https://raw.githubusercontent.com/${o}/${r}/stock-data/`; })();
const Q = { index: null, loading: null, t: null, rec: null, state: '', news: null, sel: 0 };
const stockFromHash = () => { const m = decodeURIComponent(location.hash).match(/^#stock\/([A-Za-z][A-Za-z0-9.-]{0,9})$/); return m ? m[1].toUpperCase().replace('.', '-') : null; };
const getJson = async url => { const r = await fetch(url); if (!r.ok) throw r.status; return r.json(); };
const loadIndex = () => Q.loading ||= getJson(STOCK_BASE + 'index.json').then(d => Q.index = d).catch(e => { Q.loading = null; throw e; });

/* ---------- the search box ---------- */
function matches(text) {
  const s = text.trim().toUpperCase().replace('.', '-'); if (!s || !Q.index) return [];
  const score = ([t, n]) => { const N = n.toUpperCase(); return t === s ? 0 : t.startsWith(s) ? 1 : N.startsWith(s) ? 2 : N.includes(' ' + s) ? 3 : s.length > 2 && N.includes(s) ? 4 : 9; };
  return Q.index.stocks.map((x, i) => [score(x), i, x]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 8).map(x => x[2]); // the index is ordered by size, so bigger companies come first
}
function openSearch() {
  const g = $('#dlg'); g.className = 'find'; Q.sel = 0;
  g.innerHTML = `<form method="dialog" id="findform"><label for="find">Find a stock</label><input id="find" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Ticker or company name" role="combobox" aria-expanded="true" aria-controls="found"><ul id="found" role="listbox"></ul></form>`;
  g.showModal(); const box = $('#find'), out = $('#found'); box.focus();
  const draw = () => {
    const m = matches(box.value); Q.sel = Math.max(0, Math.min(Q.sel, m.length - 1));
    out.innerHTML = m.map(([t, n], i) => `<li role="option" aria-selected="${i === Q.sel}"><button type="button" data-stock="${esc(t)}"><b>${esc(t)}</b> ${esc(n)}</button></li>`).join('') || (box.value.trim() && Q.index ? '<li class="soft">No US-listed stock matches. Funds and over-the-counter stocks are not covered.</li>' : '');
  };
  box.addEventListener('input', () => { Q.sel = 0; draw(); });
  box.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); Q.sel += e.key === 'ArrowDown' ? 1 : -1; draw(); } });
  $('#findform').addEventListener('submit', e => { e.preventDefault(); const m = matches(box.value)[Q.sel]; if (m) goStock(m[0]); });
  loadIndex().then(draw).catch(() => { out.innerHTML = '<li class="warn">The stock list did not load. Check your connection and try again.</li>'; });
}
function goStock(t) { $('#dlg').close(); if (location.hash === '#stock/' + t) return; location.hash = 'stock/' + t; }

/* ---------- loading one stock ---------- */
async function loadStock(t) {
  Object.assign(Q, { t, rec: null, news: null, state: 'loading' }); render();
  try {
    const d = await getJson(`${STOCK_BASE}${t.slice(0, 2).replace('-', '_')}.json`); if (Q.t !== t) return;
    Q.rec = d[t] || null; Q.state = Q.rec ? 'ok' : 'missing';
  } catch (e) { if (Q.t !== t) return; Q.state = e === 404 ? 'missing' : 'failed'; }
  render(); if (Q.state !== 'ok') return;
  pollStock(); const key = liveKey(); if (!key) { Q.news = []; return render(); }
  const day = n => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
  try {
    const n = await getJson(`https://finnhub.io/api/v1/company-news?symbol=${encodeURIComponent(t.replace('-', '.'))}&from=${day(14)}&to=${day(0)}&token=${encodeURIComponent(key)}`); if (Q.t !== t) return;
    const word = Q.rec.name.split(/[\s,]+/)[0].toLowerCase(), seen = new Set(), about = x => new RegExp(`\\b${t}\\b`).test(x.headline) || x.headline.toLowerCase().includes(word);
    Q.news = n.filter(x => x.headline && !seen.has(x.headline) && seen.add(x.headline)).sort((a, b) => about(b) - about(a) || b.datetime - a.datetime).slice(0, 8).map(x => ({ title: x.headline, url: x.url, source: x.source, at: new Date(x.datetime * 1000).toISOString() }));
  } catch { if (Q.t !== t) return; Q.news = 'failed'; }
  render();
}
async function pollStock() {
  const key = liveKey(), t = Q.t; if (!key || !t || S.view !== 'stock' || document.hidden) return;
  try { const j = await getJson(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(t.replace('-', '.'))}&token=${encodeURIComponent(key)}`); if (Q.t === t && j.c > 0 && j.dp != null) { Q.live = { t, c: j.c, dp: j.dp }; render(); } } catch { }
}

/* ---------- what the facts say ---------- */
function stockCash(k) {
  if (!k) return null; if (k.burn12m <= 0) return { makes: true };
  if (k.runwayMonths == null) return null;
  return { end: new Date(+utc(k.asOf) + k.runwayMonths * 30.44 * DAY).toISOString().slice(0, 10), months: k.runwayMonths, partial: !k.investmentsFound };
}
function checks(d) {
  const has = v => v != null, c = [
    ['Sales up at least 20%', has(d.g) ? d.g >= .2 : null, has(d.g) ? `${d.g >= 0 ? 'Up' : 'Down'} ${p1(d.g, 0)}` : 'No comparable sales reported'],
    ['Above its 200-day average', has(d.ext) ? d.ext > 1 : null, has(d.ext) ? `${p1(d.ext - 1, 0)} ${d.ext > 1 ? 'above' : 'below'}` : 'Not known'],
    ['Stronger than 70% of small stocks over three months', has(d.fresh3) ? d.fresh3 >= .7 : null, has(d.fresh3) ? `Stronger than ${p1(d.fresh3, 0)}` : 'Not enough history'],
    ['Has not already had a big year', has(d.past12) ? d.past12 <= .6 : null, has(d.past12) ? `Prior year was stronger than ${p1(d.past12, 0)}` : 'Not enough history'],
    ['Within 30% of its 52-week high', d.price / d.hi >= .7, `${p1(1 - d.price / d.hi, 0)} below`],
    ['In an innovation sector', d.new, d.ind.replace('—', ': ')],
    ['Worth $100M to $5B', d.cap >= 1e8 && d.cap <= 5e9, usd(d.cap)]];
  return c;
}
function stockCautions(d) {
  const w = warnings({ ...d, sd: undefined }), k = stockCash(d.cash);
  if (k && !k.makes && !k.partial && k.months < 18) w.unshift(`Cash may run out around ${monthYear(k.end)} at the past year’s pace, so expect new shares`);
  if (d.g != null && d.g < -.05) w.push(`Sales fell ${p1(d.g, 0)} from a year before`);
  if (d.ps > 30) w.push(`Priced at ${d.ps.toFixed(0)} times yearly sales, so a lot of growth is already expected`);
  if (d.dv != null && d.dv < 1e6) w.push('Trades less than $1M a day, so it can be hard to sell quickly');
  return w;
}
function stockSummary(t, d, q) {
  const s = [], day = q.day, g = d.indmove, gap = day != null && g != null ? day - g : null, ind = esc(d.ind.replace('—', ': ').toLowerCase());
  if (d.r3 != null && d.ind3 != null) s.push(`${esc(shortName(d))} is ${d.r3 >= 0 ? 'up' : 'down'} ${p1(d.r3, 0)} over three months, while the middle stock in ${ind} is ${d.ind3 >= 0 ? 'up' : 'down'} ${p1(d.ind3, 0)}.`);
  if (d.g != null) s.push(`Quarterly sales ${d.g >= 0 ? 'grew' : 'fell'} ${p1(d.g, 0)} from a year ago.`);
  const k = stockCash(d.cash); if (k) s.push(k.makes ? 'It makes cash.' : k.partial ? '' : `At its current pace, its cash lasts ${k.months > 36 ? 'more than three years' : 'until about ' + monthYear(k.end)}.`);
  if (gap != null && d.sd && Math.abs(gap) >= .03 && Math.abs(gap) >= 1.5 * d.sd && !q.live) s.push(`Its last daily move was ${p1(gap)} ${gap > 0 ? 'better' : 'worse'} than its industry, so look for company news.`);
  return s.filter(Boolean).join(' ') || `${esc(shortName(d))} has little public data to summarize yet.`;
}

/* ---------- the page ---------- */
function yearChart(d) {
  const v = d.spark; if (!v || v.length < 5) return ''; const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1, y = x => 8 + (hi - x) / r * 124, avg = d.price / d.ext;
  return `<figure class="year"><div class="yplot"><svg viewBox="0 0 600 140" preserveAspectRatio="none" role="img" aria-label="Price over the past year, from ${price(v[0])} to ${price(v[v.length - 1])}">${avg >= lo && avg <= hi ? `<line x1="0" x2="600" y1="${y(avg)}" y2="${y(avg)}" stroke="#9db0b7" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/>` : ''}<polyline points="${v.map((x, i) => `${(i / (v.length - 1) * 600).toFixed(1)},${y(x).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--ink)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><span style="top:0">${price(hi)}</span><span style="bottom:0">${price(lo)}</span></div><figcaption class="soft sm">Past year${avg >= lo && avg <= hi ? `. Dashed line: 200-day average, ${price(avg)}` : ''}</figcaption></figure>`;
}
function stockView() {
  const t = Q.t, d = Q.rec;
  if (Q.state === 'loading') return `<p class="lead">Looking up ${esc(t)}…</p>`;
  if (Q.state === 'failed') return `<p class="lead">The data for ${esc(t)} did not load.</p><p><button class="act" data-retry>Try again</button></p>`;
  if (!d) return `<p class="lead">${esc(t)} is not covered.</p><p>Search covers companies on the main US exchanges worth at least $20M. Funds, over-the-counter stocks and very new listings are left out. <button class="act" data-find>Search again</button></p>`;
  const live = Q.live?.t === t ? Q.live : null, q = live ? { price: live.c, day: live.dp / 100, live: true } : { price: d.price, day: d.d1 }, w = stockCautions(d), ck = checks(d), met = ck.filter(x => x[1]).length, k = d.cash, sc = stockCash(k);
  const on = co(t) ? `On your watchlist. <button class="act" data-go-map="${esc(t)}">See its dates and the case</button>` : R && nameOf(t) ? `On the radar as ${nameOf(t).lane === 'early' ? 'just starting' : 'a steady climber'}. <button class="act" data-go-radar="${esc(t)}">See it there</button>` : '';
  const fact = (a, b) => b == null || b === '' ? '' : `<div><dt>${a}</dt><dd>${b}</dd></div>`, ratio = k && d.cap ? k.liquid / d.cap : null;
  const optLink = `<a href="#options/${esc(t)}">Check an option on ${esc(t)}</a>`;
  return `<div class="stock-top"><div><h2>${esc(d.name)}</h2><p class="soft">${esc(t)}, ${esc(d.ind.replace('—', ': '))}${d.country && d.country !== 'United States' ? `, based in ${esc(d.country)}` : ''}</p></div><p class="big">${price(q.price)} <span>${pct(q.day)} ${live ? 'today' : 'on ' + shortDate(d.date)}</span></p></div>
    <p class="lead slim">${stockSummary(t, d, q)}</p><p class="onlist">${on} ${optLink}</p>
    <main class="stock"><div class="sheet"><div class="open-body"><div><h3>Price</h3>${yearChart(d)}<dl class="facts">${fact('Past three months', d.r3 != null ? pct(d.r3, 0) : '')}${fact('Past year', d.y1 != null ? pct(d.y1, 0) : '')}${fact('52-week range', `${price(d.lo)} to ${price(d.hi)}`)}${fact('Usual daily move', d.sd ? p1(d.sd) : '')}${fact('Next earnings', d.earn && daysTo(d.earn) >= 0 ? `About ${shortDate(d.earn)}` : '')}</dl></div>
      <div><h3>Business and money</h3>${d.about ? `<p>${esc(d.about)}</p>` : ''}<dl class="facts" style="margin-top:12px">${fact('Company value', usd(d.cap))}${fact('Latest quarter’s sales', d.rev ? `${usd(d.rev)} <span class="soft">to ${shortDate(d.per)}</span>` : '')}${fact('Sales growth', d.g != null ? pct(d.g, 0) : '')}${fact('Price to sales', d.ps ? d.ps.toFixed(1) + 'x' : '')}${fact('Cash and investments', k ? usd(k.liquid) + (ratio ? ` (${p1(ratio, 0)} of value)` : '') : '')}${fact('Cash used in a year', k ? (k.burn12m > 0 ? usd(k.burn12m) : 'None') : '')}${fact('Cash lasts', !sc ? '' : sc.makes ? 'Makes cash' : sc.partial ? 'Not clear from filing' : sc.months > 36 ? '3+ years' : 'To about ' + monthYear(sc.end))}${fact('Share count, past year', d.issued != null ? pct(d.issued, 0).replace(/class="(up|down)"/, '') : '')}${fact('Analysts', d.analysts != null ? d.analysts || 'None' : '')}</dl>${k ? `<p class="sm soft">Cash is from the ${shortDate(k.asOf)} balance sheet, at the past year’s spending. It can miss investments a company labels unusually.</p>` : d.sec === 'Financial Services' ? '<p class="sm soft">Cash is not shown for banks and insurers, because most of it belongs to customers.</p>' : ''}</div>
      <div><h3>Cautions</h3>${w.length ? `<ul class="ev-list">${w.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p>None of the automatic checks raised one. That is not a clean bill of health.</p>'}
        <h3 style="margin-top:26px">Would the radar pick it?</h3><p>It meets ${met} of the 7 tests for “just starting”.</p><ul class="checks">${ck.map(([a, ok, b]) => `<li><b class="${ok ? 'up' : ok === false ? 'down' : 'soft'}">${ok ? 'Yes' : ok === false ? 'No' : '–'}</b><span>${esc(a)}<span class="soft">${esc(b)}</span></span></li>`).join('')}</ul></div></div></div>
      <div class="below"><section class="terms-ok"><h2>Headlines</h2>${Q.news === null ? '<p class="soft">Loading…</p>' : Q.news === 'failed' ? '<p class="soft">Headlines did not load. The shared Finnhub limit may be used up for this minute.</p>' : Q.news.length ? `<ul class="ev-list">${Q.news.map(x => `<li>${link(x.url, x.title)}<span class="soft">${esc(x.source)}, ${ago(x.at)}</span></li>`).join('')}</ul>` : `<p class="soft">${liveKey() ? 'None in the past two weeks.' : 'Turn on live prices to load headlines.'}</p>`}</section>
      <section class="terms-ok"><h2>SEC filings</h2>${d.filings.length ? `<ul class="ev-list">${d.filings.map(f => `<li>${link(f.url, f.what)}<span class="soft">${esc(f.form)}, ${shortDate(f.date)}</span></li>`).join('')}</ul>` : '<p class="soft">No notable filings in the past four months. Foreign companies often file on different forms.</p>'}<p class="sm" style="margin-top:10px">${link(`https://www.sec.gov/edgar/search/#/q=${encodeURIComponent('"' + d.name + '"')}`, 'Search all filings at the SEC')}</p></section></div>
      <p class="soft sm">Facts from ${shortDate(d.date)}, refreshed overnight. Price and headlines are live when available.</p></main>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest?.('button'); if (!b) return;
  if (b.id === 'search' || 'find' in b.dataset) openSearch();
  else if (b.dataset.stock) goStock(b.dataset.stock);
  else if ('retry' in b.dataset) loadStock(Q.t);
  else if (b.dataset.goMap) { S.open = b.dataset.goMap; location.hash = 'map'; setTimeout(() => go(S.open), 60); }
  else if (b.dataset.goRadar) { S.rOpen = b.dataset.goRadar; location.hash = 'radar'; setTimeout(() => document.getElementById('n-' + S.rOpen)?.scrollIntoView({ block: 'center' }), 60); }
});
document.addEventListener('keydown', e => { if (e.key === '/' && !e.target.closest('input, textarea') && !$('#dlg').open) { e.preventDefault(); openSearch(); } });
setInterval(pollStock, 60e3);
