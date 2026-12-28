'use strict';
// Plain-language meanings. Each entry: what to match in the page text, the name shown, the meaning, the group it is listed under.
const TERMS = [
  [/options (?:price in|put|imply)|options pric\w+/i, 'Options pricing', 'What traders pay for bets on a stock shows how far they expect it to move, up or down. It says nothing about direction.', 'Prices and markets'],
  [/usual (?:daily )?(?:swing|move)/i, 'Usual swing', 'How far a stock normally moves, based on the past month. If options expect much more than this, traders are paying extra for an event.', 'Prices and markets'],
  [/versus group|with its group|on (?:its|their) own/i, 'Moving with its group', 'If all the similar companies fall together, the cause is usually the market or the sector. A stock that moves alone usually has its own news.', 'Prices and markets'],
  [/small-cap index|\bIWM\b/i, 'Small-cap index', 'The average of about 2,000 small US companies, tracked here by the fund IWM. It is the fair yardstick for a small stock.', 'Prices and markets'],
  [/price to sales|\bprice-to-sales\b/i, 'Price to sales', 'Company value divided by a year of sales. At 2x you pay $2 for each $1 of yearly sales. Very high numbers mean a lot of growth is already expected.', 'Prices and markets'],
  [/company value|market (?:value|cap)/i, 'Company value', 'Share price times the number of shares, also called market cap. Roughly: small cap is under $2 billion, mid cap is $2 to $10 billion.', 'Prices and markets'],
  [/penny stock|under \$5\b/i, 'Penny stock', 'A stock under $5. Low prices make big swings easy, and these stocks are the most common targets of pump-and-dump schemes.', 'Prices and markets'],
  [/pump-and-dump/i, 'Pump and dump', 'People quietly buy a tiny stock, hype it so the price jumps, then sell to everyone who followed. The price then collapses.', 'Prices and markets'],
  [/52-week (?:range|high)/i, '52-week range', 'The lowest and highest price over the past year. Stocks near the high have few recent buyers sitting on losses.', 'Prices and markets'],
  [/cash lasts|cash used in a year|\brunway\b/i, 'Cash lasts', 'How long until the money runs out at the current pace of spending. Companies usually raise more well before that, often by selling new shares.', 'Money and shares'],
  [/cash as share of value/i, 'Cash as share of value', 'Cash and investments divided by company value. Near or above 100% means investors value the actual business at almost nothing.', 'Money and shares'],
  [/new shares|share count|\bdilut\w+/i, 'New shares (dilution)', 'When a company creates shares, each existing share owns a smaller slice. It raises money but often pushes the price down.', 'Money and shares'],
  [/securities registered for sale|registered to sell securities|\bS-3(?:ASR)?\b/i, 'Registered for sale (S-3)', 'Paperwork that lets shares be sold later. It is permission, not a sale.', 'Money and shares'],
  [/offering details|\b424B5\b/i, 'Offering details (424B5)', 'The filing made when a company is actually selling shares or debt. Check the price and the amount.', 'Money and shares'],
  [/registered shares to resell|\bresale\b|\b424B7\b/i, 'Resale', 'An existing holder, not the company, gets permission to sell its shares. More supply can weigh on the price.', 'Money and shares'],
  [/\bwarrants?\b/i, 'Warrant', 'A right to buy shares later at a set price. If used, it creates new shares.', 'Money and shares'],
  [/insiders? (?:bought|buying)/i, 'Insider buying', 'Executives, directors or big holders buying with their own money on the open market. They sell for many reasons, but usually buy for one.', 'Money and shares'],
  [/\b8-K(?:\/A)?\b/, '8-K', 'A filing a company must make when something important happens, such as results, a deal or a new executive.', 'Company filings'],
  [/\b10-Q\b|\b10-K\b/, '10-Q and 10-K', 'The full quarterly (10-Q) and yearly (10-K) reports, with financial statements.', 'Company filings'],
  [/\bBLA\b|FDA filing/, 'FDA filing (BLA)', 'The application asking the FDA to approve a biological drug, which includes gene therapies.', 'Drug development'],
  [/\bPDUFA\b|FDA decision/, 'FDA decision date (PDUFA)', 'The deadline for the FDA to approve or reject a drug. It can come early, and it is sometimes extended.', 'Drug development'],
  [/priority review/i, 'Priority review', 'A faster FDA review, about 6 months in place of 10, for drugs that could be a big improvement.', 'Drug development'],
  [/complete response letter|\bCRL\b/i, 'Complete response letter', 'The FDA saying no for now, with the reasons. The company can fix the problems and try again.', 'Drug development'],
  [/accelerated approval|accelerated path/i, 'Accelerated approval', 'Approval based on an early sign that a drug works, such as a blood test, with proof of the full benefit due later.', 'Drug development'],
  [/\bbiomarker\b/i, 'Biomarker', 'Something measurable, like a protein in the blood, that hints whether a drug is working.', 'Drug development'],
  [/phase (?:1|2|3|I{1,3})\b/i, 'Phase 1, 2 and 3', 'The stages of human testing. Phase 1 checks safety in a few people, phase 2 looks for a benefit, phase 3 proves it in many.', 'Drug development'],
  [/\bpivotal\b/i, 'Pivotal trial', 'The trial a company plans to use as its main proof for approval.', 'Drug development'],
  [/\btop-?line\b/i, 'Topline results', 'The first headline numbers from a trial, released before the full data.', 'Drug development'],
  [/in vivo/i, 'In vivo', 'Editing genes inside the body with an infusion. The older way removes cells, edits them in a lab and puts them back.', 'Gene editing'],
  [/\bCRISPR\b(?! Therapeutics)/, 'CRISPR', 'A tool that cuts DNA at a chosen spot, used to switch off or repair a gene.', 'Gene editing'],
  [/base editing/i, 'Base editing', 'Changing a single letter of DNA without cutting through both strands, which may be gentler.', 'Gene editing'],
  [/\bHAE\b/, 'HAE', 'Hereditary angioedema: a rare inherited disease that causes sudden, sometimes dangerous swelling.', 'Gene editing'],
  [/\bPKU\b/, 'PKU', 'Phenylketonuria: an inherited disease where the body cannot break down part of the protein in food.', 'Gene editing'],
  [/\bAATD\b|BEAM-302/, 'BEAM-302 (AATD)', 'Beam’s drug for alpha-1 antitrypsin deficiency, an inherited disease that damages the lungs and liver.', 'Gene editing'],
  [/risto-cel/i, 'Risto-cel', 'Beam’s one-time treatment for sickle cell disease, made by editing a patient’s own blood stem cells.', 'Gene editing'],
  [/lonvo-z/i, 'Lonvo-z', 'Intellia’s one-time gene-editing infusion for HAE.', 'Gene editing'],
  [/\bCasgevy\b/i, 'Casgevy', 'The first approved CRISPR treatment, for sickle cell disease and beta thalassemia. Vertex sells it and CRISPR Therapeutics gets 40% of the profits.', 'Gene editing'],
  [/\bqubits?\b/i, 'Qubit', 'The basic unit of a quantum computer. More is better only if the error rate is low, so a big count alone proves little.', 'Quantum'],
  [/logical.qubits?/i, 'Logical qubit', 'Many error-prone qubits working together as one reliable qubit. This is the number that matters for useful work.', 'Quantum'],
  [/error.correct\w+/i, 'Error correction', 'Spotting and fixing the mistakes qubits constantly make. It is the main hurdle before quantum computers become useful.', 'Quantum'],
  [/fault.tolerant/i, 'Fault-tolerant', 'A quantum computer that corrects its own errors well enough to run long, useful calculations.', 'Quantum'],
  [/\bdelta\b/i, 'Delta', 'How much the option gains when the stock rises $1. A delta of 0.40 means about 40 cents a share, or $40 a contract. It is also a rough guide to the odds of finishing in the money.', 'Options'],
  [/\btheta\b|time decay/i, 'Theta (time decay)', 'What the option loses each day if nothing else changes. It speeds up as expiration gets close. Buyers pay it, sellers collect it.', 'Options'],
  [/\bvega\b/i, 'Vega', 'How much the option gains when implied volatility rises one point. It is why an option can fall even when you were right about the direction.', 'Options'],
  [/\bgamma\b/i, 'Gamma', 'How fast delta changes as the stock moves. High gamma means the option’s value can swing quickly, mostly near expiration.', 'Options'],
  [/\brho\b/i, 'Rho', 'Sensitivity to interest rates. It matters little unless the option has a year or more left.', 'Options'],
  [/implied volatility|\(IV\)/i, 'Implied volatility (IV)', 'The size of the yearly swings an option’s price assumes. High IV makes options expensive. It often drops sharply right after big news, which is called IV crush.', 'Options'],
  [/\bbreakeven\b/i, 'Breakeven', 'The stock price at expiration where you neither gain nor lose, after counting what you paid.', 'Options'],
  [/\bstrike\b/i, 'Strike', 'The price at which the option lets you buy (call) or sell (put) the stock.', 'Options'],
  [/bid and ask/i, 'Bid and ask', 'The bid is what buyers offer, the ask is what sellers want. You usually buy near the ask and sell near the bid, so a wide gap is a hidden cost.', 'Options'],
  [/open contracts|contracts are open|open interest/i, 'Open interest', 'How many contracts exist at a strike. More means it is easier to get in and out at a fair price.', 'Options'],
  [/\bassigned\b/i, 'Assignment', 'When you have sold an option and the buyer uses it, so you must deliver or buy the shares.', 'Options'],
  [/in.the.money/i, 'In the money', 'The option would be worth something if it expired now: the stock is above a call’s strike or below a put’s.', 'Options'],
  [/\bspreads?\b/i, 'Spread', 'Buying one option and selling another at the same time. The one you sell pays for part of the one you buy, in exchange for a cap on your gain.', 'Options'],
  [/\bvertical\b/i, 'Vertical', 'Schwab’s name for a spread with two options of the same type and expiration, at different strikes.', 'Options'],
  [/between your strikes/i, 'Pin risk', 'If the stock closes between the two strikes, one option turns into shares and the other expires. You can end up with 100 shares over the weekend that you did not plan on.', 'Options'],
  [/just starting/i, 'Just starting (radar list)', 'Sales up at least 20%, strong over the past three months, but not over the past year. The market may only now be noticing.', 'Radar'],
  [/steady climbers?/i, 'Steady climbers (radar list)', 'Sales up at least 20%, near the 52-week high, with a calm rise and an industry that is climbing too.', 'Radar'],
  [/\banalysts?\b/i, 'Analysts', 'The number of professional analysts covering the company. Few or none means the company is not widely followed yet.', 'Radar'],
  [/200-day average/i, '200-day average', 'The average price over the past 200 trading days. A stock above it is in a long-term uptrend.', 'Radar'],
];
// Mark the first use of each term in a section, so a click explains it in place.
function annotate(root) {
  for (const box of root.querySelectorAll('.open-body > div, .news, .brief, .terms-ok')) {
    const seen = new Set();
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('a, button, summary, svg, h2, h3, .term') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
    for (let node of nodes) {
      for (;;) {
        let best = null;
        TERMS.forEach(([rx], i) => { if (seen.has(i)) return; const m = rx.exec(node.data); if (m && (!best || m.index < best.at)) best = { i, at: m.index, len: m[0].length }; });
        if (!best) break;
        seen.add(best.i);
        const hit = node.splitText(best.at), rest = hit.splitText(best.len), b = document.createElement('button');
        b.className = 'term'; b.type = 'button'; b.dataset.term = best.i; b.textContent = hit.data; hit.replaceWith(b); node = rest;
      }
    }
  }
}
function openTerms() {
  const by = {}; for (const t of TERMS) (by[t[3]] ||= []).push(t);
  const g = $('#dlg'); g.className = 'wide';
  g.innerHTML = `<div class="dlg-head"><h2>Terms</h2><button data-close>Close</button></div><p class="soft">Underlined words on the page explain themselves when you click them. Here is the full list.</p>
    ${Object.entries(by).map(([k, v]) => `<h3>${esc(k)}</h3><dl>${v.map(t => `<div><dt>${esc(t[1])}</dt><dd>${esc(t[2])}</dd></div>`).join('')}</dl>`).join('')}`;
  g.showModal(); g.scrollTop = 0;
}
(() => {
  let tip = null; const hide = () => { tip?.remove(); tip = null; };
  document.addEventListener('click', e => {
    const b = e.target.closest?.('.term'), was = tip?.dataset.for; hide();
    if (!b || was === b.dataset.term) return;
    e.stopPropagation(); const t = TERMS[b.dataset.term], r = b.getBoundingClientRect(), w = Math.min(320, innerWidth - 24);
    tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'status'); tip.dataset.for = b.dataset.term; tip.innerHTML = `<b>${esc(t[1])}</b><p>${esc(t[2])}</p>`;
    tip.style.width = w + 'px'; tip.style.left = Math.max(12, Math.min(r.left, innerWidth - w - 12)) + scrollX + 'px'; document.body.append(tip);
    tip.style.top = (r.bottom + tip.offsetHeight + 12 > innerHeight ? r.top - tip.offsetHeight - 8 : r.bottom + 8) + scrollY + 'px';
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); }); addEventListener('hashchange', hide);
})();
