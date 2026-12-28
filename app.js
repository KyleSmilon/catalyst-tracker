'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const link = (url, text) => /^https:\/\//.test(url || '') ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { } } };
const viewOf = () => location.hash.startsWith('#options') ? 'options' : stockFromHash() ? 'stock' : location.hash === '#radar' ? 'radar' : 'map';
const S = { view: 'map', rOpen: null, open: null, sort: 'attention', dir: -1, live: {}, liveNote: '', lastVisit: store.get('chq.visit') || '' };
let W, D, R = null, waiting = null;
// Free, read-only Finnhub key. Public on purpose: if someone uses it up, replace it here with a new one.
const SHARED_KEY = 'dcp8mnhr01qmk0luk4ggdcp8mnhr01qmk0luk4h0';
const liveKey = () => { const k = store.get('chq.key'); return k === 'off' ? '' : k || SHARED_KEY; };

/* ---------- dates and numbers ---------- */
const DAY = 864e5, utc = d => new Date(d.slice(0, 10) + 'T00:00:00Z');
const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const daysTo = d => Math.round((utc(d) - utc(todayStr())) / DAY);
const fmt = (d, o) => utc(d).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
const thisYear = () => todayStr().slice(0, 4);
const shortDate = d => fmt(d, { month: 'short', day: 'numeric', year: d.slice(0, 4) === thisYear() ? undefined : 'numeric' });
const monthYear = d => fmt(d, { month: 'short', year: 'numeric' });
const ago = t => { const m = Math.max(0, Math.round((Date.now() - new Date(t)) / 6e4)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`; };
const away = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
const p1 = (x, d = 1) => `${Math.abs(x * 100).toFixed(d)}%`;
const pct = (x, d = 1) => x == null ? '–' : `<span class="${x > 0 ? 'up' : x < 0 ? 'down' : ''}">${x > 0 ? '+' : x < 0 ? '−' : ''}${p1(x, d)}</span>`;
const usd = x => x == null ? '–' : x >= 1e9 ? `$${(x / 1e9).toFixed(x >= 1e11 ? 0 : 1)}B` : `$${Math.round(x / 1e6)}M`;
const price = x => '$' + x.toFixed(2);
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return !s.length ? null : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/* ---------- reading the data ---------- */
const co = t => W.companies.find(c => c.ticker === t);
const data = t => D.companies?.[t] || {};
const mkt = t => data(t).market;
const quote = t => { const m = mkt(t), l = S.live[t]; return l ? { price: l.c, day: l.dp / 100 } : m ? { price: m.price, day: m.dayPct } : null; };
const peers = t => W.companies.filter(c => c.sector === co(t).sector);
const groupDay = (sector, except) => median(W.companies.filter(c => c.sector === sector && c.ticker !== except && !c.yardstick).map(c => quote(c.ticker)?.day).filter(x => x != null));
// Typical one-day move, from the last month of closes before today.
function daily(t) {
  const r = mkt(t)?.recent; if (!r || r.length < 25) return null;
  const x = r.slice(-22, -1).map(a => a[1]), d = x.slice(1).map((v, i) => v / x[i] - 1), m = d.reduce((a, b) => a + b) / d.length;
  return Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / (d.length - 1));
}
// Average size of a move over n calendar days if the last month's swings continued.
const usualSwing = (t, days) => { const s = daily(t); return s == null ? null : .8 * s * Math.sqrt(Math.max(1, days * 252 / 365)); };
// How far today's move is from the rest of its group.
function own(t) {
  const q = quote(t), g = groupDay(co(t).sector, t), s = daily(t); if (!q || g == null || !s) return null;
  const gap = q.day - g; return { gap, group: g, alone: !co(t).yardstick && Math.abs(gap) >= .03 && Math.abs(gap) >= 1.5 * s };
}
function cash(t) {
  const c = co(t), k = data(t).cash;
  if (k && k.burn12m <= 0) return { makes: true, k };
  const est = k && k.investmentsFound && k.runwayMonths != null ? new Date(+utc(k.asOf) + k.runwayMonths * 30.44 * DAY).toISOString().slice(0, 10) : null;
  return { end: c.cashUntil || est, said: !!c.cashUntil, est, k };
}
function cashText(t) {
  const c = cash(t); if (c.makes) return 'Makes cash';
  if (!c.end) return 'Not known'; if (c.said) return co(t).statedRunway;
  return daysTo(c.end) > 1095 ? '3+ years' : 'To about ' + monthYear(c.end);
}
function eventsOf(t) {
  const out = W.catalysts.filter(c => c.ticker === t && !c.result), er = mkt(t)?.nextEarnings;
  if (er && daysTo(er) >= 0 && !out.some(x => /earnings/i.test(x.title))) out.push({ id: 'er' + t, ticker: t, title: 'Earnings', start: er, end: er, label: shortDate(er), certainty: 'Yahoo estimate', impact: 'low', est: true });
  return out.sort((a, b) => daysTo(a.start) - daysTo(b.start) || daysTo(a.end) - daysTo(b.end));
}
const alertsOf = t => (D.alerts || []).filter(a => a.ticker === t && Date.now() - new Date(a.firstSeen) < 21 * DAY);
const newOf = t => alertsOf(t).filter(a => a.severity !== 'low' && a.kind !== 'Calendar' && (S.lastVisit ? a.firstSeen > S.lastVisit : daysTo(a.date) >= -7));
// The event that matters most for the opened view: options-priced first, then the nearest big dated one.
function keyEvent(t) {
  const e = eventsOf(t).filter(c => !c.est && daysTo(c.end) >= 0), i = mkt(t)?.implied, n = { high: 0, medium: 1, low: 2 };
  return e.find(c => i && c.id === i.catalyst) || [...e].sort((a, b) => n[a.impact] - n[b.impact] || daysTo(a.end) - daysTo(b.end))[0] || eventsOf(t)[0];
}

/* ---------- the opening sentences ---------- */
const nm = (t, text) => `<button class="${co(t).sector}" data-go="${esc(t)}">${esc(text || co(t).name)}</button>`;
function lead() {
  if (!D.updatedAt) return 'Waiting for the first data refresh. The dates below are already in place.';
  const s = [], all = W.companies.flatMap(c => eventsOf(c.ticker)).filter(c => !c.est);
  const late = all.filter(c => daysTo(c.end) < 0);
  if (late.length) s.push(`${late.length === 1 ? 'A date has' : 'Dates have'} passed with no result recorded: ${list(late.map(c => `${nm(c.ticker)} (${esc(c.title)})`))}.`);
  const soon = all.filter(c => c.start === c.end && daysTo(c.end) >= 0 && daysTo(c.end) <= 10).sort((a, b) => daysTo(a.end) - daysTo(b.end));
  if (soon.length) {
    const d = soon[0].end, same = soon.filter(c => c.end === d), n = daysTo(d);
    s.push(`Due ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 7 ? fmt(d, { weekday: 'long' }) : 'on ' + shortDate(d)}: ${list(same.map(c => `${nm(c.ticker)}’s ${esc(c.title.replace(/ due$/, ''))}`))}.`);
  }
  const live = W.companies.some(c => S.live[c.ticker]), last = W.companies.map(c => mkt(c.ticker)?.priceDate).filter(Boolean).sort().pop();
  const day = live || last === todayStr() ? 'today' : last ? 'on ' + fmt(last, { weekday: 'long' }) : '';
  const g = Object.entries(W.sectors).map(([k, v]) => [k, v.label, groupDay(k)]).filter(x => x[2] != null);
  if (g.length) {
    const alone = W.companies.filter(c => own(c.ticker)?.alone);
    const words = g.map(([, l, m], i) => `${i ? l.toLowerCase() : l} ${i ? '' : 'is '}${Math.abs(m) < .002 ? 'flat' : (m > 0 ? 'up ' : 'down ') + p1(m)}`);
    s.push(`${list(words)} ${day}, and ${alone.length ? `${list(alone.map(c => nm(c.ticker)))} ${alone.length > 1 ? 'are' : 'is'} moving on ${alone.length > 1 ? 'their' : 'its'} own` : 'no company is moving on its own'}.`);
  }
  const big = all.filter(c => c.certainty === 'confirmed' && c.impact === 'high' && daysTo(c.end) > 10).sort((a, b) => daysTo(a.end) - daysTo(b.end))[0];
  if (big) { const i = mkt(big.ticker)?.implied; s.push(`${nm(big.ticker)}’s ${esc(big.title)} is ${daysTo(big.end)} days away${i && i.catalyst === big.id ? `, and options price in a move of about ${p1(i.movePct, 0)} either way` : ''}.`); }
  return s.join(' ');
}

/* ---------- the map ---------- */
let SPAN = 1099, TW = 800;
const X = days => Math.sqrt(Math.max(0, Math.min(days, SPAN)) / SPAN) * TW;
const ruler = document.createElement('canvas').getContext('2d');
const textW = (s, bold) => { ruler.font = `${bold ? 600 : 400} 13px Archivo, Arial`; return ruler.measureText(s).width * .93; };
function axis() {
  // Years first, then quarters wherever there is room.
  const now = utc(todayStr()), at = (y, m) => X((Date.UTC(y, m, 1) - now) / DAY), marks = [[0, 'Today']], fits = x => x < TW - 14 && marks.every(([p]) => Math.abs(p - x) > (p ? 46 : 76));
  const y0 = now.getUTCFullYear(), try_ = (y, m, l) => { const n = (Date.UTC(y, m, 1) - now) / DAY, x = at(y, m); if (n > 0 && n <= SPAN && fits(x)) marks.push([x, l]); };
  for (let y = y0 + 1; y < y0 + 5; y++) try_(y, 0, String(y));
  for (let k = 1; k < 48; k++) { const d = new Date(Date.UTC(y0, now.getUTCMonth() + k, 1)), m = d.getUTCMonth(); if (m % 3 === 0 || k < 3) try_(d.getUTCFullYear(), m, d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' }) + (k < 3 && d.getUTCFullYear() !== y0 ? ' ' + d.getUTCFullYear() : '')); }
  return marks.map(([x, l]) => `<span style="left:${x.toFixed(1)}px${/^\d+$/.test(l) ? ';color:var(--ink);font-weight:700' : ''}">${l}</span>`).join('');
}
const spark = (v, w = 112, h = 36) => { if (!v || v.length < 2) return '<span></span>'; const lo = Math.min(...v), r = Math.max(...v) - lo || 1; return `<svg class="past" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Price over the past three months"><polyline points="${v.map((y, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(h - 2 - (y - lo) / r * (h - 4)).toFixed(1)}`).join(' ')}" fill="none" stroke="#51646d" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`; };

function track(t) {
  const rows = [], c = cash(t), endDays = c.end ? daysTo(c.end) : null, ends = endDays != null && endDays < SPAN;
  let html = '';
  const items = eventsOf(t).filter(e => daysTo(e.end) >= 0 || !e.est);
  const cashLabel = ends ? `Cash ${cashText(t).replace(/^./, x => x.toLowerCase())}` : '';
  for (const e of items) {
    const size = e.impact === 'high' ? 16 : e.est || e.impact === 'low' ? 8 : 12, a = X(daysTo(e.start)), b = X(daysTo(e.end));
    const win = e.start !== e.end, left = win ? a : a - size / 2, w = win ? Math.max(size, b - a) : size;
    const text = daysTo(e.end) < 0 ? e.title + ' (date passed)' : e.title, tw = textW(text, e.impact === 'high') + 8;
    const flip = left + w + tw > TW && left - tw > 0, x0 = flip ? left - tw : left, x1 = flip ? left + w : left + w + tw;
    let r = rows.findIndex(row => row.every(([p, q]) => x1 + 12 < p || x0 > q + 12)); if (r < 0) { r = rows.length; rows.push([]); }
    rows[r].push([x0, x1]);
    const pos = flip ? `right:${(TW - left - w).toFixed(1)}px` : `left:${left.toFixed(1)}px`;
    const max = flip ? '' : `;max-width:${Math.max(40, TW - left).toFixed(0)}px`;
    html += `<span class="ev ${e.impact} ${e.certainty === 'confirmed' ? 'firm' : ''} ${e.est ? 'est' : ''} ${flip ? 'flip' : ''}" style="${pos};top:${8 + r * 23}px${max}" title="${esc(`${e.title}. ${e.label}, ${e.certainty}`)}"><i style="width:${w.toFixed(1)}px"></i><span style="overflow:hidden;text-overflow:ellipsis">${esc(text)}</span></span>`;
  }
  const H = Math.max(56, 8 + rows.length * 23 + (ends ? 34 : 18));
  if (ends) {
    const x = X(endDays), l = textW(cashLabel) + 6;
    html = `<span class="gone" style="left:${x}px"></span>` + html + `<span class="cashnote" style="${x - l > 0 ? `right:${TW - x + 6}px` : `left:${x + 6}px`}">${cashLabel}</span>`;
  }
  if (c.makes || c.end) html += `<span class="cash ${ends ? 'ends' : ''}" style="width:${ends ? X(endDays) : TW}px"></span>`;
  return `<div class="track" style="min-height:${H}px">${html}</div>`;
}
function lane(c) {
  const t = c.ticker, q = quote(t), n = newOf(t).length, open = S.open === t;
  return `<section class="lane ${open ? 'open' : ''}" data-s="${esc(c.sector)}" id="lane-${esc(t)}"><div class="row" data-toggle="${esc(t)}">
    <button class="who" id="who-${esc(t)}" aria-expanded="${open}"><b>${esc(t)}${n ? `<span class="flag">${n} new</span>` : ''}</b><span class="r">${q ? price(q.price) : '–'}</span><span class="name">${esc(c.name)}</span><span class="r sm">${q ? pct(q.day) : ''}</span></button>
    ${spark(mkt(t)?.recent?.slice(-63).map(r => r[1]))}${track(t)}</div>${open ? detail(t) : ''}</section>`;
}
function map() {
  return `<div class="map"><div class="row axis"><span>Company</span><span>Past 3 months</span><div class="t">${axis()}</div></div>
    ${Object.entries(W.sectors).map(([k, v]) => { const g = groupDay(k); return `<div class="group"><h2 class="${esc(k)}">${esc(v.label)}</h2><p class="soft">${esc(v.question)}${g != null ? ` Group today: ${pct(g)}.` : ''}</p></div>${W.companies.filter(c => c.sector === k).map(lane).join('')}`; }).join('')}
    <p class="key"><span><i class="k1"></i>Confirmed date</span><span><i class="k2"></i>Target or estimate</span><span><i class="k3"></i>Could land anytime in this window</span><span><i class="k4"></i>Cash lasts</span><span><i class="k5"></i>Needs new money</span><span>Bigger marks matter more. Later years are squeezed together.</span></p></div>`;
}

/* ---------- an opened company ---------- */
function rangeChart(t, e) {
  const i = mkt(t)?.implied, q = quote(t); if (!i || !q || i.catalyst !== e.id) return '';
  const d = daysTo(i.expiry), u = usualSwing(t, d), m = i.movePct, top = Math.max(m, u || 0) * 1.12, x = v => 50 + v / top * 46;
  const ratio = u ? m / u : null;
  const say = !ratio ? '' : ratio > 1.25 ? 'Options cost more than its recent swings alone would explain, so traders are paying up for the event.' : ratio < .8 ? 'Options price in less than its recent swings would suggest, so traders expect it to calm down.' : 'That is close to its recent swings, so options do not show much extra for the event.';
  const txt = (v, y, s, a = 'middle') => `<text x="${x(v)}%" y="${y}" text-anchor="${a}" fill="#12242d">${s}</text>`;
  return `<div class="range"><h4 style="margin-top:0">Where options put the price by ${shortDate(i.expiry)}</h4>
    <svg role="img" aria-label="Options range ${price(q.price * (1 - m))} to ${price(q.price * (1 + m))}, price now ${price(q.price)}">
      <rect x="${x(-m)}%" y="24" width="${x(m) - x(-m)}%" height="16" fill="var(--flag)"/>
      ${u ? `<line x1="${x(-u)}%" x2="${x(u)}%" y1="50" y2="50" stroke="#51646d" stroke-width="2"/>` : ''}
      <line x1="50%" x2="50%" y1="19" y2="55" stroke="#12242d" stroke-width="2"/>
      ${txt(-m, 15, price(q.price * (1 - m)), 'start')}${txt(0, 15, price(q.price) + ' now')}${txt(m, 15, price(q.price * (1 + m)), 'end')}
      ${u ? `<text x="50%" y="70" text-anchor="middle" fill="#51646d">Line: its usual swing over ${d} days, about ${p1(u, 0)}</text>` : ''}</svg>
    <p class="sm" style="margin-top:6px">Options price in about ${p1(m, 0)} either way. ${say} The range covers everything until ${shortDate(i.expiry)}, not only this event, and the stock can land outside it.</p></div>`;
}
function detail(t) {
  const c = co(t), d = data(t), m = d.market || {}, e = keyEvent(t), o = own(t), k = d.cash, ch = cash(t), al = alertsOf(t).filter(a => a.kind !== 'Calendar');
  const n = e ? daysTo(e.start) : 0, end = e ? daysTo(e.end) : 0;
  const timing = !e ? '' : end < 0 ? 'The date has passed. Check what happened.' : e.start === e.end ? `${e.label}, ${away(end)}` : n > 0 ? `${e.label}. The window opens ${away(n)}` : `${e.label}. The window is open now`;
  const fact = (a, b) => b ? `<div><dt>${a}</dt><dd>${b}</dd></div>` : '';
  const ratio = k && m.marketCap ? k.liquid / m.marketCap : null;
  const gap = e && !ch.makes && ch.end && !e.est ? Math.round((utc(ch.end) - utc(e.end)) / DAY / 30.44) : null;
  const move = !o ? '' : c.yardstick ? 'It is far larger than the rest of the group, so it is left out of the group averages.' : o.alone ? `It is moving on its own: ${p1(o.gap)} ${o.gap > 0 ? 'better' : 'worse'} than its group. Look for a company-specific reason.` : `It is moving with its group (${pct(o.group)}), so today says little about the company itself.`;
  return `<div class="open-body"><div>${e ? `<h3>${esc(e.title)}</h3><p>${esc(timing)}. ${e.certainty === 'confirmed' ? 'This date is confirmed.' : `Date is a ${esc(e.certainty === 'unconfirmed' ? 'third-party estimate' : e.certainty)}.`}</p>
      ${gap != null ? `<p>${gap > 60 ? 'Cash should last years past it.' : gap > 0 ? `Cash should last at least ${gap} month${gap === 1 ? '' : 's'} past it.` : 'Cash may run out before it, so expect a fundraise first.'}</p>` : ''}
      ${e.good ? `<div class="two sm"><p class="g"><b>Good result</b>${esc(e.good)}</p><p class="b" style="margin-top:0"><b>Bad result</b>${esc(e.bad)}</p></div>` : ''}${rangeChart(t, e)}` : '<h3>No dated events</h3>'}</div>
    <div><h3>The case</h3><p>${esc(c.thesis)}</p><p><b>What would break it:</b> ${esc(c.breaks)}</p>${move ? `<p>${move}</p>` : ''}
      <dl class="facts" style="margin-top:14px">${fact('Company value', usd(m.marketCap))}${fact('Cash and investments', k ? usd(k.liquid) + (ratio ? ` (${p1(ratio, 0)} of value)` : '') : '')}${fact('Cash used in a year', k ? (k.burn12m > 0 ? usd(k.burn12m) : 'None') : '')}
      ${fact('Cash lasts, company says', esc(c.statedRunway === 'Profitable' ? '' : c.statedRunway || ''))}${fact('Cash lasts, estimate', ch.makes ? 'Makes cash' : ch.est ? (daysTo(ch.est) > 1095 ? '3+ years' : 'To about ' + monthYear(ch.est)) : '')}${fact('52-week range', m.low52 ? `${price(m.low52)} to ${price(m.high52)}` : '')}</dl>
      ${k ? `<p class="sm soft">From the ${shortDate(k.asOf)} balance sheet, at the past year’s spending.${k.note ? ' ' + esc(k.note) : ''}</p>` : ''}</div>
    <div><h3>The evidence</h3>${al.length ? `<ul class="ev-list">${al.slice(0, 5).map(a => `<li>${a.url ? link(a.url, a.title) : esc(a.title)}<span class="soft">${shortDate(a.date)}. ${esc(a.why)}</span></li>`).join('')}</ul>` : '<p>No alerts in the last three weeks.</p>'}
      ${more('Headlines this week', (d.news || []).slice(0, 8).map(x => [link(x.url, x.title), `${esc(x.source)}, ${ago(x.at)}`]), !al.length)}
      ${more('SEC filings', (d.filings || []).slice(0, 10).map(f => [link(f.url, f.what), `${esc(f.form)}, ${shortDate(f.date)}`]))}
      ${more('Clinical trials', (d.trials || []).map(x => [link('https://clinicaltrials.gov/study/' + x.id, x.title), esc(x.status.replace(/_/g, ' ').toLowerCase().replace(/^./, y => y.toUpperCase())) + (x.primaryDone ? `, main results date ${esc(x.primaryDone)}` : '')]))}</div></div>`;
}
const more = (title, rows, open) => rows.length ? `<details ${open ? 'open' : ''}><summary>${title} (${rows.length})</summary><ul class="ev-list">${rows.map(([a, b]) => `<li>${a}<span class="soft">${b}</span></li>`).join('')}</ul></details>` : '';

/* ---------- below the map ---------- */
function changes() {
  const g = W.companies.map(c => [c.ticker, alertsOf(c.ticker).filter(a => a.kind !== 'Calendar' && a.severity !== 'low')]).filter(x => x[1].length)
    .sort((a, b) => (b[1].some(x => x.severity === 'high') - a[1].some(x => x.severity === 'high')) || (b[1][0].date > a[1][0].date ? 1 : -1));
  const b = D.brief;
  return `<section>${b ? `<div class="brief"><h2>${esc(b.headline)}</h2><p>${esc(b.summary)}</p><ul>${b.items.map(i => `<li>${nm(i.ticker, i.ticker)} ${{ supports: 'supports the case.', weakens: 'weakens the case.', unclear: 'effect unclear.' }[i.thesis] || ''} ${esc(i.read)} <span class="soft">Check next: ${esc(i.watch)}</span></li>`).join('')}</ul><p class="sm soft" style="margin-top:10px">Written by Claude ${ago(b.at)} from the alerts here. It can be wrong, so open the source.</p></div>` : ''}
    <h2>What changed</h2><ul class="news">${g.map(([t, a]) => `<li><b>${nm(t)}</b><ul>${a.slice(0, 4).map(x => `<li><span class="${x.severity === 'high' ? 'sev-high' : ''}">${x.url ? link(x.url, x.title) : esc(x.title)}</span> <span class="soft nw">${shortDate(x.date)}</span><p class="soft sm">${esc(x.why)}</p></li>`).join('')}</ul></li>`).join('') || '<li class="soft">Nothing notable in the last three weeks.</li>'}</ul></section>`;
}
const COLS = [['name', 'Company', c => c.name], ['day', 'Today', c => quote(c.ticker)?.day], ['gap', 'Versus group', c => own(c.ticker)?.gap], ['month', 'Month', c => mkt(c.ticker)?.monthPct], ['swing', 'Usual daily move', c => daily(c.ticker)],
  ['cap', 'Value', c => mkt(c.ticker)?.marketCap], ['cov', 'Cash as share of value', c => { const k = data(c.ticker).cash, m = mkt(c.ticker)?.marketCap; return k && m ? k.liquid / m : null; }], ['ps', 'Price to sales', c => mkt(c.ticker)?.priceToSales], ['cash', 'Cash lasts', c => { const x = cash(c.ticker); return x.makes ? 1e9 : x.end ? daysTo(x.end) : null; }]];
function compare() {
  const col = COLS.find(c => c[0] === S.sort), val = col ? col[2] : c => D.attention?.[c.ticker] || 0;
  const rows = [...W.companies].sort((a, b) => { const x = val(a), y = val(b); return x == null ? 1 : y == null ? -1 : (x > y ? 1 : x < y ? -1 : 0) * S.dir; });
  const cell = (k, c, v) => k === 'name' ? `<button data-go="${esc(c.ticker)}"><b>${esc(c.ticker)}</b>${c.name === c.ticker ? '' : ` <span class="soft">${esc(c.name)}</span>`}</button>` : v == null && k !== 'cash' ? '–' : k === 'day' || k === 'gap' ? pct(v) : k === 'month' ? pct(v, 0) : k === 'swing' ? p1(v) : k === 'cap' ? usd(v) : k === 'cov' ? `<span class="bar" style="width:${Math.min(60, v * 50).toFixed(0)}px"></span>${p1(v, 0)}` : k === 'ps' ? v.toFixed(v < 10 ? 1 : 0) + 'x' : esc(cashText(c.ticker));
  return `<section><h2>Compare</h2><p class="soft sm">${col ? `Sorted by ${col[1].toLowerCase()}.` : 'Sorted by what needs a look: recent alerts and close dates.'} Pick a heading to sort. This is not a rating.</p><div class="scroll"><table><thead><tr>${COLS.map(([k, l]) => `<th ${S.sort === k ? `aria-sort="${S.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button id="c-${k}" data-sort="${k}">${l}</button></th>`).join('')}</tr></thead><tbody>${rows.map(c => `<tr>${COLS.map(([k, , f]) => `<td>${cell(k, c, f(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
}

/* ---------- page ---------- */
function render() {
  if (S.view === 'options' && $('#opt')) return; // keep what someone is typing
  const app = $('#app'), wide = innerWidth > 720, w = Math.min(document.documentElement.clientWidth, 1360) - (wide ? 64 : 32);
  TW = wide ? w - 210 - 112 - 36 - 1 : w - 1;
  SPAN = Math.max(365, ...W.catalysts.filter(c => !c.result).map(c => daysTo(c.end)));
  const old = D.updatedAt && Date.now() - new Date(D.updatedAt) > 26 * 36e5, h = Object.entries(D.health || {});
  const focus = document.activeElement?.id, opened = [...app.querySelectorAll('details')].map(d => d.open), was = app.dataset.open;
  app.innerHTML = `<header class="top"><nav><h1>${esc(W.title)}</h1><a href="#map" ${S.view === 'map' ? 'aria-current="page"' : ''}>Watchlist</a><a href="#radar" ${S.view === 'radar' ? 'aria-current="page"' : ''}>Radar</a><a href="#options" ${S.view === 'options' ? 'aria-current="page"' : ''}>Options</a><button id="terms">Terms</button><button id="search">Search stocks</button></nav><p class="${old ? 'warn' : 'soft'}">${D.updatedAt ? `Data from ${ago(D.updatedAt)}` : 'No data yet'}${old ? '. The refresh job may have stopped, so check the Actions tab on GitHub' : ''}. ${S.liveNote ? esc(S.liveNote) + '. ' : ''}${waiting ? `<a class="flag" style="margin:0 6px 0 0" href="${esc(waiting.url)}" target="_blank" rel="noopener noreferrer">${waiting.n} suggested edit${waiting.n > 1 ? 's' : ''} to review</a> ` : ''}<button class="act" id="live">${liveKey() ? 'Live price settings' : 'Turn on live prices'}</button></p></header>
    ${S.view === 'options' ? optionsView() : S.view === 'stock' ? stockView() : S.view === 'radar' ? radarView() : `<p class="lead">${lead()}</p><main>${map()}<div class="below">${changes()}${compare()}</div></main>`}
    <footer>${h.length ? `<p>${h.map(([n, x]) => /^SEC/.test(n) && x.failed && !x.lastOk ? `<span class="warn">${esc(n)}: off until a contact email is added (see the README).</span>` : x.failed ? `<span class="warn">${esc(n)}: ${x.ok ? `${x.failed} of ${x.ok + x.failed} failed` : 'not responding'}${x.lastOk ? `, last worked ${ago(x.lastOk)}` : ''}.</span>` : `${esc(n)}: working.`).join(' ')}</p>` : ''}<p>For research, not investment advice. Company targets often slip.</p></footer>`;
  annotate(app);
  app.dataset.open = S.open || '';
  if (was === (S.open || '')) app.querySelectorAll('details').forEach((d, i) => { if (opened[i] != null) d.open = opened[i]; });
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
function go(t) { S.open = t; render(); const l = document.getElementById('lane-' + t); l.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); $('#who-' + t).focus({ preventScroll: true }); }

function openLive() {
  const g = $('#dlg');
  g.innerHTML = `<h2>Live prices</h2><p>Prices normally update about twice an hour. Live prices update every minute through a shared key.</p><p class="sm soft">If they stop working, add your own free ${link('https://finnhub.io/register', 'Finnhub')} key. It is saved only in this browser.</p>
    <input type="password" id="key" aria-label="Finnhub key" autocomplete="off" placeholder="Your own key (optional)" value="${esc((store.get('chq.key') || '').replace(/^off$/, ''))}">
    <div class="btns"><button class="main" id="savekey">${liveKey() ? 'Save' : 'Turn on'}</button>${liveKey() ? '<button id="dropkey">Turn off</button>' : ''}<button data-close>Cancel</button></div>`;
  g.showModal();
}
async function pollLive() {
  const key = liveKey(); if (!key || document.hidden) return;
  const res = await Promise.all(W.companies.map(async c => {
    try {
      const r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(c.ticker)}&token=${encodeURIComponent(key)}`);
      if (!r.ok) return r.status;
      const j = await r.json(); if (j.c > 0 && j.dp != null) S.live[c.ticker] = j; return 200;
    } catch { return 0; }
  }));
  if (key !== liveKey()) return;
  S.liveNote = res.includes(200) ? `Live prices as of ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : res.includes(429) ? 'Live price limit reached, showing the last refresh' : res.includes(401) || res.includes(403) ? 'Finnhub rejected the key' : 'Live prices unavailable, showing the last refresh';
  if (!res.includes(200)) S.live = {};
  render();
}
// Suggested watchlist edits waiting for approval on GitHub. Only the site's own job counts, since anyone can open an issue on a public repo.
async function checkWaiting() {
  const owner = location.hostname.match(/^([\w-]+)\.github\.io$/)?.[1], repo = location.pathname.split('/')[1];
  if (!owner || !repo) return;
  try {
    const r = await fetch(`https://api.github.com/repos/${owner}/${encodeURIComponent(repo)}/issues?state=open&per_page=50`); if (!r.ok) return;
    const x = (await r.json()).filter(i => i.user?.login === 'github-actions[bot]' && i.title.startsWith('Suggested edits') && i.html_url.startsWith('https://github.com/'));
    waiting = x.length ? { n: x.length, url: x[0].html_url } : null; render();
  } catch { }
}
async function load() {
  const j = async f => { const r = await fetch(`data/${f}.json?t=${Date.now()}`); if (!r.ok) throw r.status; return r.json(); };
  W = await j('watchlist'); try { D = await j('latest'); } catch { D = D || {}; }
  try { R = await j('radar'); } catch { }
  document.title = W.title;
}
document.addEventListener('click', e => {
  if (e.target === $('#dlg')) return $('#dlg').close();
  const row = e.target.closest('[data-toggle]'), b = e.target.closest('button');
  if (row) { const t = row.dataset.toggle; S.open = S.open === t ? null : t; render(); return; }
  if (!b) return;
  if (b.id === 'terms') return openTerms();
  if (b.dataset.name) { S.rOpen = S.rOpen === b.dataset.name ? null : b.dataset.name; render(); if (S.rOpen && b.dataset.jump) document.getElementById('n-' + S.rOpen)?.scrollIntoView({ block: 'center' }); return; }
  if (b.dataset.go) go(b.dataset.go);
  else if (b.dataset.sort) { const k = b.dataset.sort; S.dir = S.sort === k ? -S.dir : k === 'name' ? 1 : -1; S.sort = k; render(); }
  else if ('close' in b.dataset) $('#dlg').close();
  else if (b.id === 'live') openLive();
  else if (b.id === 'savekey') { store.set('chq.key', $('#key').value.trim()); $('#dlg').close(); S.liveNote = ''; S.live = {}; render(); pollLive(); }
  else if (b.id === 'dropkey') { store.set('chq.key', 'off'); S.live = {}; S.liveNote = ''; $('#dlg').close(); render(); }
});
addEventListener('hashchange', () => { S.view = viewOf(); if (!W) return; enter(); scrollTo(0, 0); });
const enter = () => S.view === 'stock' ? loadStock(stockFromHash()) : S.view === 'options' ? enterOptions() : render();
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (!W) return; if (S.view === 'options') drawOut(true); else render(); }, 120); });
(async () => {
  try { await load(); } catch { $('#app').innerHTML = '<p class="empty">Could not load data/watchlist.json. Open this through GitHub Pages or a local server, not by double-clicking the file.</p>'; return; }
  try { await document.fonts.load('600 13px Archivo'); } catch { }
  S.view = viewOf(); enter(); pollLive(); checkWaiting();
  store.set('chq.visit', new Date().toISOString().slice(0, 19) + 'Z');
  setInterval(pollLive, 60e3);
  setInterval(async () => { if (document.hidden) return; try { await load(); render(); } catch { } }, 5 * 60e3);
})();
