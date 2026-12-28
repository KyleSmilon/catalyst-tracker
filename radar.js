'use strict';
// Results of testing each list on January 2023 to June 2026, six months ahead, against the small-cap index. See the README.
const TESTED = [['Just starting', 10.5, 47, 15, 11], ['Steady climbers', 7.6, 51, 12, 9], ['The hottest 5% of small stocks', 2.8, 40, 15, 26], ['A typical small company', 2.1, 42, 11, 16]];
const nameOf = t => R.names.find(n => n.t === t);
// Trends by how strongly their listed companies are moving.
const moveOf = t => median(t.tickers.map(nameOf).filter(Boolean).map(n => n.r3));
const ranked = () => [...(R.trends || [])].sort((a, b) => (moveOf(b) ?? -9) - (moveOf(a) ?? -9));
const trendOf = t => (R.trends || []).filter(x => x.tickers.includes(t));
const shortName = n => n.name.replace(/,? (Inc|Corp|Corporation|Ltd|Limited|PLC|plc|Holdings?|Company|Co|N\.V|S\.A|LLC|L\.P)\b\.?,?.*$/i, '').replace(/\s*[&,]$/, '').trim() || n.name;
const pick = t => { const n = nameOf(t); return n ? `<button class="pick" data-name="${esc(t)}" data-jump="1">${esc(shortName(n))}</button>` : `<span>${esc(t)}</span>`; };

function warnings(n) {
  const w = [];
  if (n.selling) w.push(`Selling shares or debt: filed offering details on ${shortDate(n.selling)}`);
  if (n.issued >= .25 && n.g >= .5) w.push(`Share count up ${p1(n.issued, 0)} in a year, so the growth may come from a merger`);
  else if (n.g >= .8) w.push('Sales jumps this large often come from buying another company, so check the quarterly report');
  if (n.issued >= .1 && !(n.issued >= .25 && n.g >= .5)) w.push(`Share count up ${p1(n.issued, 0)} in a year`);
  if (n.spike >= .2) w.push(`One day alone added ${p1(n.spike, 0)}, and big one-day jumps often fade`);
  if (n.price < 5) w.push('Under $5 a share, so expect wild swings');
  if (n.cap < 3e8) w.push('Very small company, so it can be hard to sell quickly');
  if (n.ext >= 1.6) w.push(`Already ${p1(n.ext - 1, 0)} above its 200-day average`);
  if (n.country && n.country !== 'United States') w.push(`Based in ${n.country}`);
  return w;
}
function radarLead() {
  const t = ranked().filter(x => moveOf(x) >= .05).slice(0, 2).map(x => x.name.replace(/^[A-Z](?=[a-z])/, m => m.toLowerCase())), fresh = R.names.filter(n => n.joined === R.priceDate), early = R.names.filter(n => n.lane === 'early').length;
  const s = [];
  if (t.length) s.push(`Small companies are climbing together in ${list(t.map(x => `<b>${esc(x)}</b>`))}.`);
  s.push(`${early} ${early === 1 ? 'is' : 'are'} just starting to move, out of ${R.screened.toLocaleString()} checked.`);
  if (fresh.length && fresh.length < R.names.length) s.push(`Joined today: ${list(fresh.slice(0, 4).map(n => pick(n.t)))}${fresh.length > 4 ? ` and ${fresh.length - 4} more` : ''}.`);
  return s.join(' ');
}
function trendRows() {
  if (!R.trends?.length) return `<p class="soft">${R.trendsError ? 'Claude could not group today’s companies. It will try again tomorrow.' : 'No shared trend stands out today.'}</p>`;
  return ranked().map(t => {
    const mv = moveOf(t), m = t.mentions;
    const said = m && m.now != null && m.yearAgo != null && m.now + m.yearAgo >= 10 ? `“${esc(t.phrase)}” appears in ${m.now} company filings in the past 90 days, ${m.now > m.yearAgo * 1.1 ? 'up from' : m.now < m.yearAgo * .9 ? 'down from' : 'about the same as'} ${m.yearAgo} a year ago.` : '';
    return `<article class="trend"><div><h3>${esc(t.name)}</h3><p class="picks">${t.tickers.map(pick).join(', ')}</p>${mv != null ? `<p class="soft sm">Middle three-month move: ${pct(mv, 0)}</p>` : ''}</div>
      <div><p>${esc(t.what)}</p><p><b>Possible driver:</b> ${esc(t.whyNow)}</p>${said ? `<p class="soft">${said}</p>` : ''}</div><p><b>How it could disappoint:</b> ${esc(t.risk)}</p></article>`;
  }).join('');
}
function groupChart() {
  if (!R.groups?.length) return '';
  const row = g => { const a = g.was * 100, b = g.now * 100; return `<div class="grow"><span>${esc(g.name.replace('—', ': '))}</span><div class="gbar" role="img" aria-label="${a.toFixed(0)}% three months ago, ${b.toFixed(0)}% now"><i class="mid"></i><i class="span" style="left:${a}%;width:${b - a}%"></i><i class="was" style="left:${a}%"></i><i class="now" style="left:${b}%"></i></div><span class="nw"><b>${b.toFixed(0)}%</b> <span class="soft">from ${a.toFixed(0)}%</span></span></div>`; };
  return `<section class="terms-ok"><h2>Industries where more companies are joining in</h2><p class="soft">Share of small companies trading above their 200-day average. A trend with many climbers is healthier than one star.</p>${R.groups.slice(0, 8).map(row).join('')}
    <p class="soft sm gkey"><i class="was"></i>Three months ago <i class="now"></i>Now</p></section>`;
}
function nameRow(n) {
  const w = warnings(n), open = S.rOpen === n.t, isNew = daysTo(n.joined) >= -5 && R.log.some(e => e.date < n.joined);
  return `<li class="nm ${open ? 'open' : ''}" id="n-${esc(n.t)}"><button class="nrow" data-name="${esc(n.t)}" aria-expanded="${open}">
    <span class="nwho"><b>${esc(shortName(n))}</b> <span class="soft">${esc(n.t)}</span>${isNew ? '<span class="flag">new</span>' : ''}<span class="does">${esc(n.does || n.ind.replace('—', ': '))}</span></span>
    ${spark(n.spark)}<span class="nf"><small>Price</small>${price(n.price)}</span><span class="nf"><small>Value</small>${usd(n.cap)}</span><span class="nf"><small>3 months</small>${pct(n.r3, 0)}</span><span class="nf"><small>Sales</small>${pct(n.g, 0)}</span><span class="nf"><small>Analysts</small>${n.analysts ?? '–'}</span>
    <span class="nwarn">${w.length ? `${w.length} caution${w.length > 1 ? 's' : ''}` : ''}</span></button>${open ? nameDetail(n, w) : ''}</li>`;
}
function nameDetail(n, w) {
  const e = R.log.find(x => x.t === n.t && !x.left), tr = trendOf(n.t);
  const why = n.lane === 'early' ? `Its price is up ${p1(n.r3, 0)} in three months. Before the past month, it was ${n.r12 >= 0 ? 'up' : 'down'} ${p1(n.r12, 0)} on the year, so the move is recent.` : `It is ${p1(1 - n.hi, 0)} below its 52-week high after a fairly calm climb, and ${n.r3 >= 0 ? 'up' : 'down'} ${p1(n.r3, 0)} in three months.`;
  return `<div class="open-body"><div><h3>Why it is here</h3><p>${why} Sales in the ${n.per ? n.per.replace(/(\d+)Q(\d)/, (_, y, q) => ['first', 'second', 'third', 'fourth'][q - 1] + ' quarter of ' + y) : 'latest quarter'} were ${usd(n.rev)}, up ${p1(n.g, 0)} from a year before.</p>
      ${n.insiders ? `<p>Insiders or large holders bought ${n.insiders.value >= 1e6 ? '$' + (n.insiders.value / 1e6).toFixed(1) + 'M' : '$' + Math.round(n.insiders.value / 1e3) + 'K'} of stock in the past 90 days (${n.insiders.people} ${n.insiders.people === 1 ? 'person or fund' : 'people or funds'}).</p>` : ''}
      ${tr.length ? `<p>Part of: ${list(tr.map(t => esc(t.name)))}.</p>` : ''}${n.nextEarnings ? `<p>Next earnings: about ${shortDate(n.nextEarnings)}.</p>` : ''}
      ${e ? `<p class="soft">On the list since ${shortDate(e.date)} at ${price(e.price)}${e.days ? `. Against the small-cap index since: ${pct(e.now)}` : ''}.</p>` : ''}</div>
    <div><h3>Cautions</h3>${w.length ? `<ul class="ev-list">${w.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p>None of the automatic checks raised one. That is not a clean bill of health.</p>'}</div>
    <div><h3>Read before deciding</h3><p><a href="#stock/${esc(n.t)}">Full page for ${esc(n.t)}</a></p>${n.filings?.length ? `<ul class="ev-list">${n.filings.map(f => `<li>${link(f.url, f.what)}<span class="soft">${esc(f.form)}, ${shortDate(f.date)}</span></li>`).join('')}</ul>` : ''}${more('Headlines this week', (n.news || []).map(x => [link(x.url, x.title), `${esc(x.source)}, ${ago(x.at)}`]), !n.filings?.length)}
      ${n.news?.length || n.filings?.length ? '' : '<p>No recent filings or headlines found.</p>'}</div></div>`;
}
function record() {
  const done = ['early', 'steady'].map(l => [l, R.log.filter(e => e.lane === l)]), first = R.log.map(e => e.date).sort()[0];
  const line = ([l, es]) => { const m3 = es.filter(e => e.m3 != null), m6 = es.filter(e => e.m6 != null), f = (a, k) => `${a.filter(e => e[k] > 0).length} of ${a.length} beat the index, middle result ${pct(median(a.map(e => e[k])))}`;
    return `<li><b>${l === 'early' ? 'Just starting' : 'Steady climbers'}:</b> ${es.length} picks so far. ${m6.length ? `After six months, ${f(m6, 'm6')}. ` : ''}${m3.length ? `After three months, ${f(m3, 'm3')}.` : `First three-month results come around ${monthYear(new Date(+utc(first) + 92 * DAY).toISOString())}.`}</li>`; };
  return `<section class="terms-ok"><h2>Can you trust this?</h2><p>Only as a place to start looking. About half of the picks lagged the index in testing. The edge was getting as many big winners as the hottest stocks with far fewer big losers.</p>
    <div class="scroll"><table class="tested"><thead><tr><th>Six months later, against the small-cap index</th><th>Average</th><th>Beat it</th><th>Ahead by 50 points or more</th><th>Behind by 40 points or more</th></tr></thead><tbody>${TESTED.map((r, i) => `<tr class="${i < 2 ? 'ours' : ''}"><td>${r[0]}</td><td>${pct(r[1] / 100)}</td><td>${r[2]}%</td><td>${r[3]}%</td><td>${r[4]}%</td></tr>`).join('')}</tbody></table></div>
    <p class="soft sm">Tested on innovation-sector companies worth $100M to $5B, January 2023 to June 2026. Companies that went bankrupt or were bought are missing from the data, so real results would likely be worse. A few strong picks drive the averages, and the gaps are small enough that some could be luck.</p>
    <h3>Live record since ${first ? shortDate(first) : 'today'}</h3><p>Every pick is logged the day it joins and stays in the record after it leaves the list.</p><ul class="rec">${done.map(line).join('')}</ul></section>`;
}
function radarView() {
  if (!R) return '<p class="lead">The radar has not run yet. It updates after the market closes each weekday.</p>';
  const L = l => R.names.filter(n => n.lane === l), sec = (l, h, d) => `<section class="terms-ok"><h2>${h}</h2><p class="soft">${d}</p><ul class="nms">${L(l).map(nameRow).join('') || '<li class="soft">None today.</li>'}</ul></section>`;
  const old = daysTo(R.priceDate) < -5;
  return `<p class="lead">${radarLead()}</p><p class="${old ? 'warn' : 'soft'} asof">Prices from ${shortDate(R.priceDate)}. ${old ? 'The radar job may have stopped, so check the Actions tab on GitHub.' : 'Updates after the market closes each weekday.'} About half of the picks lagged the market in testing, so use this as a place to start, not a buy list.</p>
    <main class="radar"><div class="sheet"><section class="terms-ok"><h2>Trends behind the lists</h2><p class="soft">Claude reads what each company does and looks for what connects them. The driver is its interpretation, not a fact.</p>${trendRows()}</section></div>
    ${sec('early', 'Just starting', 'Sales up at least 20%. Strong for three months, but not over the past year, so the market may only now be noticing.')}${sec('steady', 'Steady climbers', 'Sales up at least 20%, near their highs, rising calmly in an industry that is rising too.')}
    <div class="rsplit">${groupChart()}${record()}</div></main>`;
}
