'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const link = (url, text) => /^https:\/\//.test(url || '') ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { } } };
const S = { tab: 'today', sector: 'all', showLow: false, live: {}, liveNote: '', lastVisit: store.get('chq.visit') || '' };
let W, D;
// Free, read-only Finnhub key. Public on purpose: if someone uses it up, replace it here with a new one.
const SHARED_KEY = 'dcp8mnhr01qmk0luk4ggdcp8mnhr01qmk0luk4h0';
const liveKey = () => { const k = store.get('chq.key'); return k === 'off' ? '' : k || SHARED_KEY; };

const DAY = 864e5;
const today = () => new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) + 'T00:00:00Z');
const daysTo = d => Math.round((new Date(d + 'T00:00:00Z') - today()) / DAY);
const shortDate = d => new Date(d.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric', timeZone: 'UTC' });
const ago = t => { const m = Math.max(0, Math.round((Date.now() - new Date(t)) / 6e4)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`; };
const pct = (x, d = 1) => x == null ? '–' : `<span class="${x > 0 ? 'up' : x < 0 ? 'down' : ''}">${x > 0 ? '+' : ''}${(x * 100).toFixed(d)}%</span>`;
const usd = x => x == null ? '–' : Math.abs(x) >= 1e9 ? `$${(x / 1e9).toFixed(x >= 1e11 ? 0 : 1)}B` : `$${Math.round(x / 1e6)}M`;
const co = t => W.companies.find(c => c.ticker === t);
const inSector = t => S.sector === 'all' || co(t)?.sector === S.sector;
const data = t => D.companies?.[t] || {};
const quote = t => { const m = data(t).market, l = S.live[t]; return l ? { price: l.c, day: l.dp / 100, live: true } : m ? { price: m.price, day: m.dayPct } : null; };

function when(c) {
  const a = daysTo(c.start), b = daysTo(c.end);
  if (b < 0) return ['Passed', c.label];
  if (c.start !== c.end && a <= 0) return ['Open', c.label];
  if (b === 0) return ['Today', c.label];
  const n = Math.max(a, 0);
  if (c.start !== c.end) return n > 365 ? [(n / 365).toFixed(1), 'years to window'] : [n, `day${n === 1 ? '' : 's'} to window`];
  return n > 365 ? [(n / 365).toFixed(1), 'years'] : [n, n === 1 ? 'day' : 'days'];
}
const events = () => {
  const list = W.catalysts.filter(c => !c.result);
  // Yahoo's earnings date fills in any company with no earnings entry in the watchlist.
  for (const c of W.companies) {
    const d = data(c.ticker).market?.nextEarnings;
    if (d && daysTo(d) >= 0 && !list.some(x => x.ticker === c.ticker && /earnings/i.test(x.title)))
      list.push({ id: 'er' + c.ticker, ticker: c.ticker, title: 'Earnings', start: d, end: d, label: shortDate(d), certainty: 'Yahoo estimate', impact: 'medium' });
  }
  const at = c => { const s = daysTo(c.start); return s > 0 ? s : Math.min(daysTo(c.end), 45); }; // open windows sit about 45 days out
  return list.filter(c => inSector(c.ticker)).sort((a, b) => at(a) - at(b));
};
const LV = { high: 'High', medium: 'Medium', low: 'Low' };
const implied = c => { const i = data(c.ticker).market?.implied; return i && i.catalyst === c.id ? i : null; };

function alertRow(a, inDialog) {
  const fresh = S.lastVisit && a.firstSeen > S.lastVisit;
  return `<li class="alert">${inDialog ? '<span class="tick">' + esc(a.kind) + '</span>' : `<button class="tick" data-open="${esc(a.ticker)}">${esc(a.ticker)}</button>`}
    <strong>${esc(a.title)}</strong><span class="lvl ${esc(a.severity)}">${LV[a.severity] || ''}</span>
    <div class="body muted sm">${esc(a.why)}</div>
    <div class="body muted sm">${fresh ? '<span class="new">New.</span> ' : ''}${esc(a.kind)}, ${shortDate(a.date)}${a.url ? ' · ' + link(a.url, 'Open source') : ''}</div></li>`;
}

function brief() {
  if (!D.brief) return '';
  const b = D.brief, items = b.items.filter(i => inSector(i.ticker));
  return `<section class="brief"><h2>${esc(b.headline)}</h2><p>${esc(b.summary)}</p>
    <ul>${items.map(i => `<li><button class="tick" data-open="${esc(i.ticker)}">${esc(i.ticker)}</button>
      <span class="sm ${i.thesis === 'supports' ? 'up' : i.thesis === 'weakens' ? 'down' : 'muted'}">${{ supports: 'Supports the thesis', weakens: 'Weakens the thesis', unclear: 'Effect unclear' }[i.thesis] || ''}</span>
      <p>${esc(i.read)}</p><p class="sm muted meta">Check next: ${esc(i.watch)}</p></li>`).join('')}</ul>
    <p class="sm muted">Written by Claude ${ago(b.at)} from the alerts on this page. It can be wrong, so open the source before acting.${D.briefError ? ' The latest attempt to refresh it failed.' : ''}</p></section>`;
}

function viewToday() {
  const all = (D.alerts || []).filter(a => inSector(a.ticker) && Date.now() - new Date(a.firstSeen) < 21 * DAY);
  const shown = all.filter(a => S.showLow || a.severity !== 'low'), low = all.length - all.filter(a => a.severity !== 'low').length;
  const none = D.updatedAt ? 'No alerts in the last three weeks.' : 'No data yet. Alerts appear after the first refresh runs on GitHub.';
  return `<div class="cols"><div>${brief()}
    <div class="head"><h2>What changed</h2>${low ? `<button class="btn sm" id="low">${S.showLow ? 'Hide' : 'Show'} ${low} low</button>` : ''}</div>
    <ul class="list">${shown.map(a => alertRow(a)).join('') || `<li class="empty">${none}</li>`}</ul></div>
    <aside><div class="head"><h2>Next dates</h2></div>
    <ul class="list">${events().slice(0, 7).map(c => { const [n, u] = when(c), i = implied(c); return `<li class="next"><div class="days">${esc(n)}<small>${esc(u)}</small></div>
      <div><button class="tick" data-open="${esc(c.ticker)}">${esc(c.ticker)}</button><div>${esc(c.title)}</div>
      <div class="muted sm">${u !== c.label ? esc(c.label) + ', ' : ''}${esc(c.certainty)}${i ? `. Options price in about ±${(i.movePct * 100).toFixed(0)}% by ${shortDate(i.expiry)}` : ''}</div></div></li>`; }).join('')}</ul></aside></div>`;
}

const viewCalendar = () => events().map(c => { const [n, u] = when(c), i = implied(c); return `<article class="event">
    <div class="days">${esc(n)}<small>${esc(u)}</small></div>
    <div><button class="tick" data-open="${esc(c.ticker)}">${esc(c.ticker)}</button><h3>${esc(c.title)}</h3>
      <p class="muted sm">${esc(c.label)}, ${esc(c.certainty)}. <span class="lvl ${esc(c.impact)}">${LV[c.impact]} impact</span></p>
      ${i ? `<p class="sm">Options price in about ±${(i.movePct * 100).toFixed(0)}% by ${shortDate(i.expiry)}</p>` : ''}</div>
    <p class="sm">${c.good ? `<b class="up">Good result</b>${esc(c.good)}` : ''}</p><p class="sm">${c.bad ? `<b class="down">Bad result</b>${esc(c.bad)}` : ''}</p></article>`; }).join('');

function spark(v, w = 96, h = 28) {
  if (!v || v.length < 2) return '';
  const lo = Math.min(...v), r = Math.max(...v) - lo || 1;
  const p = v.map((y, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(h - 2 - (y - lo) / r * (h - 4)).toFixed(1)}`).join(' ');
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Price over the past year"><polyline points="${p}" fill="none" stroke="${v[v.length - 1] >= v[0] ? 'var(--accent)' : 'var(--red)'}" stroke-width="1.6"/></svg>`;
}
function runway(t) {
  const k = data(t).cash, c = co(t);
  if (k && k.burn12m <= 0) return 'Makes cash';
  if (k?.runwayMonths != null && k.investmentsFound) return `${k.runwayMonths > 60 ? '60+' : '~' + k.runwayMonths} months`;
  return c.statedRunway ? esc(c.statedRunway) : '–';
}

function viewCompanies() {
  const rows = W.companies.filter(c => inSector(c.ticker)).sort((a, b) => (D.attention?.[b.ticker] || 0) - (D.attention?.[a.ticker] || 0));
  const next = t => events().find(c => c.ticker === t);
  return `<p class="muted sm">Sorted by how much needs a look right now: recent alerts and close dates. This is not a rating of the stock.</p>
    <div class="scroll"><table><thead><tr><th>Company</th><th>Price</th><th>Day</th><th>Month</th><th class="opt">Past year</th><th class="opt">Value</th><th class="opt">Price / sales</th><th>Cash lasts</th><th class="left opt">Next date</th></tr></thead><tbody>
    ${rows.map(c => { const q = quote(c.ticker), m = data(c.ticker).market || {}, n = next(c.ticker); return `<tr><td><button class="tick" data-open="${c.ticker}">${c.ticker}</button><div class="muted sm">${esc(c.name)}</div></td>
      <td class="num">${q ? '$' + q.price.toFixed(2) : '–'}</td><td class="num">${q ? pct(q.day) : '–'}</td><td class="num">${pct(m.monthPct, 0)}</td><td class="opt">${spark(m.spark)}</td>
      <td class="num opt">${usd(m.marketCap)}</td><td class="num opt">${m.priceToSales ? m.priceToSales.toFixed(m.priceToSales < 10 ? 1 : 0) + 'x' : '–'}</td><td class="num">${runway(c.ticker)}</td>
      <td class="left opt sm">${n ? esc(n.title) + `<div class="muted">${esc(n.label)}</div>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`;
}

function openCompany(t) {
  const c = co(t); if (!c) return;
  const d = data(t), m = d.market || {}, q = quote(t), k = d.cash, al = (D.alerts || []).filter(a => a.ticker === t).slice(0, 6);
  const fact = (a, b) => `<div><dt>${a}</dt><dd>${b}</dd></div>`;
  const sect = (title, items) => items?.length ? `<h3>${title}</h3><ul class="list rows">${items.join('')}</ul>` : '';
  show(`<div class="head"><h2>${esc(c.name)} (${t})</h2><button class="btn" data-close>Close</button></div>
    <p>${esc(c.thesis)}</p><p class="muted" style="margin-top:8px">What would break it: ${esc(c.breaks)}</p>
    <dl class="facts">${fact('Price', q ? `$${q.price.toFixed(2)} ${pct(q.day)}` : '–')}${fact('52-week range', m.low52 ? `$${m.low52} to $${m.high52}` : '–')}${fact('Company value', usd(m.marketCap))}
      ${fact('Cash and investments', k ? usd(k.liquid) : '–')}${fact('Cash used, past 12 months', k ? (k.burn12m > 0 ? usd(k.burn12m) : 'None') : '–')}${fact('Cash lasts, estimate', k && !k.investmentsFound && k.burn12m > 0 ? 'Not clear from filing' : k ? runway(t) : '–')}${c.statedRunway ? fact('Cash lasts, company says', esc(c.statedRunway)) : ''}</dl>
    ${spark(m.spark, 620, 90).replace('width="620"', 'width="100%" preserveAspectRatio="none"')}
    ${k ? `<p class="muted sm">Cash figures come from the ${shortDate(k.asOf)} balance sheet. The estimate divides cash by the past year's spending, so it misses later changes in spending or funding.${k.note ? ' ' + esc(k.note) : ''}</p>` : ''}
    ${al.length ? `<h3>Alerts</h3><ul class="list">${al.map(a => alertRow(a, true)).join('')}</ul>` : ''}
    ${sect('SEC filings', (d.filings || []).slice(0, 8).map(f => `<li>${link(f.url, f.what)} <span class="muted sm">${esc(f.form)}, ${shortDate(f.date)}</span></li>`))}
    ${sect('Clinical trials', (d.trials || []).map(x => `<li>${link('https://clinicaltrials.gov/study/' + x.id, x.title)}<div class="muted sm">${esc(x.status.replace(/_/g, ' ').toLowerCase())}${x.primaryDone ? `, main results date ${esc(x.primaryDone)}` : ''}${x.enrollment ? `, ${x.enrollment} people` : ''}</div></li>`))}
    ${sect('Headlines this week', (d.news || []).slice(0, 8).map(n => `<li>${link(n.url, n.title)} <span class="muted sm">${esc(n.source)}, ${ago(n.at)}</span></li>`))}`);
}
function show(html, small) { const g = $('#dlg'); g.className = small ? 'small' : ''; g.innerHTML = html; if (!g.open) g.showModal(); g.scrollTop = 0; }

function openLive() {
  show(`<h2>Live prices</h2><p style="margin-top:10px">Prices normally update about twice an hour. Live prices update every minute through a shared key.</p>
    <p class="muted sm" style="margin-top:8px">If they stop working, add your own free ${link('https://finnhub.io/register', 'Finnhub')} key. It is saved only in this browser.</p>
    <label><span class="muted sm" hidden>Key</span><input type="password" id="key" aria-label="Finnhub key" autocomplete="off" placeholder="Your own key (optional)" value="${esc((store.get('chq.key') || '').replace(/^off$/, ''))}"></label>
    <div class="act"><button class="btn main" id="savekey">${liveKey() ? 'Save' : 'Turn on'}</button>${liveKey() ? '<button class="btn" id="dropkey">Turn off</button>' : ''}<button class="btn" data-close>Cancel</button></div>`, true);
}
async function pollLive() {
  const key = liveKey();
  if (!key || document.hidden) return;
  const res = await Promise.all(W.companies.map(async c => {
    try {
      const r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(c.ticker)}&token=${encodeURIComponent(key)}`);
      if (!r.ok) return r.status;
      const j = await r.json(); if (j.c > 0 && j.dp != null) S.live[c.ticker] = j; return 200;
    } catch { return 0; }
  }));
  S.liveNote = res.includes(200) ? `Live prices as of ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : res.includes(429) ? 'Live price limit reached, showing the last refresh' : res.includes(401) || res.includes(403) ? 'Finnhub rejected the key' : 'Live prices unavailable, showing the last refresh';
  if (!res.includes(200)) S.live = {};
  render();
}

function render() {
  const old = D.updatedAt && Date.now() - new Date(D.updatedAt) > 26 * 36e5;
  const status = !D.updatedAt ? 'Waiting for the first refresh' : `Updated ${ago(D.updatedAt)}`;
  const views = { today: viewToday, calendar: viewCalendar, companies: viewCompanies };
  const h = Object.entries(D.health || {});
  const focus = document.activeElement?.id;
  $('#app').innerHTML = `<header class="top"><div><h1>${esc(W.title)}</h1><p class="${old ? 'warn' : 'muted'}">${status}${old ? '. The refresh job may have stopped, so check the Actions tab on GitHub' : ''}${S.liveNote ? ' · ' + S.liveNote : ''}</p></div>
      <button class="btn" id="live">${liveKey() ? 'Live prices on' : 'Turn on live prices'}</button></header>
    <div class="bar"><div class="tabs" role="tablist">${[['today', 'Today'], ['calendar', 'Calendar'], ['companies', 'Companies']].map(([k, l]) => `<button role="tab" id="t-${k}" aria-selected="${S.tab === k}" data-tab="${k}">${l}</button>`).join('')}</div>
      <div class="seg">${[['all', 'All'], ...Object.entries(W.sectors).map(([k, v]) => [k, v.label])].map(([k, l]) => `<button id="s-${esc(k)}" aria-pressed="${S.sector === k}" data-sector="${esc(k)}">${esc(l)}</button>`).join('')}</div></div>
    <main>${S.sector !== 'all' ? `<p class="muted" style="margin-bottom:18px">The question to answer: ${esc(W.sectors[S.sector].question)}</p>` : ''}${views[S.tab]()}</main>
    <footer>${h.length ? `<p>${h.map(([n, x]) => /^SEC/.test(n) && x.failed && !x.lastOk ? `<span class="warn">${esc(n)}: off until a contact email is added (see the README)</span>` : x.failed ? `<span class="warn">${esc(n)}: ${x.ok ? `${x.failed} of ${x.ok + x.failed} failed` : 'not responding'}${x.lastOk ? `, last worked ${ago(x.lastOk)}` : ''}</span>` : `${esc(n)}: working`).join(' · ')}</p>` : ''}
      <p>For research, not investment advice. Dates marked as company targets often slip.</p></footer>`;
  if (focus) document.getElementById(focus)?.focus();
}

async function load() {
  const j = async f => { const r = await fetch(`data/${f}.json?t=${Date.now()}`); if (!r.ok) throw r.status; return r.json(); };
  W = await j('watchlist');
  try { D = await j('latest'); } catch { D = D || {}; }
  document.title = W.title;
}
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (e.target === $('#dlg')) return $('#dlg').close();
  if (!b) return;
  if (b.dataset.tab) { S.tab = b.dataset.tab; render(); }
  else if (b.dataset.sector) { S.sector = b.dataset.sector; render(); }
  else if (b.dataset.open) openCompany(b.dataset.open);
  else if ('close' in b.dataset) $('#dlg').close();
  else if (b.id === 'low') { S.showLow = !S.showLow; render(); }
  else if (b.id === 'live') openLive();
  else if (b.id === 'savekey') { store.set('chq.key', $('#key').value.trim()); $('#dlg').close(); S.liveNote = ''; S.live = {}; render(); pollLive(); }
  else if (b.id === 'dropkey') { store.set('chq.key', 'off'); S.live = {}; S.liveNote = ''; $('#dlg').close(); render(); }
});
(async () => {
  try { await load(); } catch { $('#app').innerHTML = '<p class="loading">Could not load data/watchlist.json. Open this through GitHub Pages or a local server, not by double-clicking the file.</p>'; return; }
  render(); pollLive();
  store.set('chq.visit', new Date().toISOString().slice(0, 19) + 'Z');
  setInterval(pollLive, 60e3);
  setInterval(async () => { if (document.hidden) return; try { await load(); render(); } catch { } }, 5 * 60e3);
})();
