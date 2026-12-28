'use strict';
// Breaks down one option contract. Prices come from the form; the Greeks are worked out here with the Black-Scholes model.
const OPT_BASE = STOCK_BASE === 'stockdata/' ? 'optionsdata/' : STOCK_BASE.replace(/stock-data\/$/, 'options-data/');
const O = { t: '', type: 'C', side: 'B', exp: '', k: null, prem: null, bid: null, ask: null, n: 1, s: null, sFrom: '', index: undefined, chain: null, rec: null, day: null, dv: 0, note: '', vol: null, oi: null };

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
  O.t = t; O.chain = O.rec = null; if (!keep) Object.assign(O, { exp: '', k: null, prem: null, bid: null, ask: null, s: null, day: null, dv: 0, vol: null, oi: null }); O.note = 'Loading…'; drawForm(); drawOut();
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
    if (O.prem == null) fromChain();
  } else O.note = O.rec ? `No option prices are stored for ${t}. Copy the bid and ask from Schwab.` : `${t} is not in the stock list, so type in the stock price too.`;
  drawForm(); drawOut();
}
const keyEvent2 = () => co(O.t) ? (e => e && e.start === e.end && daysTo(e.end) >= 0 && daysTo(e.end) < 400 ? e.end : null)(keyEvent(O.t)) : null;
const chainRows = () => O.chain?.exps[O.exp]?.[O.type.toLowerCase()] || null;
function pickStrike() { const r = chainRows(); if (r?.length && O.s) O.k = r.reduce((a, b) => Math.abs(b[0] - O.s) < Math.abs(a[0] - O.s) ? b : a)[0]; }
function fromChain() { const x = chainRows()?.find(r => r[0] === O.k); if (!x) { O.vol = O.oi = null; return; } [, O.bid, O.ask] = x; O.vol = x[4]; O.oi = x[5]; O.prem = O.ask > 0 ? +((O.bid + O.ask) / 2).toFixed(3) : x[3] || null; }

/* ---------- the form ---------- */
function optionsView() {
  return `<div id="opt"><h2 class="opt-h">Check an option</h2><p class="soft opt-sub">Pick a contract, or paste one from Schwab. The details you enter stay in your browser.</p>
    <main class="opt"><form id="oform" class="oform"></form><div id="oout"></div></main></div>`;
}
const inp = (id, label, val, extra = '') => `<label>${label}<input id="${id}" inputmode="decimal" autocomplete="off" value="${esc(val ?? '')}" ${extra}></label>`;
const pair = (id, val, opts) => `<div class="pair" role="group">${opts.map(([v, l]) => `<button type="button" data-set="${id}:${v}" aria-pressed="${val === v}">${l}</button>`).join('')}</div>`;
function drawForm() {
  const f = $('#oform'); if (!f) return; const rows = chainRows(), focus = document.activeElement?.id;
  f.innerHTML = `<label class="wide">Paste from Schwab <textarea id="o-paste" rows="2" placeholder="NTLA 04/16/2027 10.00 C Bid 1.80 Ask 2.10"></textarea></label><p class="wide warn sm" id="o-err" hidden></p>
    <label>Stock <input id="o-t" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Ticker" value="${esc(O.t)}"></label>
    <label>Stock price${O.sFrom ? ` <span class="soft">(${O.sFrom})</span>` : ''}<input id="o-s" inputmode="decimal" autocomplete="off" value="${esc(O.s ?? '')}"></label>
    ${pair('side', O.side, [['B', 'Buy'], ['S', 'Sell']])}${pair('type', O.type, [['C', 'Call'], ['P', 'Put']])}
    <label>Expires ${O.chain ? `<select id="o-exp">${[...new Set([...Object.keys(O.chain.exps), O.exp])].filter(Boolean).sort().map(e => `<option value="${e}" ${e === O.exp ? 'selected' : ''}>${fmt(e, { month: 'short', day: 'numeric', year: 'numeric' })} (${daysTo(e)} days)</option>`).join('')}</select>` : `<input type="date" id="o-exp" value="${esc(O.exp)}">`}</label>
    ${rows ? `<label>Strike <select id="o-k">${[...new Set([...rows.map(r => r[0]), O.k])].filter(x => x != null).sort((a, b) => a - b).map(k => `<option ${k === O.k ? 'selected' : ''} value="${k}">$${k}</option>`).join('')}</select></label>` : inp('o-k', 'Strike', O.k)}
    ${inp('o-bid', 'Bid', O.bid)}${inp('o-ask', 'Ask', O.ask)}${inp('o-prem', 'Your price per share', O.prem)}${inp('o-n', 'Contracts', O.n)}
    ${O.note ? `<p class="wide soft sm">${esc(O.note)}</p>` : ''}`;
  if (focus && focus !== 'o-paste') document.getElementById(focus)?.focus();
}
function onOptInput(e) {
  const id = e.target.id, v = e.target.value.trim(), num = v === '' ? null : Number(v.replace(/[$,]/g, ''));
  if (id === 'o-paste') {
    if (v.length < 6) return; const r = readContract(v), err = $('#o-err');
    if (!r.k && !r.exp) { err.hidden = false; err.textContent = 'No contract found in that. Try the option symbol, like NTLA 04/16/2027 10.00 C, or fill in the boxes.'; return; }
    Object.assign(O, { bid: null, ask: null, prem: null, vol: null, oi: null, day: null, dv: 0 }, r); if (r.t) { O.t = r.t.replace(/[./]/, '-'); O.s = null; } optStock(O.t, true); return;
  }
  if (num != null && Number.isNaN(num) && !['o-t', 'o-exp'].includes(id)) return;
  if (id === 'o-exp') { O.exp = v; O.day = null; if (O.chain) { if (!chainRows()?.some(r => r[0] === O.k)) pickStrike(); O.prem = null; fromChain(); drawForm(); } }
  else if (id === 'o-k') { O.k = num; if (O.chain && e.target.tagName === 'SELECT') { O.prem = null; fromChain(); drawForm(); } }
  else if (id === 'o-s') { O.s = num; O.sFrom = 'typed'; } else if (id === 'o-n') O.n = Math.max(1, Math.round(num || 1)); else if (id === 'o-prem') O.prem = num;
  else if (id === 'o-bid' || id === 'o-ask') { O[id.slice(2)] = num; if (O.bid != null && O.ask > 0) { O.prem = +((O.bid + O.ask) / 2).toFixed(3); $('#o-prem').value = O.prem; } }
  else if (id === 'o-day') O.day = num; else if (id === 'o-dv') O.dv = num; else return;
  drawOut(id === 'o-day' || id === 'o-dv');
}

/* ---------- the breakdown ---------- */
const money = x => (x < 0 ? '−' : '') + '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: Math.abs(x) < 10 ? 2 : 0, maximumFractionDigits: Math.abs(x) < 10 ? 2 : 0 }), gain = x => `<span class="${x > .005 ? 'up' : x < -.005 ? 'down' : ''}">${x > .005 ? '+' : ''}${money(x)}</span>`;
function study() {
  const { type, side, k, prem, n, s, exp } = O; if (!(s > 0 && k > 0 && prem > 0 && exp)) return null;
  const T = yearsTo(exp), r = O.index?.rate ?? .037, q = O.chain?.yield ?? 0, w = side === 'B' ? 1 : -1, x = 100 * n * w, c = type === 'C';
  if (T <= 0) return { over: true }; const v = solveVol(type, s, k, T, r, q, prem); if (!v) return { bad: true, floor: Math.max(0, c ? s - k : k - s) };
  const g = bs(type, s, k, T, v, r, q), be = c ? k + prem : k - prem, up = above(s, be, T, v, r, q), pWin = c === (side === 'B') ? up : 1 - up, days = daysTo(exp);
  const vol21 = O.chain?.vol21 ?? (O.rec?.sd ? O.rec.sd * Math.sqrt(252) : null), sp = O.rec?.spark, vol252 = O.chain?.vol252 ?? (sp?.length > 40 ? (() => { const l = sp.slice(1).map((a, i) => Math.log(a / sp[i])), m = l.reduce((a, b) => a + b) / l.length; return Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / (l.length - 1) * 84); })() : null);
  const calm = vol252 ?? vol21, ev = (co(O.t) ? eventsOf(O.t).filter(e => e.start === e.end) : O.rec?.earn ? [{ title: 'Earnings', end: O.rec.earn, start: O.rec.earn, impact: 'medium', certainty: 'Yahoo estimate' }] : []).filter(e => daysTo(e.end) >= 0 && e.end <= exp).sort((a, b) => (b.impact === 'high') - (a.impact === 'high') || daysTo(a.end) - daysTo(b.end));
  const at = (price, dayN, dv = 0) => (bs(type, price, k, Math.max(0, T - dayN / 365), Math.max(.05, v + dv), r, q).price - prem) * x;
  return { T, r, q, v, g, be, pWin, days, w, x, c, vol21, vol252, calm, ev, at, worthless: 1 - g.itm, need: be / s - 1, cost: prem * 100 * n, usual: calm ? .8 * calm * Math.sqrt(T) : null };
}
function optLead(a) {
  const { c, w, be, need, pWin, cost } = a, dir = c === (w > 0) ? 'above' : 'below', what = `${esc(O.t)} must ${need * (dir === 'above' ? 1 : -1) > 0 ? 'move' : 'stay'} ${dir} <b>${price(be)}</b> by ${shortDate(O.exp)}`;
  return `${w > 0 ? `You pay ${money(cost)}` : `You collect ${money(cost)}`}. To come out ahead at expiration, ${what}, ${need * (dir === 'above' ? 1 : -1) > 0 ? `${p1(need)} ${need > 0 ? 'higher' : 'lower'} than now` : `which leaves ${p1(need)} of room`}. The option’s own price puts the odds of that near <b>${p1(pWin, 0)}</b>.`;
}
function optCautions(a) {
  const { v, calm, vol21, ev, g, days, w, c, x, cost } = a, out = [], sp = O.bid != null && O.ask > 0 ? (O.ask - O.bid) / ((O.ask + O.bid) / 2) : null;
  if (w < 0 && c) out.push(['bad', 'Without owning 100 shares per contract, your possible loss has no limit.']);
  if (w < 0 && !c) out.push(['bad', `If the stock collapses, you must buy ${100 * O.n} shares at ${price(O.k)}, which costs ${money(O.k * 100 * O.n)}.`]);
  if (ev.length) { const e = ev[0], after = calm && calm < v ? bs(O.type, O.s, O.k, Math.max(0, a.T - (daysTo(e.end) + 1) / 365), calm, a.r, a.q).price : null;
    out.push([w > 0 ? 'bad' : 'good', `${esc(e.title)} (${shortDate(e.end)}) lands before it expires, so part of the price is a bet on that.${after != null ? ` If the stock is at the same price the day after and volatility is back to normal, this contract would be worth about ${price(after)}, down from ${price(O.prem)}. That includes the time that passes.` : ''}`]); }
  if (calm) { const r = v / calm; out.push(r > 1.25 ? [w > 0 ? 'bad' : 'good', `The option prices in swings ${p1(r - 1, 0)} bigger than the stock’s past year. ${w > 0 ? 'You are paying extra.' : 'You are paid extra for the risk.'}`] : r < .85 ? [w > 0 ? 'good' : 'bad', `The option prices in swings ${p1(1 - r, 0)} smaller than the stock’s past year, so it is on the cheap side.`] : ['ok', 'The option prices in swings about in line with the stock’s past year.']); }
  if (sp != null) out.push(sp > .15 ? ['bad', `The gap between bid and ask is ${p1(sp, 0)} of the price. Buying and selling right away would lose about ${money((O.ask - O.bid) * 100 * O.n)}. Use a limit order.`] : ['good', `The gap between bid and ask is ${p1(sp, 0)}, which is reasonable.`]);
  if (O.oi != null) out.push(O.oi < 100 ? ['bad', `Only ${O.oi} contracts are open at this strike, so it may be hard to sell.`] : ['good', `${O.oi.toLocaleString()} contracts are open at this strike.`]);
  if (w > 0 && days <= 21) out.push(['bad', `With ${days} day${days === 1 ? '' : 's'} left, time decay is at its fastest: about ${p1(Math.abs(g.theta) / O.prem, 0)} of its value a day.`]);
  if (w > 0 && Math.abs(g.delta) < .2) out.push(['bad', `A long shot. By its own pricing, it expires worthless about ${p1(a.worthless, 0)} of the time.`]);
  if (w < 0 && a.q > 0 && c) out.push(['bad', 'This stock pays a dividend, so you could be assigned early, just before the payment date.']);
  return out;
}
function greeks(a) {
  const { g, x, v } = a, row = (name, plain, val, raw) => `<tr><th scope="row">${name}<span class="soft">${raw}</span></th><td>${plain}</td><td>${val}</td></tr>`;
  return `<table class="greeks"><tbody>${row('Delta', 'Stock rises $1', gain(g.delta * x), g.delta.toFixed(2))}${row('Theta', 'One day passes', gain(g.theta * x), g.theta.toFixed(3))}${row('Vega', 'Expected swings (IV) rise 1 point', gain(g.vega * x), g.vega.toFixed(3))}${row('Gamma', 'Stock rises $1, so delta shifts by', (g.gamma * a.w >= 0 ? '+' : '−') + Math.abs(g.gamma).toFixed(3), g.gamma.toFixed(3))}${row('Rho', 'Interest rates rise 1 point', gain(g.rho * x), g.rho.toFixed(3))}</tbody></table>
    <p class="sm soft">Implied volatility (IV) is ${p1(v, 0)} a year, worked out from the price you entered. ${a.vol21 ? `The stock’s actual swings: ${p1(a.vol21, 0)} over the past month${a.vol252 ? `, ${p1(a.vol252, 0)} over the past year` : ''}.` : ''}</p>`;
}
function chart(a) {
  const W = Math.max(300, Math.min(860, ($('#oout')?.clientWidth || 800))), H = 300, L = 62, B = 34, sd = Math.max(.12, Math.min(.9, a.v * Math.sqrt(a.T) * 1.9)), lo = Math.max(O.s * .02, Math.min(O.s * (1 - sd), a.be * .94, O.k * .94)), hi = Math.max(O.s * (1 + sd), a.be * 1.06, O.k * 1.06), day = O.day ?? 0, N = 120;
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
  const rows = chainRows(); if (!rows) return ''; const i = rows.findIndex(r => r[0] === O.k); if (i < 0) return ''; const near = rows.slice(Math.max(0, i - 4), i + 5).filter(r => r[2] > 0); if (near.length < 3) return '';
  return `<section class="terms-ok"><h2>Nearby strikes, same expiration</h2><div class="scroll"><table><thead><tr><th>Strike</th><th>Price</th><th>Breakeven</th><th>Move needed</th><th>Odds of profit</th><th>Delta</th><th>Open contracts</th></tr></thead><tbody>${near.map(r => { const m = (r[1] + r[2]) / 2, v = solveVol(O.type, O.s, r[0], a.T, a.r, a.q, m), be = a.c ? r[0] + m : r[0] - m, g = v && bs(O.type, O.s, r[0], a.T, v, a.r, a.q), up = v && above(O.s, be, a.T, v, a.r, a.q); return `<tr class="${r[0] === O.k ? 'ours' : ''}"><td><button type="button" class="act" data-strike="${r[0]}">$${r[0]}</button></td><td>${price(m)}</td><td>${price(be)}</td><td>${pct(be / O.s - 1, 0).replace(/class="(up|down)"/, '')}</td><td>${v ? p1(a.c === (a.w > 0) ? up : 1 - up, 0) : '–'}</td><td>${g ? g.delta.toFixed(2) : '–'}</td><td>${r[5].toLocaleString()}</td></tr>`; }).join('')}</tbody></table></div></section>`;
}
function askText(a) {
  return `Help me think through this option trade. I am looking for what could go wrong and what I might be missing, not a yes or no.\n\n${O.side === 'B' ? 'Buying' : 'Selling'} ${O.n} ${O.t} ${O.exp} $${O.k} ${a.c ? 'call' : 'put'} at $${O.prem} per share${O.bid != null && O.ask ? ` (bid ${O.bid}, ask ${O.ask})` : ''}. Stock at $${O.s}.\nBreakeven $${a.be.toFixed(2)} (${(a.need * 100).toFixed(1)}% move), ${a.days} days left. Implied volatility ${(a.v * 100).toFixed(0)}%${a.vol252 ? `, past-year actual volatility ${(a.vol252 * 100).toFixed(0)}%` : ''}.\nDelta ${a.g.delta.toFixed(2)}, theta ${a.g.theta.toFixed(3)}, vega ${a.g.vega.toFixed(3)}, gamma ${a.g.gamma.toFixed(3)}. Model odds of profit at expiration ${(a.pWin * 100).toFixed(0)}%.${a.ev.length ? `\nBefore expiration: ${a.ev.map(e => `${e.title} (${e.end})`).join(', ')}.` : ''}\n\nPlease check recent news on ${O.t} first.`;
}
function drawOut(controlsOnly) {
  const o = $('#oout'); if (!o) return; const a = study(), L = $('#olink');
  if (!a) { o.innerHTML = `<div class="ohint"><p>${O.t ? 'Fill in the strike, expiration and price to see the breakdown.' : 'Start with a ticker.'}</p>${O.index?.tickers ? `<p class="soft sm">Delayed prices are ready for: ${O.index.tickers.map(t => `<button class="act" data-opt="${t}">${t}</button>`).join(' ')}</p>` : ''}</div>`; return; }
  if (a.over) { o.innerHTML = '<div class="ohint"><p>That expiration has passed. Pick a later date.</p></div>'; return; }
  if (a.bad) { o.innerHTML = `<div class="ohint"><p>These numbers do not fit together. With the stock at ${price(O.s)}, this contract should cost at least ${price(a.floor)}. Check the stock price, strike and option price.</p></div>`; return; }
  if (controlsOnly && $('#ochart')) { $('#ochart').innerHTML = chart(a); $('#oday').textContent = dayLabel(a); $('#odv').textContent = dvLabel(); return; }
  const now = document.activeElement?.id, maxGain = a.w > 0 ? (a.c ? 'No limit' : money((O.k - O.prem) * 100 * O.n)) : money(a.cost), maxLoss = a.w > 0 ? money(a.cost) : a.c ? 'No limit' : money((O.k - O.prem) * 100 * O.n), cs = optCautions(a), D = Math.round(a.T * 365);
  o.innerHTML = `<p class="lead slim">${optLead(a)}</p>
    <div class="sheet osheet"><div class="open-body"><div><h3>What has to happen</h3><dl class="facts"><div><dt>Breakeven</dt><dd>${price(a.be)}</dd></div>${a.usual ? `<div><dt>Usual swing by then</dt><dd>About ${p1(a.usual, 0)}</dd></div>` : ''}<div><dt>Move to breakeven</dt><dd>${(a.need > 0 ? '+' : '−') + p1(a.need, 0)}</dd></div><div><dt>Odds of any profit</dt><dd>${p1(a.pWin, 0)}</dd></div><div><dt>Odds it expires worthless</dt><dd>${p1(a.worthless, 0)}</dd></div><div><dt>Most you can lose</dt><dd class="down">${maxLoss}</dd></div><div><dt>Most you can make</dt><dd class="up">${maxGain}</dd></div></dl></div>
      <div><h3>The Greeks, in dollars</h3>${greeks(a)}</div>
      <div><h3>For and against</h3><ul class="ev-list marks">${cs.map(([k, x]) => `<li class="${k}"><b>${k === 'good' ? 'For' : k === 'bad' ? 'Watch' : 'Neutral'}</b><span>${x}</span></li>`).join('')}</ul></div></div></div>
    <section class="terms-ok"><h2>Profit or loss by stock price</h2><p class="soft sm okey"><i class="l1"></i>On the day you choose <i class="l2"></i>At expiration <i class="l3"></i>Breakeven. The dashed line is the stock now.</p><div id="ochart">${chart(a)}</div>
      <div class="sliders"><label><span id="oday">${dayLabel(a)}</span><input type="range" id="o-day" min="0" max="${D}" value="${O.day ?? 0}"></label><label><span id="odv">${dvLabel()}</span><input type="range" id="o-dv" min="${-Math.round(Math.min(80, a.v * 70))}" max="60" value="${O.dv}"></label></div></section>
    <section class="terms-ok"><h2>What if</h2><p class="soft sm">Your profit or loss if the stock reaches each price by each date, with volatility unchanged.</p>${scenarios(a)}</section>${neighbors(a)}
    <p class="oacts"><button type="button" id="o-copy">Copy for Claude</button> <button type="button" id="o-share">Copy a link to this contract</button></p><p class="soft sm">These are estimates from a standard formula (Black-Scholes). It assumes smooth price moves and no early exercise, so it is weakest around sudden news, dividends and deep in-the-money puts. The odds come from the option’s own price, not a forecast. Schwab’s Greeks can differ slightly. For research, not advice.</p>`;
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
  if (full) Object.assign(O, { exp: h[1], k: +h[2], type: h[3], side: h[4], prem: +h[5] > 0 ? +h[5] : null, n: Math.max(1, +h[6] | 0), bid: null, ask: null, s: null, day: null, dv: 0, vol: null, oi: null });
  if (full || O.t !== h[0]) optStock(h[0], full); else { drawForm(); drawOut(); }
}
document.addEventListener('input', e => { if (e.target.closest?.('#opt') && !['o-t', 'o-exp', 'o-k'].includes(e.target.id)) onOptInput(e); });
document.addEventListener('change', e => { if (!e.target.closest?.('#opt')) return; if (e.target.id === 'o-t') { const t = e.target.value.trim().toUpperCase().replace(/[./]/, '-'); if (/^[A-Z][A-Z-]{0,6}$/.test(t) && t !== O.t) optStock(t); } else if (['o-exp', 'o-k'].includes(e.target.id)) onOptInput(e); });
document.addEventListener('submit', e => { if (e.target.id === 'oform') { e.preventDefault(); document.activeElement?.blur(); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'o-t') e.target.blur(); });
document.addEventListener('click', async e => {
  const b = e.target.closest?.('button'); if (!b) return;
  if (b.dataset.set) { const [k, v] = b.dataset.set.split(':'); if (O[k] === v) return; O[k] = v; if (k === 'type' && O.chain) { if (!chainRows()?.some(r => r[0] === O.k)) pickStrike(); O.prem = null; fromChain(); } drawForm(); drawOut(); }
  else if (b.dataset.strike) { O.k = +b.dataset.strike; O.prem = null; fromChain(); drawForm(); drawOut(); }
  else if (b.dataset.opt) location.hash = 'options/' + b.dataset.opt;
  else if (b.id === 'o-copy' || b.id === 'o-share') {
    const a = study(), text = b.id === 'o-copy' ? askText(a) : `${location.origin}${location.pathname}#options/${O.t}/${O.exp}/${O.k}/${O.type}/${O.side}/${O.prem}/${O.n}`, was = b.textContent;
    try { await navigator.clipboard.writeText(text); b.textContent = b.id === 'o-copy' ? 'Copied. Paste it into Claude' : 'Link copied'; } catch { b.textContent = 'Copying is blocked in this browser'; } setTimeout(() => { b.textContent = was; }, 2500);
  }
});
