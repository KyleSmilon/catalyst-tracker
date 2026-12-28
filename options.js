'use strict';
// Breaks down one option contract or a two-option spread. Prices come from the form; the Greeks are worked out here with the Black-Scholes model.
const OPT_BASE = STOCK_BASE === 'stockdata/' ? 'optionsdata/' : STOCK_BASE.replace(/stock-data\/$/, 'options-data/');
const O = { t: '', type: 'C', side: 'B', exp: '', k: null, prem: null, bid: null, ask: null, n: 1, s: null, sFrom: '', index: undefined, chain: null, rec: null, day: null, dv: 0, note: '', vol: null, oi: null, two: false, k2: null, prem2: null, bid2: null, ask2: null, oi2: null, auto: true, leg: 1, more: false, manual: false, busy: false };
const CLEAR = { auto: true, leg: 1, bid: null, ask: null, prem: null, vol: null, oi: null, day: null, dv: 0, two: false, k2: null, prem2: null, bid2: null, ask2: null, oi2: null };

/* ---------- the math ---------- */
const pdf = x => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
function cdf(x) { // Abramowitz and Stegun 7.1.26 on erf, good to about 1e-7
  const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + .3275911 * z), e = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - .284496736) * t + .254829592) * t * Math.exp(-z * z);
  return x >= 0 ? (1 + e) / 2 : (1 - e) / 2;
}
function bs(type, s, k, t, v, r, q = 0) {
  const c = type === 'C', w = c ? 1 : -1;
  if (t <= 0 || v <= 0) { const p = Math.max(0, w * (s - k)); return { price: p, delta: p > 0 ? w : 0, gamma: 0, theta: 0, vega: 0, rho: 0, itm: p > 0 ? 1 : 0 }; }
  const sq = Math.sqrt(t), d1 = (Math.log(s / k) + (r - q + v * v / 2) * t) / (v * sq), d2 = d1 - v * sq, eq = Math.exp(-q * t), er = Math.exp(-r * t);
  return { price: w * (s * eq * cdf(w * d1) - k * er * cdf(w * d2)), delta: w * eq * cdf(w * d1), gamma: eq * pdf(d1) / (s * v * sq),
    theta: (-s * eq * pdf(d1) * v / (2 * sq) - w * r * k * er * cdf(w * d2) + w * q * s * eq * cdf(w * d1)) / 365, vega: s * eq * pdf(d1) * sq / 100, rho: w * k * t * er * cdf(w * d2) / 100, itm: cdf(w * d2) };
}
function solveVol(type, s, k, t, r, q, price) {
  if (!(price > 0) || t <= 0 || price < bs(type, s, k, t, .0001, r, q).price - .005) return null;
  let lo = .01, hi = 8; if (bs(type, s, k, t, hi, r, q).price < price) return null;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; bs(type, s, k, t, m, r, q).price < price ? lo = m : hi = m; }
  return (lo + hi) / 2;
}
// Chance the stock ends above a level, if the option's own volatility is right.
const above = (s, x, t, v, r, q) => x <= 0 ? 1 : cdf((Math.log(s / x) + (r - q - v * v / 2) * t) / (v * Math.sqrt(t)));
const yearsTo = d => Math.max(0, (new Date(d + 'T21:00:00Z') - Date.now()) / (365 * DAY)); // options stop at 4 PM Eastern

/* ---------- reading what someone pastes ---------- */
const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 }, two = x => String(x).padStart(2, '0');
function readContract(text) {
  const v = text.toUpperCase().replace(/[$,]/g, '').match(/(BUY|SELL|BOT|SOLD) ([+-]?\d+) VERTICAL ([A-Z]{1,6}) (?:100 )?(?:\([A-Z]+\) )?(\d{1,2}) ([A-Z]{3}) (\d{2,4}) (?:\([A-Z]+\) )?(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?) (CALL|PUT)/); // thinkorswim vertical
  if (v && MON[v[5]]) return { side: v[1][0], n: Math.abs(+v[2]) || 1, t: v[3], exp: `${v[6].length === 2 ? '20' + v[6] : v[6]}-${two(MON[v[5]])}-${two(v[4])}`, k: +v[7], k2: +v[8], type: v[9][0], two: true };
  const lines = text.split(/\n|;/).map(x => x.trim()).filter(Boolean);
  if (lines.length === 2) { // two contracts, one per line: the first is the one you buy unless it says otherwise
    const [a, b] = lines.map(readContract); if (a.k && b.k && a.k !== b.k && a.exp === b.exp && a.type === b.type) return { ...a, two: true, k2: b.k, prem2: b.prem ?? null, bid2: b.bid ?? null, ask2: b.ask ?? null };
  }
  const s = ' ' + text.toUpperCase().replace(/[$,]/g, '').replace(/\s+/g, ' ') + ' ', out = {}; let m;
  if (m = s.match(/ \.?([A-Z]{1,6}) ?(\d{2})(\d{2})(\d{2})([CP])(\d{8}) /)) Object.assign(out, { t: m[1], exp: `20${m[2]}-${m[3]}-${m[4]}`, type: m[5], k: +m[6] / 1000 }); // OCC symbol
  else if (m = s.match(/ \.([A-Z]{1,6})(\d{2})(\d{2})(\d{2})([CP])(\d+(?:\.\d+)?) /)) Object.assign(out, { t: m[1], exp: `20${m[2]}-${m[3]}-${m[4]}`, type: m[5], k: +m[6] }); // thinkorswim symbol
  else if (m = s.match(/ ([A-Z]{1,6}(?:[./][A-Z])?) (\d{1,2})\/(\d{1,2})\/(\d{2,4}) (\d+(?:\.\d+)?) ?(C|P|CALL|PUT)S? /)) Object.assign(out, { t: m[1], exp: `${m[4].length === 2 ? '20' + m[4] : m[4]}-${two(m[2])}-${two(m[3])}`, k: +m[5], type: m[6][0] }); // Schwab symbol
  else if (m = s.match(/ ([A-Z]{1,6}) (?:100 )?(?:\([A-Z]+\) )?(\d{1,2}) (JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC) (\d{2,4}) (?:\([A-Z]+\) )?(\d+(?:\.\d+)?) (CALL|PUT)/)) Object.assign(out, { t: m[1], exp: `${m[4].length === 2 ? '20' + m[4] : m[4]}-${two(MON[m[3]])}-${two(m[2])}`, k: +m[5], type: m[6][0] }); // thinkorswim order
  else {
    if (m = s.match(/ (CALL|PUT)S? /)) out.type = m[1][0];
    if (m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)) out.exp = `${m[3].length === 2 ? '20' + m[3] : m[3]}-${two(m[1])}-${two(m[2])}`;
    else if (m = s.match(/ (JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]* (\d{1,2})(?:TH|ST|ND|RD)? (\d{4}) /)) out.exp = `${m[3]}-${two(MON[m[1]])}-${two(m[2])}`;
    if (m = s.match(/ (\d+(?:\.\d+)?) (?:STRIKE|CALL|PUT)/) || s.match(/STRIKE:? (\d+(?:\.\d+)?)/)) out.k = +m[1];
    if (m = s.match(/^ (?:BUY |SELL )?(?:[+-]?\d+ )?([A-Z]{1,5}) /)) if (!['CALL', 'PUT', 'BUY', 'SELL', 'BID', 'ASK'].includes(m[1])) out.t = m[1];
  }
  if (m = s.match(/ BID:? (\d*\.?\d+)/)) out.bid = +m[1]; if (m = s.match(/ ASK:? (\d*\.?\d+)/)) out.ask = +m[1];
  if (m = s.match(/@ ?(\d*\.?\d+)/) || s.match(/ (?:MARK|MID|PRICE|PREMIUM|LAST|COST):? (\d*\.?\d+)/)) out.prem = +m[1]; else if (out.bid != null && out.ask > 0) out.prem = +((out.bid + out.ask) / 2).toFixed(3);
  if (m = s.match(/ (BUY|BOT|SELL|SOLD)[A-Z ]*? ?([+-]?\d+)? /)) { out.side = m[1][0]; if (m[2]) out.n = Math.abs(+m[2]) || 1; }
  if (out.type && !'CP'.includes(out.type)) delete out.type; if (out.exp && isNaN(new Date(out.exp))) delete out.exp;
  return out;
}

/* ---------- loading prices ---------- */
const mid = r => r[2] > 0 ? (r[1] + r[2]) / 2 : r[3] || 0, timeFrom = (e, at) => Math.max(1e-5, (new Date(e + 'T21:00:00Z') - new Date(at)) / (365 * DAY));
// Saved option prices can lag the saved stock price by a few minutes. Matched calls and puts near the money show which stock price they were based on.
function impliedStock(ch, e, r) {
  const t = timeFrom(e, ch.at), calls = new Map(ch.exps[e].c.map(x => [x[0], x])), out = [];
  for (const p of ch.exps[e].p) { const c = calls.get(p[0]), off = Math.abs(p[0] / ch.price - 1); if (c && p[1] > 0 && c[1] > 0 && off <= .08 && (c[2] - c[1] + p[2] - p[1]) / ch.price < .02) out.push([off, (mid(c) - mid(p) + p[0] * Math.exp(-r * t)) * Math.exp(ch.yield * t)]); }
  const near = out.sort((a, b) => a[0] - b[0]).slice(0, 5).map(x => x[1]), s = near.length > 1 ? median(near) : ch.price; return Math.abs(s / ch.price - 1) < .03 ? s : ch.price;
}
// Saved prices brought up to date: same volatility, but the stock price and the time as they are now.
let fresh = {};
function chainRows(o = O) {
  const raw = o.chain?.exps[o.exp]?.[o.type.toLowerCase()]; if (!raw) return null; if (!(o.s > 0)) return raw;
  const id = [o.t, o.exp, o.type, o.s, o.chain.at, Math.floor(Date.now() / 6e5)].join(); if (fresh[id]) return fresh[id];
  const r = O.index?.rate ?? .037, q = o.chain.yield, s0 = impliedStock(o.chain, o.exp, r), t0 = timeFrom(o.exp, o.chain.at), t = yearsTo(o.exp), inside = (s, k) => Math.max(0, o.type === 'C' ? s - k : k - s), cents = x => Math.max(0, Math.round(x * 100) / 100);
  const rows = raw.map(x => { const m = mid(x), v = m > 0 && solveVol(o.type, s0, x[0], t0, r, q, m), now = v ? bs(o.type, o.s, x[0], t, v, r, q).price : Math.max(0, m + inside(o.s, x[0]) - inside(s0, x[0])), h = x[2] > 0 ? (x[2] - x[1]) / 2 : 0; return [x[0], x[1] > 0 ? cents(now - h) : 0, x[2] > 0 ? Math.max(.01, cents(now + h)) : 0, cents(now), x[4], x[5]]; });
  if (Object.keys(fresh).length > 60) fresh = {}; return fresh[id] = rows;
}
// Prices not to trust: a very wide gap between bid and ask, or an option costing more than one closer to the money.
function rough(rows, type) {
  const bad = new Set(), order = type === 'C' ? rows : [...rows].reverse(); let least = Infinity;
  for (const x of order) { const m = mid(x); if (!(x[2] > 0) || !(x[1] > 0) || x[2] - x[1] > Math.max(.15, m * .5) || m > least + .005) { bad.add(x[0]); continue; } least = m; }
  return bad;
}
const liveStock = t => { const key = liveKey(); return key ? getJson(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(t.replace('-', '.'))}&token=${encodeURIComponent(key)}`).then(j => j.c || null).catch(() => null) : Promise.resolve(null); };
const saved = t => O.index?.tickers.includes(t) ? getJson(`${OPT_BASE}${t}.json`).catch(() => null) : Promise.resolve(null);
async function optStock(t, keep) {
  O.t = t; O.chain = O.rec = null; O.busy = true; if (!keep) Object.assign(O, CLEAR, { exp: '', k: null, s: null, two: O.two }); drawForm(); drawOut();
  if (!O.index) O.index = await getJson(OPT_BASE + 'index.json').catch(() => null);
  const [chain, shard, live] = await Promise.all([saved(t), getJson(`${STOCK_BASE}${t.slice(0, 2).replace('-', '_')}.json`).catch(() => null), liveStock(t)]);
  if (O.t !== t) return; O.busy = false; O.chain = chain; O.rec = shard?.[t] || null; O.manual = !chain;
  if (!keep || !O.s) { O.s = live || S.live[t]?.c || chain?.price || O.rec?.price || null; O.sFrom = live || S.live[t] ? 'live' : O.s ? 'last refresh' : ''; }
  if (chain) {
    if (!chain.exps[O.exp] && !keep) { const e = Object.keys(chain.exps).filter(x => yearsTo(x) > 0), ev = keyEvent2(); O.exp = (ev && e.find(x => x > ev)) || e.find(x => daysTo(x) >= 30) || e[e.length - 1]; }
    if (O.k == null) pickStrike(); O.auto = O.prem == null; if (O.auto) reprice(); if (O.two && O.k2 == null) refit(); if (!chain.exps[O.exp]) O.manual = true;
  }
  drawForm(); drawOut();
}
const keyEvent2 = () => co(O.t) ? (e => e && e.start === e.end && daysTo(e.end) >= 0 && daysTo(e.end) < 400 ? e.end : null)(keyEvent(O.t)) : null;
function pickStrike() { const r = chainRows()?.filter(x => x[2] > 0); if (r?.length && O.s) O.k = r.reduce((a, b) => Math.abs(b[0] - O.s) < Math.abs(a[0] - O.s) ? b : a)[0]; }
function fromChain() { const x = chainRows()?.find(r => r[0] === O.k); if (!x) { O.vol = O.oi = null; return; } [, O.bid, O.ask] = x; O.vol = x[4]; O.oi = x[5]; O.prem = +mid(x).toFixed(3) || null; }
function fromChain2() { const x = chainRows()?.find(r => r[0] === O.k2); if (!x) { O.oi2 = null; return; } [, O.bid2, O.ask2] = x; O.oi2 = x[5]; O.prem2 = +mid(x).toFixed(3) || null; }
function reprice() { fromChain(); if (O.two && O.k2 != null) fromChain2(); }
// Keep the stock price, and every price that was not typed in, up to date while the page is open.
setInterval(async () => {
  if (S.view !== 'options' || !O.t || O.busy || document.hidden || O.sFrom === 'typed') return; const t = O.t, p = await liveStock(t); if (!p || O.t !== t || (p === O.s && O.sFrom === 'live')) return;
  O.s = p; O.sFrom = 'live'; if (O.chain && O.auto) reprice(); if (!document.activeElement?.closest?.('#oform input, #oform textarea')) drawForm(); drawOut(); drawSaved();
}, 60e3);
// Has something happened since the prices were saved that would change volatility?
function staleReason() {
  if (!O.chain) return ''; const day = O.chain.at.slice(0, 10), ev = [...(co(O.t) ? eventsOf(O.t) : []), ...(O.rec?.earn ? [{ title: 'Earnings', start: O.rec.earn, end: O.rec.earn }] : [])].find(e => e.start === e.end && e.end >= day && e.end < todayStr());
  return ev ? `${ev.title} happened after these were saved, so volatility has probably changed. Use Schwab’s prices.` : daysTo(day) < -4 ? 'These were saved days ago, so check them in Schwab.' : '';
}

/* ---------- the form ---------- */
function optionsView() {
  return `<div id="opt"><h2 class="opt-h">Check an option</h2><div id="osaved"></div><main class="opt"><form id="oform" class="oform"></form><div id="oout"></div></main></div>`;
}
const inp = (id, label, val, extra = '') => `<label>${label}<input id="${id}" inputmode="decimal" autocomplete="off" value="${esc(val ?? '')}" ${extra}></label>`;
const pair = (id, val, opts) => `<div class="pair" role="group">${opts.map(([v, l]) => `<button type="button" data-set="${id}:${v}" aria-pressed="${val === v}">${l}</button>`).join('')}</div>`;
const legWord = n => (O.side === 'B') === (n === 1) ? 'buy' : 'sell';
function drawForm() {
  const f = $('#oform'); if (!f) return; const focus = document.activeElement?.id, scroll = f.querySelector('.dates')?.scrollLeft, c = O.chain, open = f.querySelector('details')?.open;
  f.innerHTML = `<div class="ostart"><label>Stock<input id="o-t" list="o-list" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Ticker or name" value="${esc(O.t)}"><datalist id="o-list"></datalist></label>
      <div class="onow">${O.busy ? '<span class="soft">Getting prices…</span>' : O.s ? `<b>${price(O.s)}</b> <span class="soft">${O.sFrom === 'live' ? 'live' : O.sFrom === 'typed' ? 'typed in' : 'last refresh'}</span>` : ''}</div>
      <div class="pair two2" role="group"><button type="button" data-two="0" aria-pressed="${!O.two}">One option</button><button type="button" data-two="1" aria-pressed="${O.two}">Spread</button></div>
      ${O.two ? '' : pair('side', O.side, [['B', 'Buy'], ['S', 'Sell']])}<label class="qty">${O.two ? 'Spreads' : 'Contracts'}<input id="o-n" type="number" min="1" max="999" value="${O.n}"></label></div>
    ${c ? dates() + picks() + ladder() : ''}
    ${O.t && !O.busy ? `<details class="fix" ${O.manual || open ? 'open' : ''}><summary>${c ? 'Use exact prices from Schwab' : `Enter the prices for ${esc(O.t)}`}</summary>${manualForm()}</details>` : !O.t ? pasteBox() : ''}`;
  if (scroll != null && f.querySelector('.dates')) f.querySelector('.dates').scrollLeft = scroll; if (focus && focus !== 'o-paste') { const el = document.getElementById(focus); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); }
}
const pasteBox = () => `<label class="paste">Or paste a contract from Schwab<textarea id="o-paste" rows="2" placeholder="NTLA 04/16/2027 10.00 C Bid 1.80 Ask 2.10"></textarea></label><p class="warn sm" id="o-err" hidden></p>`;
function manualForm() {
  const c = O.chain?.exps[O.exp];
  return `${pasteBox()}<div class="grid">${inp('o-s', 'Stock price', O.s)}${c ? '' : `${pair('type', O.type, [['C', 'Call'], ['P', 'Put']])}<label>Expires<input type="date" id="o-exp" value="${esc(O.exp)}"></label>${inp('o-k', O.two ? `Strike you ${legWord(1)}` : 'Strike', O.k)}`}${inp('o-bid', `Bid${O.two ? `, ${money(O.k || 0)}` : ''}`, O.bid)}${inp('o-ask', `Ask${O.two ? `, ${money(O.k || 0)}` : ''}`, O.ask)}${inp('o-prem', O.two ? 'Its price' : 'Price you pay or get', O.prem)}
    ${O.two ? `${c ? '' : inp('o-k2', `Strike you ${legWord(2)}`, O.k2)}${inp('o-bid2', `Bid${c ? `, ${money(O.k2 || 0)}` : ''}`, O.bid2)}${inp('o-ask2', `Ask${c ? `, ${money(O.k2 || 0)}` : ''}`, O.ask2)}${inp('o-prem2', 'Its price', O.prem2)}` : ''}</div>${O.chain ? '<p class="sm"><button type="button" class="act" data-auto="1">Reset to the estimated prices</button></p>' : ''}`;
}
function dates() {
  const ev = (co(O.t) ? eventsOf(O.t).filter(e => e.start === e.end && daysTo(e.end) >= 0) : O.rec?.earn ? [{ title: 'Earnings', end: O.rec.earn }] : []).sort((a, b) => a.end < b.end ? -1 : 1); let told = 0;
  return `<h3>Expires</h3><div class="dates">${Object.keys(O.chain.exps).filter(e => yearsTo(e) > 0).map(e => { let tag = ''; while (told < ev.length && ev[told].end <= e) { tag = ev[told].title; told++; } return `<button type="button" data-exp="${e}" aria-pressed="${e === O.exp}"><b>${fmt(e, { month: 'short', day: 'numeric', year: e.slice(0, 4) === thisYear() ? undefined : '2-digit' }).replace(/, (\d\d)$/, ' ’$1')}</b><span>${daysTo(e)} days</span>${tag ? `<i title="First expiration after: ${esc(tag)}">after ${esc(/earnings/i.test(tag) ? 'earnings' : /FDA/.test(tag) ? 'FDA decision' : 'event')}</i>` : ''}</button>`; }).join('')}</div>`;
}
// Three starting points, by how far the stock has to move.
function picks() {
  if (O.two || O.side === 'S') return ''; const kinds = [['Safer', .7, 'costs more, moves more like the stock'], ['Middle', .5, 'near the current price'], ['Long shot', .25, 'cheap, usually expires worthless']], out = [];
  for (const type of ['C', 'P']) { const o = { ...O, type, two: false }, rows = chainRows(o); if (!rows) continue; const seen = new Set(), bad = rough(rows, type), T = yearsTo(O.exp), r = O.index?.rate ?? .037, all = rows.filter(x => !bad.has(x[0])).map(x => { const v = solveVol(type, O.s, x[0], T, r, O.chain.yield, mid(x)); return v && [x, Math.abs(bs(type, O.s, x[0], T, v, r, O.chain.yield).delta)]; }).filter(Boolean);
    const cells = kinds.map(([n, d]) => { const best = all.reduce((a, b) => !a || Math.abs(b[1] - d) < Math.abs(a[1] - d) ? b : a, null); if (!best || Math.abs(best[1] - d) > .15 || seen.has(best[0][0])) return ''; seen.add(best[0][0]); return `<button type="button" data-pick="${type}:${best[0][0]}" aria-pressed="${O.type === type && O.k === best[0][0]}"><b>${n}</b><span>$${best[0][0]} ${type === 'C' ? 'call' : 'put'}, ${money(mid(best[0]) * 100)}</span></button>`; }).join('');
    if (cells) out.push(`<div class="pickrow"><span>If you think it will ${type === 'C' ? 'rise' : 'fall'}</span>${cells}</div>`); }
  return out.length ? `<h3>Quick picks</h3><div class="picksbox">${out.join('')}</div><p class="soft sm">“Safer” means it needs less of a move to pay off. You can still lose everything you pay.</p>` : '';
}
function ladder() {
  const C = chainRows({ ...O, type: 'C' }), P = chainRows({ ...O, type: 'P' }); if (!C || !P) return ''; const cs = new Map(C.map(x => [x[0], x])), ps = new Map(P.map(x => [x[0], x])), all = [...new Set([...cs.keys(), ...ps.keys()])].filter(k => cs.get(k)?.[2] > 0 || ps.get(k)?.[2] > 0).sort((a, b) => a - b); if (!all.length) return '';
  const at = all.filter(k => k <= O.s).length, half = O.more ? 40 : 5; let lo = Math.max(0, at - half), hi = Math.min(all.length, at + half); for (const k of [O.k, O.two ? O.k2 : null]) { const i = all.indexOf(k); if (i >= 0) { lo = Math.min(lo, i); hi = Math.max(hi, i + 1); } }
  const bads = { C: rough(C, 'C'), P: rough(P, 'P') }; let doubt = false;
  const cell = (m, k, t) => { const x = m.get(k); if (!x || !(x[2] > 0)) return '<td class="none">–</td>'; const one = O.type === t && O.k === k, two = O.two && O.type === t && O.k2 === k, tag = one ? legWord(1) : two ? legWord(2) : ''; return `<td class="${t === 'C' ? (k < O.s ? 'itm' : '') : k > O.s ? 'itm' : ''}"><button type="button" data-cell="${t}:${k}" aria-pressed="${one || two}" ${bads[t].has(k) ? (doubt = true, 'class="rough"') : ''} aria-label="${t === 'C' ? 'Call' : 'Put'} at strike ${k}, about ${price(mid(x))}${bads[t].has(k) ? ', unreliable' : ''}">${price(mid(x))}${bads[t].has(k) ? '?' : ''}${tag ? ` <b>${tag}</b>` : ''}</button></td>`; };
  const rows = all.slice(lo, hi).map((k, i) => `${k > O.s && (i === 0 || all[lo + i - 1] <= O.s) ? `<tr class="spot"><td colspan="3">Stock is at ${price(O.s)}</td></tr>` : ''}<tr>${cell(cs, k, 'C')}<th scope="row">$${k}</th>${cell(ps, k, 'P')}</tr>`).join(''), warn = staleReason();
  return `<h3>${O.two ? `Click the two options` : 'Or click any price'}</h3>${O.two ? `<div class="pair legs" role="group"><button type="button" data-leg="1" aria-pressed="${O.leg === 1}">Choosing the one you ${legWord(1)}</button><button type="button" data-leg="2" aria-pressed="${O.leg === 2}">Choosing the one you ${legWord(2)}</button></div>` : ''}
    <div class="lwrap"><div><table class="ladder"><thead><tr><th>Calls</th><th>Strike</th><th>Puts</th></tr></thead><tbody>${rows}</tbody></table>${all.length > hi - lo ? `<button type="button" class="act sm" data-more="1">Show more strikes</button>` : O.more ? '<button type="button" class="act sm" data-more="0">Show fewer strikes</button>' : ''}
    ${doubt ? '<p class="sm soft">“?” marks a price with a wide bid-ask gap or one that does not fit its neighbors. Check it in Schwab.</p>' : ''}<p class="sm ${warn ? 'warn' : 'soft'}">${warn || `Prices are per share and estimated for now: ${O.sFrom === 'live' ? 'the live stock price' : 'the last stock price'} with option volatility saved ${ago(O.chain.at)}. Check Schwab before you order.`}</p></div><aside id="oquick"></aside></div>`;
}

/* ---------- saved trades, in this browser only ---------- */
const trades = () => { try { return JSON.parse(store.get('cm.trades') || '[]'); } catch { return []; } };
const tradeName = z => `${z.side === 'B' ? 'Bought' : 'Sold'} ${z.n} ${z.t} ${shortDate(z.exp)} $${z.k}${z.k2 ? `/$${z.k2}` : ''} ${z.type === 'C' ? 'call' : 'put'}${z.k2 ? ' spread' : ''}`;
let worthNow = {};
async function drawSaved(load) {
  const box = $('#osaved'); if (!box) return; const all = trades(); if (!all.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<section class="saved"><h3>Your saved trades</h3><ul>${all.map((z, i) => { const v = worthNow[z.id], net = z.k2 ? z.prem - z.prem2 : z.prem, w = z.side === 'B' ? 1 : -1, pl = v != null ? (v - net) * w * 100 * z.n : null; return `<li><button type="button" class="act" data-trade="${i}">${esc(tradeName(z))}</button> <span>${yearsTo(z.exp) <= 0 ? 'Expired' : pl != null ? `about ${gain(pl)} since you saved it` : '<span class="soft">no current estimate</span>'}</span> <button type="button" class="act soft" data-drop="${i}" aria-label="Remove ${esc(tradeName(z))}">Remove</button></li>`; }).join('')}</ul></section>`;
  if (!load) return; if (!O.index) O.index = await getJson(OPT_BASE + 'index.json').catch(() => null);
  for (const t of [...new Set(all.map(z => z.t))]) { const [chain, live] = await Promise.all([saved(t), liveStock(t)]); if (!chain) continue; for (const z of all.filter(z => z.t === t)) { const rows = chainRows({ t, exp: z.exp, type: z.type, s: live || chain.price, chain }), a = rows?.find(r => r[0] === z.k), b = z.k2 && rows?.find(r => r[0] === z.k2); if (a && (!z.k2 || b)) worthNow[z.id] = mid(a) - (b ? mid(b) : 0); } }
  drawSaved();
}
// A sensible second strike: further out, with odds of about 30% for a spread you buy, or half the first option's for one you sell.
function suggestSecond(o = O) {
  const rows = chainRows(o), a = study({ ...o, two: false }); if (!rows || !a?.g) return null; const bad = rough(rows, o.type), d1 = Math.abs(a.g.delta), aim = o.side === 'B' ? Math.min(.3, d1 * .55) : d1 * .5; let best = null;
  for (const r of rows) { if (bad.has(r[0]) || (o.type === 'C' ? r[0] <= o.k : r[0] >= o.k)) continue; const m = (r[1] + r[2]) / 2, v = solveVol(o.type, o.s, r[0], a.T, a.r, a.q, m); if (!v || m >= o.prem || m <= 0) continue; const gap = Math.abs(Math.abs(bs(o.type, o.s, r[0], a.T, v, a.r, a.q).delta) - aim); if (!best || gap < best.gap) best = { gap, k2: r[0], bid2: r[1], ask2: r[2], prem2: +m.toFixed(3), oi2: r[5] }; }
  if (best) delete best.gap; return best;
}
function onOptInput(e) {
  const id = e.target.id, v = e.target.value.trim(), num = v === '' ? null : Number(v.replace(/[$,]/g, ''));
  if (id === 'o-paste') {
    if (v.length < 6) return; const r = readContract(v), err = $('#o-err');
    if (!r.k && !r.exp) { err.hidden = false; err.textContent = 'No contract found in that. Try the option symbol, like NTLA 04/16/2027 10.00 C.'; return; }
    Object.assign(O, CLEAR, r); if (r.t) { O.t = r.t.replace(/[./]/, '-'); O.s = null; } optStock(O.t, true); return;
  }
  if (num != null && Number.isNaN(num) && !['o-t', 'o-exp'].includes(id)) return;
  if (id === 'o-exp') { O.exp = v; O.day = null; if (O.chain?.exps[v]) { O.manual = false; pickStrike(); O.auto = true; reprice(); drawForm(); } }
  else if (id === 'o-k') O.k = num; else if (id === 'o-k2') O.k2 = num;
  else if (id === 'o-n') O.n = Math.max(1, Math.round(num || 1));
  else if (id === 'o-s') { O.s = num; O.sFrom = 'typed'; if (O.chain && O.auto && num > 0) reprice(); }
  else if (id === 'o-prem' || id === 'o-prem2') { O[id.slice(2)] = num; O.auto = false; }
  else if (/^o-(bid|ask)2?$/.test(id)) { const n = id.endsWith('2') ? '2' : ''; O[id.slice(2)] = num; O.auto = false; if (O['bid' + n] != null && O['ask' + n] > 0) { O['prem' + n] = +((O['bid' + n] + O['ask' + n]) / 2).toFixed(3); $('#o-prem' + n).value = O['prem' + n]; } }
  else if (id === 'o-day') O.day = num; else if (id === 'o-dv') O.dv = num; else return;
  drawOut(id === 'o-day' || id === 'o-dv');
}

function refit() { if (!O.two) return; const b = suggestSecond(); Object.assign(O, b || { k2: null, prem2: null, bid2: null, ask2: null, oi2: null }); }

/* ---------- the breakdown ---------- */
const money = x => (x < 0 ? '−' : '') + '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: Math.abs(x) < 10 ? 2 : 0, maximumFractionDigits: Math.abs(x) < 10 ? 2 : 0 }), gain = x => `<span class="${x > .005 ? 'up' : x < -.005 ? 'down' : ''}">${x > .005 ? '+' : ''}${money(x)}</span>`;
function study(o = O) {
  const { type, side, k, prem, n, s, exp } = o; if (!(s > 0 && k > 0 && prem > 0 && exp) || (o.two && !(o.k2 > 0 && o.prem2 > 0 && o.k2 !== k))) return null;
  const T = yearsTo(exp), r = o.index?.rate ?? .037, q = o.chain?.yield ?? 0, w = side === 'B' ? 1 : -1, x = 100 * n, c = type === 'C';
  if (T <= 0) return { over: true };
  const legs = [{ k, prem, w, bid: o.bid, ask: o.ask, oi: o.oi }]; if (o.two) legs.push({ k: o.k2, prem: o.prem2, w: -w, bid: o.bid2, ask: o.ask2, oi: o.oi2 });
  for (const l of legs) { l.v = solveVol(type, s, l.k, T, r, q, l.prem); if (!l.v) return { bad: true, k: l.k, floor: Math.max(0, c ? s - l.k : l.k - s) }; }
  const net = legs.reduce((a, l) => a + l.w * l.prem, 0), width = o.two ? Math.abs(k - o.k2) : null, long = legs.find(l => l.w > 0), short = legs.find(l => l.w < 0);
  if (o.two && (long.k < short.k ? c : !c) !== net > 0) return { odd: true }; if (o.two && Math.abs(net) >= width) return { odd: true };
  const g = {}; for (const f of ['delta', 'gamma', 'theta', 'vega', 'rho']) g[f] = legs.reduce((a, l) => a + l.w * bs(type, s, l.k, T, l.v, r, q)[f], 0);
  const up = o.two ? long.k < short.k : c === (w > 0), lowK = o.two ? Math.min(k, o.k2) : k, highK = o.two ? Math.max(k, o.k2) : k, v = legs.reduce((a, l) => a + l.v, 0) / legs.length;
  const be = c ? lowK + Math.abs(net) : highK - Math.abs(net), beUp = above(s, be, T, v, r, q), pWin = up ? beUp : 1 - beUp, days = daysTo(exp), odds = (l, hi) => { const p = above(s, l.k, T, l.v, r, q); return hi ? p : 1 - p; };
  const lowLeg = legs.find(l => l.k === lowK), highLeg = legs.find(l => l.k === highK), pNone = o.two ? odds(up ? lowLeg : highLeg, !up) : w > 0 ? odds(legs[0], !c) : null, pFull = o.two ? odds(up ? highLeg : lowLeg, up) : w < 0 ? odds(legs[0], !c) : null;
  const vol21 = o.chain?.vol21 ?? (o.rec?.sd ? o.rec.sd * Math.sqrt(252) : null), sp = o.rec?.spark, vol252 = o.chain?.vol252 ?? (sp?.length > 40 ? (() => { const l = sp.slice(1).map((a, i) => Math.log(a / sp[i])), m = l.reduce((a, b) => a + b) / l.length; return Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / (l.length - 1) * 84); })() : null);
  const calm = vol252 ?? vol21, ev = (co(o.t) ? eventsOf(o.t).filter(e => e.start === e.end) : o.rec?.earn ? [{ title: 'Earnings', end: o.rec.earn, start: o.rec.earn, impact: 'medium', certainty: 'Yahoo estimate' }] : []).filter(e => daysTo(e.end) >= 0 && e.end <= exp).sort((a, b) => (b.impact === 'high') - (a.impact === 'high') || daysTo(a.end) - daysTo(b.end));
  const worth = (price, dayN, dv = 0, vol) => legs.reduce((a, l) => a + l.w * bs(type, price, l.k, Math.max(0, T - dayN / 365), Math.max(.05, vol ?? l.v + dv), r, q).price, 0), at = (price, dayN, dv = 0) => (worth(price, dayN, dv) - net) * x;
  const cost = Math.abs(net) * x, maxLoss = net > 0 ? cost : o.two ? (width + net) * x : c ? Infinity : (k + net) * x, maxGain = net < 0 ? cost : o.two ? (width - net) * x : c ? Infinity : (k - net) * x;
  const afterEvent = ev.length && calm && calm < v ? worth(s, daysTo(ev[0].end) + 1, 0, calm) : null;
  return { T, r, q, v, g, be, pWin, pNone, pFull, days, w, x, c, up, net, width, legs, long, short, two: o.two, vol21, vol252, calm, ev, at, worth, afterEvent, need: be / s - 1, cost, maxLoss, maxGain, usual: calm ? .8 * calm * Math.sqrt(T) : null };
}
const endless = x => x === Infinity ? 'No limit' : money(x);
const spreadName = a => a.c ? (a.up ? 'Bull call spread' : 'Bear call spread') : a.up ? 'Bull put spread' : 'Bear put spread';
function optLead(a) {
  const { up, be, need, pWin, cost, net } = a, far = need * (up ? 1 : -1) > 0, dir = up ? 'above' : 'below';
  return `${net > 0 ? `You pay ${money(cost)}` : `You collect ${money(cost)}`}${a.two ? ' for the pair' : ''}. To come out ahead at expiration, ${esc(O.t)} must ${far ? 'move' : 'stay'} ${dir} <b>${price(be)}</b> by ${shortDate(O.exp)}, ${far ? `${p1(need)} ${need > 0 ? 'higher' : 'lower'} than now` : `which leaves ${p1(need)} of room`}. The option prices put the odds of that near <b>${p1(pWin, 0)}</b>.${a.two ? ` The most you can lose is <b>${money(a.maxLoss)}</b>, and the most you can make is <b>${money(a.maxGain)}</b>.` : ''}`;
}
function optCautions(a) {
  const { v, calm, ev, g, days, w, c, two: pair2, net } = a, out = [], buys = net > 0, thing = pair2 ? 'spread' : 'contract', gaps = a.legs.every(l => l.bid != null && l.ask > 0) ? a.legs.reduce((s, l) => s + l.ask - l.bid, 0) : null, sp = gaps != null ? gaps / Math.abs(net) : null;
  if (!pair2 && w < 0 && c) out.push(['bad', 'Without owning 100 shares per contract, your possible loss has no limit.']);
  if (!pair2 && w < 0 && !c) out.push(['bad', `If the stock collapses, you must buy ${100 * O.n} shares at ${price(O.k)}, which costs ${money(O.k * 100 * O.n)}.`]);
  if (pair2) {
    const rr = a.maxGain / a.maxLoss; out.push([rr >= 1 ? 'good' : 'bad', `You risk ${money(a.maxLoss)} to make up to ${money(a.maxGain)}${rr < 1 ? `, so one full loss wipes out about ${(1 / rr).toFixed(1)} full wins` : ''}.`]);
    out.push(['bad', `Close it a few days before expiration if the stock is near ${price(a.short.k)}. If it ends between your strikes, you can be left with 100 shares per spread, long or short, and your loss is no longer capped.`]);
    if (a.q > 0 && c) out.push(['bad', 'This stock pays a dividend, so the call you sold could be assigned early, just before the payment date.']);
  }
  if (ev.length) { const e = ev[0]; out.push([buys ? 'bad' : 'good', `${esc(e.title)} (${shortDate(e.end)}) lands before it expires, so part of the price is a bet on that.${a.afterEvent != null ? ` If the stock is at the same price the day after and volatility is back to normal, this ${thing} would be worth about ${price(Math.abs(a.afterEvent))}, against ${price(Math.abs(net))} now. That includes the time that passes.` : ''}`]); }
  if (calm && !pair2) { const r = v / calm; out.push(r > 1.25 ? [w > 0 ? 'bad' : 'good', `The option prices in swings ${p1(r - 1, 0)} bigger than the stock’s past year. ${w > 0 ? 'You are paying extra. A spread gives some of that back.' : 'You are paid extra for the risk.'}`] : r < .85 ? [w > 0 ? 'good' : 'bad', `The option prices in swings ${p1(1 - r, 0)} smaller than the stock’s past year, so it is on the cheap side.`] : ['ok', 'The option prices in swings about in line with the stock’s past year.']); }
  if (O.chain && O.auto) { const b = rough(chainRows() || [], O.type), hit = a.legs.filter(l => b.has(l.k)); if (hit.length) out.push(['bad', `The price for the ${hit.map(l => price(l.k)).join(' and ')} option looks unreliable, so these results may be off. Get the real bid and ask from Schwab.`]); }
  if (sp != null) out.push(sp > .15 ? ['bad', `The gap between bid and ask${pair2 ? ' on the two options' : ''} is ${p1(sp, 0)} of the price. Getting in and out right away would lose about ${money(gaps * 100 * O.n)}. Use a limit order${pair2 ? ' for the pair' : ''}.`] : ['good', `The gap between bid and ask is ${p1(sp, 0)} of the price, which is reasonable.`]);
  const ois = a.legs.map(l => l.oi).filter(z => z != null); if (ois.length) { const m = Math.min(...ois); out.push(m < 100 ? ['bad', `Only ${m} contracts are open at ${pair2 ? 'one of these strikes' : 'this strike'}, so it may be hard to get out.`] : ['good', `${pair2 ? 'At least ' : ''}${m.toLocaleString()} contracts are open at ${pair2 ? 'each strike' : 'this strike'}.`]); }
  if (!pair2 && w > 0 && days <= 21) out.push(['bad', `With ${days} day${days === 1 ? '' : 's'} left, time decay is at its fastest: about ${p1(Math.abs(g.theta) / O.prem, 0)} of its value a day.`]);
  if (!pair2 && w > 0 && Math.abs(g.delta) < .2) out.push(['bad', `A long shot. By its own pricing, it expires worthless about ${p1(a.pNone, 0)} of the time.`]);
  if (!pair2 && w < 0 && a.q > 0 && c) out.push(['bad', 'This stock pays a dividend, so you could be assigned early, just before the payment date.']);
  return out;
}
function greeks(a) {
  const { g, x, v } = a, f = (z, d) => (z < 0 ? '−' : '') + Math.abs(z).toFixed(d), row = (name, plain, val, raw) => `<tr><th scope="row">${name}<span class="soft">${raw}</span></th><td>${plain}</td><td>${val}</td></tr>`;
  return `<table class="greeks"><tbody>${row('Delta', 'Stock rises $1', gain(g.delta * x), f(g.delta, 2))}${row('Theta', 'One day passes', gain(g.theta * x), f(g.theta, 3))}${row('Vega', 'Expected swings (IV) rise 1 point', gain(g.vega * x), f(g.vega, 3))}${row('Gamma', 'Stock rises $1, so delta shifts by', (g.gamma >= 0 ? '+' : '−') + Math.abs(g.gamma).toFixed(3), f(g.gamma, 3))}${row('Rho', 'Interest rates rise 1 point', gain(g.rho * x), f(g.rho, 3))}</tbody></table>
    <p class="sm soft">${a.two ? 'These are for the pair, so the two options partly cancel out. ' : ''}Implied volatility (IV) is ${a.legs.map(l => `${p1(l.v, 0)}${a.two ? ` at ${price(l.k)}` : ''}`).join(' and ')} a year, worked out from the price you entered. ${a.vol21 ? `The stock’s actual swings: ${p1(a.vol21, 0)} over the past month${a.vol252 ? `, ${p1(a.vol252, 0)} over the past year` : ''}.` : ''}</p>`;
}
/* Next to a single call or put someone is buying: what selling a second one against it would do. */
function tryspread(a) {
  if (a.two || a.w < 0) return ''; const b = suggestSecond(), z = b && study({ ...O, ...b, two: true }), kind = a.c ? 'call' : 'put';
  if (!z?.g) return `<section class="lesson terms-ok"><h2>Learn: turn this into a spread</h2><p>Buying this ${kind} and selling another one ${a.c ? 'at a higher' : 'at a lower'} strike cuts the cost, but caps the gain. Switch to “Spread” above and enter the second ${kind}.</p></section>`;
  return `<section class="lesson terms-ok"><h2>Learn: turn this into a spread</h2><p>Keep this ${kind} and also sell the ${price(z.short.k)} ${kind}. The ${money(z.short.prem * a.x)} you collect pays for part of it. In return, you give up gains ${a.c ? 'above' : 'below'} ${price(z.short.k)}.</p>${versus(a, z)}<button type="button" class="solid" data-tospread="1">Open it as a spread</button></section>`;
}
function versus(a, z) {
  const kind = a.c ? 'call' : 'put', far = a.c ? z.short.k + z.short.prem : z.short.k - z.short.prem, row = (n, p, q) => `<tr><td>${n}</td><td>${p}</td><td>${q}</td></tr>`;
  return `<div class="scroll"><table class="vs"><thead><tr><th></th><th>The ${kind} alone</th><th>As a spread</th></tr></thead><tbody>${row('Cost, and most you can lose', money(a.cost), money(z.cost))}${row('Breakeven', price(a.be), price(z.be))}${row('Odds of profit', p1(a.pWin, 0), p1(z.pWin, 0))}${row('Most you can make', endless(a.maxGain), money(z.maxGain))}${row('Each day that passes', gain(a.g.theta * a.x), gain(z.g.theta * z.x))}${a.afterEvent != null && z.afterEvent != null ? row(`Stock unchanged after ${shortDate(a.ev[0].end)}`, gain((a.afterEvent - a.net) * a.x), gain((z.afterEvent - z.net) * z.x)) : ''}</tbody></table></div><p>If ${esc(O.t)} ends ${a.c ? 'above' : 'below'} ${price(far)}, the plain ${kind} would have made more. Anywhere short of that, the spread does better.</p>`;
}
function spreadLesson(a) {
  if (!a.two) return ''; const kind = a.c ? 'call' : 'put', near = a.up ? Math.min(a.long.k, a.short.k) : Math.max(a.long.k, a.short.k), far = a.up ? Math.max(a.long.k, a.short.k) : Math.min(a.long.k, a.short.k), below = a.up ? 'below' : 'above', beyond = a.up ? 'above' : 'below';
  const alone = a.net > 0 ? study({ ...O, two: false, side: 'B', ...(O.side === 'B' ? {} : { k: O.k2, prem: O.prem2, bid: O.bid2, ask: O.ask2, oi: O.oi2 }) }) : null;
  return `<section class="lesson terms-ok"><h2>How this one works</h2><p><b>${spreadName(a)}.</b> ${a.net > 0 ? 'You pay up front, and that is all you can lose.' : 'You are paid up front, and keep it if the stock stays on the right side.'}</p><ol>
    <li>You buy the ${price(a.long.k)} ${kind} for ${money(a.long.prem * a.x)} and sell the ${price(a.short.k)} ${kind} for ${money(a.short.prem * a.x)}. Together: you ${a.net > 0 ? 'pay' : 'collect'} ${money(a.cost)}.</li>
    <li>If ${esc(O.t)} ends ${below} ${price(near)}, you lose ${money(a.maxLoss)}. Odds: about ${p1(a.pNone, 0)}.</li><li>If it ends ${beyond} ${price(far)}, you make ${money(a.maxGain)}. Odds: about ${p1(a.pFull, 0)}.</li><li>In between, the result slides from one to the other, crossing zero at ${price(a.be)}.</li>
    <li>You can close it any time before expiration. It rarely reaches its full gain until the last days.</li></ol>${alone?.g ? `<h3>Compared with the ${kind} alone</h3>${versus(alone, a)}` : ''}
    <h3>Placing it at Schwab</h3><p>Enter both options as one order, called a vertical, with one net price. Buying or selling them separately can leave you holding half a trade. Spreads need options level 2 at Schwab. Buying calls needs only level 1, so check the account’s level first.</p></section>`;
}
function chart(a) {
  const ks = a.legs.map(l => l.k), W = Math.max(300, Math.min(860, ($('#oout')?.clientWidth || 800))), H = 300, L = 62, B = 34, sd = Math.max(.12, Math.min(.9, a.v * Math.sqrt(a.T) * 1.9)), lo = Math.max(O.s * .02, Math.min(O.s * (1 - sd), a.be * .94, ...ks.map(k => k * .94))), hi = Math.max(O.s * (1 + sd), a.be * 1.06, ...ks.map(k => k * 1.06)), day = O.day ?? 0, N = 160;
  const xs = [...Array(N + 1)].map((_, i) => lo + (hi - lo) * i / N), end = xs.map(p => a.at(p, a.T * 365)), mid = xs.map(p => a.at(p, day, O.dv / 100)); let y0 = Math.min(...end, ...mid), y1 = Math.max(...end, ...mid); const pad = (y1 - y0) * .08 || 1; y0 -= pad; y1 += pad;
  const X = p => L + (p - lo) / (hi - lo) * (W - L - 8), Y = v => 8 + (y1 - v) / (y1 - y0) * (H - B - 8), path = v => v.map((z, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)} ${Y(z).toFixed(1)}`).join(''), step = (n => { const p = 10 ** Math.floor(Math.log10(n)), m = n / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; });
  const ty = step((y1 - y0) / 4), tx = step((hi - lo) / (W < 500 ? 4 : 7)), ys = [], xt = []; for (let v = Math.ceil(y0 / ty) * ty; v <= y1; v += ty) ys.push(v); for (let v = Math.ceil(lo / tx) * tx; v <= hi; v += tx) xt.push(v);
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Profit or loss by stock price"><rect x="${L}" y="${Y(y1)}" width="${W - L - 8}" height="${Math.max(0, Y(0) - Y(y1))}" fill="#0a755010"/><rect x="${L}" y="${Y(0)}" width="${W - L - 8}" height="${Math.max(0, Y(y0) - Y(0))}" fill="#be2f2710"/>
    ${ys.map(v => `<line x1="${L}" x2="${W - 8}" y1="${Y(v)}" y2="${Y(v)}" stroke="${Math.abs(v) < 1e-6 ? '#12242d' : '#d3dde0'}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${money(Math.abs(v) < 1e-6 ? 0 : v).replace('.00', '')}</text>`).join('')}${xt.map(v => `<text x="${X(v)}" y="${H - 10}" text-anchor="middle">$${+v.toFixed(2)}</text>`).join('')}
    <line x1="${X(O.s)}" x2="${X(O.s)}" y1="8" y2="${H - B}" stroke="#51646d" stroke-dasharray="4 4"/><path d="${path(end)}" fill="none" stroke="#51646d" stroke-width="2"/><path d="${path(mid)}" fill="none" stroke="var(--quantum)" stroke-width="3"/><circle cx="${X(a.be)}" cy="${Y(0)}" r="5" fill="#fff" stroke="#12242d" stroke-width="2"/></svg>`;
}
function scenarios(a) {
  const D = Math.round(a.T * 365), days = [...new Set([0, Math.round(D / 3), Math.round(D * 2 / 3), D])], sw = Math.max(.05, Math.min(.6, a.v * Math.sqrt(a.T) * .8)), st = [2, 1, .5, 0, -.5, -1, -2].map(m => m * sw).filter(m => m > -.97), top = Math.max(...st.flatMap(m => days.map(d => Math.abs(a.at(O.s * (1 + m), d))))) || 1;
  const when = d => d === 0 ? 'Today' : d === D ? 'Expiration' : shortDate(new Date(Date.now() + d * DAY).toISOString());
  return `<div class="scroll"><table class="scen"><thead><tr><th>Stock goes to</th>${days.map(d => `<th>${when(d)}</th>`).join('')}</tr></thead><tbody>${st.map(m => `<tr><th scope="row">${price(O.s * (1 + m))} <span class="soft">${m === 0 ? 'no change' : (m > 0 ? '+' : '−') + p1(m, 0)}</span></th>${days.map(d => { const v = a.at(O.s * (1 + m), d === D ? a.T * 365 : d), o = Math.round(Math.min(1, Math.abs(v) / top) * 70).toString(16).padStart(2, '0'); return `<td style="background:${v >= 0 ? '#0a7550' : '#be2f27'}${o}">${v > .5 ? '+' : ''}${money(Math.round(v)).replace('.00', '')}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function neighbors(a) {
  const rows = chainRows(); if (!rows) return ''; const strike = a.two ? O.k2 : O.k, i = rows.findIndex(r => r[0] === strike); if (i < 0) return ''; const near = rows.slice(Math.max(0, i - 4), i + 5).filter(r => r[2] > 0 && !(a.two && r[0] === O.k)); if (near.length < 3) return '';
  const made = near.map(r => [r, study(a.two ? { ...O, k2: r[0], bid2: r[1], ask2: r[2], prem2: (r[1] + r[2]) / 2, oi2: r[5] } : { ...O, k: r[0], bid: r[1], ask: r[2], prem: (r[1] + r[2]) / 2, oi: r[5] })]).filter(x => x[1]?.g && (!a.two || x[1].net > 0 === a.net > 0));
  return `<section class="terms-ok"><h2>${a.two ? `Other choices for the option you ${O.side === 'B' ? 'sell' : 'buy'}` : 'Nearby strikes, same expiration'}</h2><div class="scroll"><table><thead><tr><th>Strike</th><th>${a.two ? (a.net > 0 ? 'You pay' : 'You collect') : 'Price'}</th><th>Breakeven</th><th>Odds of profit</th>${a.two ? '<th>Most you can lose</th><th>Most you can make</th>' : '<th>Move needed</th><th>Delta</th>'}<th>Open contracts</th></tr></thead><tbody>${made.map(([r, z]) => `<tr class="${r[0] === strike ? 'ours' : ''}"><td><button type="button" class="act" data-strike="${r[0]}">$${r[0]}</button></td><td>${a.two ? money(z.cost) : price((r[1] + r[2]) / 2)}</td><td>${price(z.be)}</td><td>${p1(z.pWin, 0)}</td>${a.two ? `<td>${money(z.maxLoss)}</td><td>${money(z.maxGain)}</td>` : `<td>${(z.need > 0 ? '+' : '−') + p1(z.need, 0)}</td><td>${Math.abs(z.g.delta).toFixed(2)}</td>`}<td>${r[5].toLocaleString()}</td></tr>`).join('')}</tbody></table></div></section>`;
}
const KINDS = [['B', 'C', 'Bull call', 'You expect a moderate rise', 'Pay'], ['B', 'P', 'Bear put', 'You expect a moderate fall', 'Pay'], ['S', 'P', 'Bull put', 'You expect it to stay above a price', 'Collect'], ['S', 'C', 'Bear call', 'You expect it to stay below a price', 'Collect']];
const kinds = () => `<section class="terms-ok"><h2>The four basic spreads</h2><p class="soft">Each uses two options of the same type and expiration, and the worst case is fixed as long as you close it before it can turn into shares. For someone who buys calls, the bull call is the natural first one to learn.</p><div class="scroll"><table class="kinds"><tbody>${KINDS.map(([a, b, n, w, m]) => `<tr class="${O.side === a && O.type === b ? 'ours' : ''}"><td>${n}</td><td>${w}</td><td>${m} up front</td><td><button type="button" class="act" data-kind="${a}${b}">Show me</button></td></tr>`).join('')}</tbody></table></div></section>`;
function askText(a) {
  return `Help me think through this option trade. I am looking for what could go wrong and what I might be missing, not a yes or no.\n\n${a.two ? `${spreadName(a)}, ${O.n} of them, ${O.t} ${O.exp}: buying the $${a.long.k} ${a.c ? 'call' : 'put'} at $${a.long.prem}, selling the $${a.short.k} at $${a.short.prem}, net ${a.net > 0 ? 'cost' : 'credit'} $${Math.abs(a.net).toFixed(2)} per share. Max loss $${a.maxLoss.toFixed(0)}, max gain $${a.maxGain.toFixed(0)}. I am still learning spreads.` : `${O.side === 'B' ? 'Buying' : 'Selling'} ${O.n} ${O.t} ${O.exp} $${O.k} ${a.c ? 'call' : 'put'} at $${O.prem} per share${O.bid != null && O.ask ? ` (bid ${O.bid}, ask ${O.ask})` : ''}.`} Stock at $${O.s}.\nBreakeven $${a.be.toFixed(2)} (${(a.need * 100).toFixed(1)}% move), ${a.days} days left. Implied volatility ${(a.v * 100).toFixed(0)}%${a.vol252 ? `, past-year actual volatility ${(a.vol252 * 100).toFixed(0)}%` : ''}.\nDelta ${a.g.delta.toFixed(2)}, theta ${a.g.theta.toFixed(3)}, vega ${a.g.vega.toFixed(3)}, gamma ${a.g.gamma.toFixed(3)}. Model odds of profit at expiration ${(a.pWin * 100).toFixed(0)}%.${a.ev.length ? `\nBefore expiration: ${a.ev.map(e => `${e.title} (${e.end})`).join(', ')}.` : ''}\n\nPlease check recent news on ${O.t} first.`;
}
function quick(a) {
  const q = $('#oquick'); if (!q) return; if (!a?.g) { q.innerHTML = ''; return; }
  const f = (n, v) => `<div><dt>${n}</dt><dd>${v}</dd></div>`;
  q.innerHTML = `<h4>${a.two ? `${spreadName(a)}: $${a.long.k} and $${a.short.k}` : `${O.side === 'B' ? 'Buy' : 'Sell'} the $${O.k} ${a.c ? 'call' : 'put'}`}</h4><dl class="facts">${f(a.net > 0 ? 'You pay' : 'You collect', money(a.cost))}${f('Breakeven', `${price(a.be)} (${(a.need > 0 ? '+' : '−') + p1(a.need, 0)})`)}${f('Odds of any profit', p1(a.pWin, 0))}${f('Most you can lose', endless(a.maxLoss))}${f('Most you can make', endless(a.maxGain))}</dl><button type="button" class="solid" data-full="1">See the full breakdown</button>`;
}
function drawOut(controlsOnly) {
  const o = $('#oout'); if (!o) return; const a = study(); if (!controlsOnly) quick(a); 
  if (!a) { o.innerHTML = `<div class="ohint"><p>${O.busy ? 'Getting prices…' : O.t ? O.two ? 'Fill in both strikes and prices to see the breakdown.' : 'Fill in the strike, expiration and price to see the breakdown.' : 'Pick a stock to start. The rest fills in by itself.'}</p>${O.index?.tickers ? `<p class="soft sm">Popular: ${(O.index.core || O.index.tickers).slice(0, 29).map(t => `<button class="act" data-opt="${t}">${t}</button>`).join(' ')}. ${O.index.tickers.length} stocks and funds have prices ready.</p>` : ''}</div>`; return; }
  if (a.over) { o.innerHTML = '<div class="ohint"><p>That expiration has passed. Pick a later date.</p></div>'; return; }
  if (a.odd) { o.innerHTML = '<div class="ohint"><p>These two prices do not make sense together. The option closer to the money should cost more, and the difference should be less than the gap between the strikes. Check both prices.</p></div>'; return; }
  if (a.bad) { o.innerHTML = `<div class="ohint"><p>These numbers do not fit together. With the stock at ${price(O.s)}, the ${price(a.k)} option should cost at least ${price(a.floor)}. Check the stock price, strike and option price.</p></div>`; return; }
  if (controlsOnly && $('#ochart')) { $('#ochart').innerHTML = chart(a); $('#oday').textContent = dayLabel(a); $('#odv').textContent = dvLabel(); return; }
  const now = document.activeElement?.id, maxGain = endless(a.maxGain), maxLoss = endless(a.maxLoss), cs = optCautions(a), D = Math.round(a.T * 365);
  o.innerHTML = `<p class="lead slim">${optLead(a)}</p>
    <div class="sheet osheet"><div class="open-body"><div><h3>What has to happen</h3><dl class="facts"><div><dt>Breakeven</dt><dd>${price(a.be)}</dd></div>${a.usual ? `<div><dt>Usual swing by then</dt><dd>About ${p1(a.usual, 0)}</dd></div>` : ''}<div><dt>Move to breakeven</dt><dd>${(a.need > 0 ? '+' : '−') + p1(a.need, 0)}</dd></div><div><dt>Odds of any profit</dt><dd>${p1(a.pWin, 0)}</dd></div>${a.pNone != null ? `<div><dt>Odds of losing it all</dt><dd>${p1(a.pNone, 0)}</dd></div>` : ''}${a.pFull != null ? `<div><dt>Odds of the full gain</dt><dd>${p1(a.pFull, 0)}</dd></div>` : ''}<div><dt>Most you can lose</dt><dd class="down">${maxLoss}</dd></div><div><dt>Most you can make</dt><dd class="up">${maxGain}</dd></div></dl></div>
      <div><h3>The Greeks, in dollars</h3>${greeks(a)}</div>
      <div><h3>For and against</h3><ul class="ev-list marks">${cs.map(([k, x]) => `<li class="${k}"><b>${k === 'good' ? 'For' : k === 'bad' ? 'Watch' : 'Neutral'}</b><span>${x}</span></li>`).join('')}</ul></div></div></div>
    ${spreadLesson(a)}${tryspread(a)}
    <section class="terms-ok"><h2>Profit or loss by stock price</h2><p class="soft sm okey"><i class="l1"></i>On the day you choose <i class="l2"></i>At expiration <i class="l3"></i>Breakeven. The dashed line is the stock now.</p><div id="ochart">${chart(a)}</div>
      <div class="sliders"><label><span id="oday">${dayLabel(a)}</span><input type="range" id="o-day" min="0" max="${D}" value="${O.day ?? 0}"></label><label><span id="odv">${dvLabel()}</span><input type="range" id="o-dv" min="${-Math.round(Math.min(80, a.v * 70))}" max="60" value="${O.dv}"></label></div></section>
    <section class="terms-ok"><h2>What if</h2><p class="soft sm">Your profit or loss if the stock reaches each price by each date, with volatility unchanged.</p>${scenarios(a)}</section>${neighbors(a)}${a.two ? kinds() : ''}
    <p class="oacts"><button type="button" id="o-save">Save this trade</button> <button type="button" id="o-copy">Copy for Claude</button> <button type="button" id="o-share">Copy a link to this trade</button></p><p class="soft sm">These are estimates from a standard formula (Black-Scholes). It assumes smooth price moves and no early exercise, so it is weakest around sudden news, dividends and deep in-the-money puts. The odds come from the option’s own price, not a forecast. Schwab’s Greeks can differ slightly. For research, not advice.</p>`;
  annotate(o); if (now) document.getElementById(now)?.focus({ preventScroll: true });
}
const dayLabel = a => { const d = O.day ?? 0; return `Date: ${d === 0 ? 'today' : d >= Math.round(a.T * 365) ? 'expiration' : shortDate(new Date(Date.now() + d * DAY).toISOString())}`; };
const dvLabel = () => `Expected swings (IV): ${O.dv === 0 ? 'unchanged' : `${O.dv > 0 ? 'up' : 'down'} ${Math.abs(O.dv)} points`}`;

/* ---------- wiring ---------- */
const optFromHash = () => location.hash.startsWith('#options') ? decodeURIComponent(location.hash).split('/').slice(1) : null, tickerOk = t => /^[A-Z][A-Z-]{0,6}$/.test(t || '');
async function enterOptions() {
  render(); const h = optFromHash() || []; drawSaved(true); loadIndex().catch(() => { }); if (!O.index) O.index = await getJson(OPT_BASE + 'index.json').catch(() => null);
  if (!tickerOk(h[0])) { drawForm(); drawOut(); return; }
  const full = /^\d{4}-\d\d-\d\d$/.test(h[1] || '') && +h[2] > 0 && /^[CP]$/.test(h[3]) && /^[BS]$/.test(h[4]);
  // A shared link opens the same trade at today's prices.
  if (full) Object.assign(O, CLEAR, { two: +h[7] > 0, k2: +h[7] || null, exp: h[1], k: +h[2], type: h[3], side: h[4], n: Math.max(1, +h[6] | 0), s: null, ...(O.index?.tickers.includes(h[0]) ? {} : { prem: +h[5] || null, prem2: +h[8] || null }) });
  if (full || O.t !== h[0]) optStock(h[0], full); else { drawForm(); drawOut(); }
}
const chooseStock = v => { const s = v.trim().toUpperCase().replace(/[./]/, '-'), hit = Q.index?.stocks.find(x => x[0] === s) || (O.index?.tickers.includes(s) && [s]) || matches(v)[0], t = hit?.[0] || (tickerOk(s) ? s : null); if (t && t !== O.t) optStock(t); else if (t) $('#o-t').value = t; };
document.addEventListener('input', e => {
  if (!e.target.closest?.('#opt')) return;
  if (e.target.id === 'o-t') { const v = e.target.value; if (e.inputType === undefined || e.inputType === 'insertReplacementText') return chooseStock(v); $('#o-list').innerHTML = matches(v).map(([t, n]) => `<option value="${esc(t)}">${esc(n)}</option>`).join(''); return; }
  if (!['o-exp', 'o-k', 'o-k2'].includes(e.target.id)) onOptInput(e);
});
document.addEventListener('change', e => { if (!e.target.closest?.('#opt')) return; if (e.target.id === 'o-t') { if (e.target.value.trim()) chooseStock(e.target.value); } else if (['o-exp', 'o-k', 'o-k2'].includes(e.target.id)) onOptInput(e); });
document.addEventListener('submit', e => { if (e.target.id === 'oform') { e.preventDefault(); document.activeElement?.blur(); } });
document.addEventListener('focusin', e => { if (e.target.id === 'o-t') e.target.select(); });
const redraw = () => { drawForm(); drawOut(); };
document.addEventListener('click', async e => {
  const b = e.target.closest?.('button'); if (!b || !b.closest('#opt')) return; const d = b.dataset;
  if (d.set) { const [k, v] = d.set.split(':'); if (O[k] === v) return; O[k] = v; if (O.chain && !O.manual) { if (!chainRows()?.some(r => r[0] === O.k)) pickStrike(); O.auto = true; reprice(); if (O.two) refit(); } redraw(); }
  else if (d.exp) { O.exp = d.exp; O.day = null; O.dv = 0; O.auto = true; if (!chainRows()?.some(r => r[0] === O.k && r[2] > 0)) pickStrike(); reprice(); if (O.two) refit(); redraw(); }
  else if (d.pick) { const [t, k] = d.pick.split(':'); Object.assign(O, { type: t, k: +k, auto: true }); reprice(); redraw(); }
  else if (d.cell) {
    const [t, k] = d.cell.split(':'); O.auto = true; if (O.type !== t) { O.type = t; O.k = +k; fromChain(); if (O.two) { refit(); O.leg = 2; } }
    else if (O.two && O.leg === 2) { if (+k !== O.k) { O.k2 = +k; reprice(); } } else { O.k = +k; if (O.k === O.k2) O.k2 = null; reprice(); if (O.two) { if (O.k2 == null) refit(); O.leg = 2; } }
    // For a spread, the side follows from the strikes: whichever is bought and sold stays as labelled.
    redraw();
  }
  else if (d.full) $('#oout').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  else if (d.leg) { O.leg = +d.leg; drawForm(); }
  else if (d.more) { O.more = d.more === '1'; drawForm(); }
  else if (d.auto) { O.auto = true; if (O.sFrom === 'typed') O.sFrom = 'last refresh'; reprice(); redraw(); }
  else if (d.two) { O.two = d.two === '1'; O.leg = 2; if (O.two && O.chain) { O.auto = true; reprice(); if (!(O.k2 > 0)) refit(); } redraw(); }
  else if (d.tospread) { O.two = true; O.leg = 2; refit(); redraw(); $('#oout').scrollIntoView({ block: 'start' }); }
  else if (d.kind) { [O.side, O.type] = d.kind; O.two = true; O.leg = 2; O.auto = true; if (O.chain) { pickStrike(); reprice(); refit(); } redraw(); $('#oout').scrollIntoView({ block: 'start' }); }
  else if (d.strike) { O.auto = true; if (O.two) O.k2 = +d.strike; else O.k = +d.strike; reprice(); redraw(); }
  else if (d.opt) { if (location.hash === '#options/' + d.opt) optStock(d.opt); else location.hash = 'options/' + d.opt; }
  else if (d.trade) { const z = trades()[+d.trade]; if (z) { Object.assign(O, CLEAR, { exp: z.exp, k: z.k, type: z.type, side: z.side, n: z.n, two: !!z.k2, k2: z.k2 || null, s: null }); optStock(z.t, true); } }
  else if (d.drop) { const all = trades(); all.splice(+d.drop, 1); store.set('cm.trades', all.length ? JSON.stringify(all) : ''); drawSaved(); }
  else if (b.id === 'o-save') { const z = { id: Date.now(), t: O.t, exp: O.exp, k: O.k, type: O.type, side: O.side, n: O.n, prem: O.prem, ...(O.two ? { k2: O.k2, prem2: O.prem2 } : {}) }, all = [z, ...trades()].slice(0, 30); store.set('cm.trades', JSON.stringify(all)); worthNow[z.id] = O.two ? O.prem - O.prem2 : O.prem; drawSaved(); b.textContent = trades().some(x => x.id === z.id) ? 'Saved in this browser' : 'Saving is blocked in this browser'; }
  else if (b.id === 'o-copy' || b.id === 'o-share') {
    const a = study(), text = b.id === 'o-copy' ? askText(a) : `${location.origin}${location.pathname}#options/${O.t}/${O.exp}/${O.k}/${O.type}/${O.side}/${O.prem}/${O.n}${O.two ? `/${O.k2}/${O.prem2}` : ''}`, was = b.textContent;
    try { await navigator.clipboard.writeText(text); b.textContent = b.id === 'o-copy' ? 'Copied. Paste it into Claude' : 'Link copied'; } catch { b.textContent = 'Copying is blocked in this browser'; } setTimeout(() => { b.textContent = was; }, 2500);
  }
});
