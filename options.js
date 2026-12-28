'use strict';
// Breaks down one option contract or a two-option spread. Prices come from the form; the Greeks are worked out here with the Black-Scholes model.
const OPT_BASE = STOCK_BASE === 'stockdata/' ? 'optionsdata/' : STOCK_BASE.replace(/stock-data\/$/, 'options-data/');
const O = { t: '', type: 'C', side: 'B', exp: '', k: null, prem: null, bid: null, ask: null, n: 1, s: null, sFrom: '', index: undefined, chain: null, rec: null, day: null, dv: 0, note: '', vol: null, oi: null, two: false, k2: null, prem2: null, bid2: null, ask2: null, oi2: null };
const CLEAR = { bid: null, ask: null, prem: null, vol: null, oi: null, day: null, dv: 0, two: false, k2: null, prem2: null, bid2: null, ask2: null, oi2: null };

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
async function optStock(t, keep) {
  O.t = t; O.chain = O.rec = null; if (!keep) Object.assign(O, CLEAR, { exp: '', k: null, s: null }); O.note = 'Loading…'; drawForm(); drawOut();
  if (O.index === undefined) O.index = await getJson(OPT_BASE + 'index.json').catch(() => null);
  const [chain, shard] = await Promise.all([O.index?.tickers.includes(t) ? getJson(`${OPT_BASE}${t}.json`).catch(() => null) : null, getJson(`${STOCK_BASE}${t.slice(0, 2).replace('-', '_')}.json`).catch(() => null)]);
  if (O.t !== t) return; O.chain = chain; O.rec = shard?.[t] || null;
  let live = S.live[t]?.c; const key = liveKey(); if (!live && key) live = await getJson(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(t.replace('-', '.'))}&token=${encodeURIComponent(key)}`).then(j => j.c || null).catch(() => null);
  if (O.t !== t) return;
  if (!keep || !O.s) { O.s = live || chain?.price || O.rec?.price || null; O.sFrom = live ? 'live' : O.s ? 'last refresh' : ''; }
  if (chain) {
    if (!chain.exps[O.exp]) { if (!keep) { const e = Object.keys(chain.exps), ev = keyEvent2(); O.exp = (ev && e.find(x => x > ev)) || e.find(x => daysTo(x) >= 30) || e[e.length - 1]; } }
    if (!keep || O.k == null) pickStrike();
    O.note = keep && O.prem != null ? '' : `Prices from ${ago(chain.at)}, delayed. Check the bid and ask in Schwab and correct them here.`;
    if (O.prem == null) fromChain(); if (O.two && O.prem2 == null) fromChain2();
  } else O.note = O.rec ? `No option prices are stored for ${t}. Copy the bid and ask from Schwab.` : `${t} is not in the stock list, so type in the stock price too.`;
  drawForm(); drawOut();
}
const keyEvent2 = () => co(O.t) ? (e => e && e.start === e.end && daysTo(e.end) >= 0 && daysTo(e.end) < 400 ? e.end : null)(keyEvent(O.t)) : null;
const chainRows = () => O.chain?.exps[O.exp]?.[O.type.toLowerCase()] || null;
function pickStrike() { const r = chainRows(); if (r?.length && O.s) O.k = r.reduce((a, b) => Math.abs(b[0] - O.s) < Math.abs(a[0] - O.s) ? b : a)[0]; }
function fromChain() { const x = chainRows()?.find(r => r[0] === O.k); if (!x) { O.vol = O.oi = null; return; } [, O.bid, O.ask] = x; O.vol = x[4]; O.oi = x[5]; O.prem = O.ask > 0 ? +((O.bid + O.ask) / 2).toFixed(3) : x[3] || null; }
function fromChain2() { const x = chainRows()?.find(r => r[0] === O.k2); if (!x) { O.oi2 = null; return; } [, O.bid2, O.ask2] = x; O.oi2 = x[5]; O.prem2 = O.ask2 > 0 ? +((O.bid2 + O.ask2) / 2).toFixed(3) : x[3] || null; }

/* ---------- the form ---------- */
function optionsView() {
  return `<div id="opt"><h2 class="opt-h">Check an option</h2><p class="soft opt-sub">Pick a contract or a spread, or paste one from Schwab. The details you enter stay in your browser.</p>
    <main class="opt"><form id="oform" class="oform"></form><div id="oout"></div></main></div>`;
}
const inp = (id, label, val, extra = '') => `<label>${label}<input id="${id}" inputmode="decimal" autocomplete="off" value="${esc(val ?? '')}" ${extra}></label>`;
const pair = (id, val, opts) => `<div class="pair" role="group">${opts.map(([v, l]) => `<button type="button" data-set="${id}:${v}" aria-pressed="${val === v}">${l}</button>`).join('')}</div>`;
function drawForm() {
  const f = $('#oform'); if (!f) return; const rows = chainRows(), focus = document.activeElement?.id;
  f.innerHTML = `<label class="wide">Paste from Schwab <textarea id="o-paste" rows="2" placeholder="NTLA 04/16/2027 10.00 C Bid 1.80 Ask 2.10"></textarea></label><p class="wide warn sm" id="o-err" hidden></p>
    <div class="pair wide three" role="group"><button type="button" data-two="0" aria-pressed="${!O.two}">One option</button><button type="button" data-two="1" aria-pressed="${O.two}">Spread (two options)</button></div>
    <label>Stock <input id="o-t" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Ticker" value="${esc(O.t)}"></label>
    <label>Stock price${O.sFrom ? ` <span class="soft">(${O.sFrom})</span>` : ''}<input id="o-s" inputmode="decimal" autocomplete="off" value="${esc(O.s ?? '')}"></label>
    ${pair('side', O.side, O.two ? [['B', 'Buy first'], ['S', 'Sell first']] : [['B', 'Buy'], ['S', 'Sell']])}${pair('type', O.type, [['C', 'Call'], ['P', 'Put']])}
    <label>Expires ${O.chain ? `<select id="o-exp">${[...new Set([...Object.keys(O.chain.exps), O.exp])].filter(Boolean).sort().map(e => `<option value="${e}" ${e === O.exp ? 'selected' : ''}>${fmt(e, { month: 'short', day: 'numeric', year: 'numeric' })} (${daysTo(e)} days)</option>`).join('')}</select>` : `<input type="date" id="o-exp" value="${esc(O.exp)}">`}</label>
    ${rows ? `<label>${O.two ? (O.side === 'B' ? 'Strike you buy' : 'Strike you sell') : 'Strike'} <select id="o-k">${[...new Set([...rows.map(r => r[0]), O.k])].filter(x => x != null).sort((a, b) => a - b).map(k => `<option ${k === O.k ? 'selected' : ''} value="${k}">$${k}</option>`).join('')}</select></label>` : inp('o-k', O.two ? (O.side === 'B' ? 'Strike you buy' : 'Strike you sell') : 'Strike', O.k)}
    ${inp('o-bid', 'Bid', O.bid)}${inp('o-ask', 'Ask', O.ask)}${inp('o-prem', O.two ? 'Its price per share' : 'Your price per share', O.prem)}${inp('o-n', O.two ? 'Spreads' : 'Contracts', O.n)}${O.two ? secondLeg() : ''}
    ${O.note ? `<p class="wide soft sm">${esc(O.note)}</p>` : ''}`;
  if (focus && focus !== 'o-paste') document.getElementById(focus)?.focus();
}
function secondLeg() {
  const rows = chainRows(), label = O.side === 'B' ? 'Strike you sell' : 'Strike you buy';
  return `<p class="wide leg2">${O.side === 'B' ? 'Then sell' : 'Then buy'} a second ${O.type === 'C' ? 'call' : 'put'} with the same expiration</p>${rows ? `<label>${label} <select id="o-k2">${[...new Set([...rows.map(r => r[0]), O.k2])].filter(x => x != null && x !== O.k).sort((a, b) => a - b).map(k => `<option ${k === O.k2 ? 'selected' : ''} value="${k}">$${k}</option>`).join('')}</select></label>` : inp('o-k2', label, O.k2)}${inp('o-bid2', 'Bid', O.bid2)}${inp('o-ask2', 'Ask', O.ask2)}${inp('o-prem2', 'Its price per share', O.prem2)}`;
}
// A sensible second strike: further out, with odds of about 30% for a spread you buy, or half the first option's for one you sell.
function suggestSecond(o = O) {
  const rows = o.chain?.exps[o.exp]?.[o.type.toLowerCase()], a = study({ ...o, two: false }); if (!rows || !a?.g) return null; const d1 = Math.abs(a.g.delta), aim = o.side === 'B' ? Math.min(.3, d1 * .55) : d1 * .5; let best = null;
  for (const r of rows) { if (!(r[1] > 0) || (o.type === 'C' ? r[0] <= o.k : r[0] >= o.k)) continue; const m = (r[1] + r[2]) / 2, v = solveVol(o.type, o.s, r[0], a.T, a.r, a.q, m); if (!v || m >= o.prem) continue; const gap = Math.abs(Math.abs(bs(o.type, o.s, r[0], a.T, v, a.r, a.q).delta) - aim); if (!best || gap < best.gap) best = { gap, k2: r[0], bid2: r[1], ask2: r[2], prem2: +m.toFixed(3), oi2: r[5] }; }
  if (best) delete best.gap; return best;
}
function onOptInput(e) {
  const id = e.target.id, v = e.target.value.trim(), num = v === '' ? null : Number(v.replace(/[$,]/g, ''));
  if (id === 'o-paste') {
    if (v.length < 6) return; const r = readContract(v), err = $('#o-err');
    if (!r.k && !r.exp) { err.hidden = false; err.textContent = 'No contract found in that. Try the option symbol, like NTLA 04/16/2027 10.00 C, or fill in the boxes.'; return; }
    Object.assign(O, CLEAR, r); if (r.t) { O.t = r.t.replace(/[./]/, '-'); O.s = null; } optStock(O.t, true); return;
  }
  if (num != null && Number.isNaN(num) && !['o-t', 'o-exp'].includes(id)) return;
  if (id === 'o-exp') { O.exp = v; O.day = null; if (O.chain) { if (!chainRows()?.some(r => r[0] === O.k)) pickStrike(); O.prem = null; fromChain(); refit(); drawForm(); } }
  else if (id === 'o-k') { O.k = num; if (O.chain && e.target.tagName === 'SELECT') { O.prem = null; fromChain(); if (O.k === O.k2) refit(); drawForm(); } }
  else if (id === 'o-k2') { O.k2 = num; if (O.chain && e.target.tagName === 'SELECT') { O.prem2 = null; fromChain2(); drawForm(); } }
  else if (id === 'o-prem2') O.prem2 = num; else if (id === 'o-bid2' || id === 'o-ask2') { O[id.slice(2)] = num; if (O.bid2 != null && O.ask2 > 0) { O.prem2 = +((O.bid2 + O.ask2) / 2).toFixed(3); $('#o-prem2').value = O.prem2; } }
  else if (id === 'o-s') { O.s = num; O.sFrom = 'typed'; } else if (id === 'o-n') O.n = Math.max(1, Math.round(num || 1)); else if (id === 'o-prem') O.prem = num;
  else if (id === 'o-bid' || id === 'o-ask') { O[id.slice(2)] = num; if (O.bid != null && O.ask > 0) { O.prem = +((O.bid + O.ask) / 2).toFixed(3); $('#o-prem').value = O.prem; } }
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
function drawOut(controlsOnly) {
  const o = $('#oout'); if (!o) return; const a = study(), L = $('#olink');
  if (!a) { o.innerHTML = `<div class="ohint"><p>${O.t ? O.two ? 'Fill in both strikes and prices to see the breakdown.' : 'Fill in the strike, expiration and price to see the breakdown.' : 'Start with a ticker.'}</p>${O.index?.tickers ? `<p class="soft sm">Delayed prices are ready for: ${O.index.tickers.map(t => `<button class="act" data-opt="${t}">${t}</button>`).join(' ')}</p>` : ''}</div>`; return; }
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
    <p class="oacts"><button type="button" id="o-copy">Copy for Claude</button> <button type="button" id="o-share">Copy a link to this trade</button></p><p class="soft sm">These are estimates from a standard formula (Black-Scholes). It assumes smooth price moves and no early exercise, so it is weakest around sudden news, dividends and deep in-the-money puts. The odds come from the option’s own price, not a forecast. Schwab’s Greeks can differ slightly. For research, not advice.</p>`;
  annotate(o); if (now) document.getElementById(now)?.focus({ preventScroll: true });
}
const dayLabel = a => { const d = O.day ?? 0; return `Date: ${d === 0 ? 'today' : d >= Math.round(a.T * 365) ? 'expiration' : shortDate(new Date(Date.now() + d * DAY).toISOString())}`; };
const dvLabel = () => `Expected swings (IV): ${O.dv === 0 ? 'unchanged' : `${O.dv > 0 ? 'up' : 'down'} ${Math.abs(O.dv)} points`}`;

/* ---------- wiring ---------- */
const optFromHash = () => location.hash.startsWith('#options') ? decodeURIComponent(location.hash).split('/').slice(1) : null;
async function enterOptions() {
  render(); const h = optFromHash() || []; if (O.index === undefined) O.index = await getJson(OPT_BASE + 'index.json').catch(() => null);
  if (!/^[A-Z][A-Z-]{0,6}$/.test(h[0] || '')) { drawForm(); drawOut(); return; }
  const full = /^\d{4}-\d\d-\d\d$/.test(h[1] || '') && +h[2] > 0 && /^[CP]$/.test(h[3]) && /^[BS]$/.test(h[4]);
  if (full) Object.assign(O, CLEAR, { two: +h[7] > 0, k2: +h[7] || null, prem2: +h[8] || null, exp: h[1], k: +h[2], type: h[3], side: h[4], prem: +h[5] > 0 ? +h[5] : null, n: Math.max(1, +h[6] | 0), s: null });
  if (full || O.t !== h[0]) optStock(h[0], full); else { drawForm(); drawOut(); }
}
document.addEventListener('input', e => { if (e.target.closest?.('#opt') && !['o-t', 'o-exp', 'o-k', 'o-k2'].includes(e.target.id)) onOptInput(e); });
document.addEventListener('change', e => { if (!e.target.closest?.('#opt')) return; if (e.target.id === 'o-t') { const t = e.target.value.trim().toUpperCase().replace(/[./]/, '-'); if (/^[A-Z][A-Z-]{0,6}$/.test(t) && t !== O.t) optStock(t); } else if (['o-exp', 'o-k', 'o-k2'].includes(e.target.id)) onOptInput(e); });
document.addEventListener('submit', e => { if (e.target.id === 'oform') { e.preventDefault(); document.activeElement?.blur(); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'o-t') e.target.blur(); });
document.addEventListener('click', async e => {
  const b = e.target.closest?.('button'); if (!b) return;
  if (b.dataset.set) { const [k, v] = b.dataset.set.split(':'); if (O[k] === v) return; O[k] = v; if (k === 'type' && O.chain) { if (!chainRows()?.some(r => r[0] === O.k)) pickStrike(); O.prem = null; fromChain(); } if (O.chain) refit(); drawForm(); drawOut(); }
  else if (b.dataset.two) { O.two = b.dataset.two === '1'; if (O.two && !(O.k2 > 0)) refit(); drawForm(); drawOut(); }
  else if (b.dataset.tospread) { O.two = true; refit(); drawForm(); drawOut(); $('#oform').scrollIntoView({ block: 'start' }); }
  else if (b.dataset.kind) { [O.side, O.type] = b.dataset.kind; O.two = true; if (O.chain) { pickStrike(); O.prem = null; fromChain(); refit(); } drawForm(); drawOut(); $('#oout').scrollIntoView({ block: 'start' }); }
  else if (b.dataset.strike) { if (O.two) { O.k2 = +b.dataset.strike; O.prem2 = null; fromChain2(); } else { O.k = +b.dataset.strike; O.prem = null; fromChain(); } drawForm(); drawOut(); }
  else if (b.dataset.opt) location.hash = 'options/' + b.dataset.opt;
  else if (b.id === 'o-copy' || b.id === 'o-share') {
    const a = study(), text = b.id === 'o-copy' ? askText(a) : `${location.origin}${location.pathname}#options/${O.t}/${O.exp}/${O.k}/${O.type}/${O.side}/${O.prem}/${O.n}${O.two ? `/${O.k2}/${O.prem2}` : ''}`, was = b.textContent;
    try { await navigator.clipboard.writeText(text); b.textContent = b.id === 'o-copy' ? 'Copied. Paste it into Claude' : 'Link copied'; } catch { b.textContent = 'Copying is blocked in this browser'; } setTimeout(() => { b.textContent = was; }, 2500);
  }
});
