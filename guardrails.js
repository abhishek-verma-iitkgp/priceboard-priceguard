
// ---- PriceGuard: guardrailed pricing decisions on top of Priceboard ----
// A cheaper listing is not automatically a cheaper offer. Questionable
// matches, missing prices and conflicting own prices never drive a change.
const pgDefaultRules = { maxDiscount: 12, minMargin: 8, budget: 25000, costPct: 70, parity: 5 };
function pgRules() {
  try { return { ...pgDefaultRules, ...JSON.parse(localStorage.getItem('priceguard.rules.v1') || '{}') }; }
  catch { return { ...pgDefaultRules }; }
}
function pgApprovals() {
  try { return JSON.parse(localStorage.getItem('priceguard.approvals.v1') || '{}'); }
  catch { return {}; }
}
function pgDecisions() {
  const rules = pgRules();
  const groups = new Map();
  for (const x of visible) {
    const id = JSON.stringify([x.r.item, x.r.location, x.r.channel]);
    if (!groups.has(id)) groups.set(id, { item: x.r.item, cat: x.r.cat, location: x.r.location,
      channel: x.r.channel, own: new Set(), offers: [], pending: [], volume: 1 });
    const g = groups.get(id);
    if (x.r.ours > 0) g.own.add(x.r.ours);
    g.volume = Math.max(g.volume, x.r.volume || 1);
    if (x.ok) g.offers.push(x); else if (x.pending) g.pending.push(x);
  }
  const decisions = [];
  for (const g of groups.values()) {
    const ownPrices = [...g.own].sort((a, b) => a - b);
    const best = g.offers.length ? g.offers.reduce((a, b) => (b.value < a.value ? b : a)) : null;
    const d = { ...g, ownPrices, best: best ? best.value : null,
      bestBrand: best ? best.r.brand : null, gap: null, action: '', reason: '', dailyCost: null };
    if (ownPrices.length > 1) {
      d.action = 'FIX_OWN_DATA';
      d.reason = 'Own price conflicts (' + ownPrices.map(p => ru(p)).join(' vs ') + ') — gap suppressed until corrected.';
    } else if (!best && g.pending.length) {
      d.action = 'REVIEW_MATCH';
      d.reason = g.pending.length + ' observation(s) need review (' +
        [...new Set(g.pending.flatMap(x => x.problems))].slice(0, 3).join(', ') + '). No automated change.';
    } else if (!best) {
      d.action = 'NO_DATA';
      d.reason = 'No comparable competitor price — left blank, never treated as zero.';
    } else {
      d.gap = +(ownPrices[0] - best.value).toFixed(2);
      if (d.gap <= 0) {
        d.action = 'HOLD';
        d.reason = 'Already at or below the lowest comparable offer (' + esc(best.r.brand) + ').';
      } else if ((Date.parse(B.when) - Date.parse(best.r.at)) / 86400000 > 90) {
        d.action = 'REVIEW_MATCH';
        d.reason = 'Lowest comparable offer is over 90 days old (' + String(best.r.at).slice(0, 10) +
          '). Real, but too stale to propose a price change — recheck before acting.';
      } else {
        const discount = 100 * d.gap / ownPrices[0];
        const assumedCost = ownPrices[0] * rules.costPct / 100;
        const margin = 100 * (best.value - assumedCost) / best.value;
        d.dailyCost = Math.round(d.gap * g.volume);
        const blocked = [];
        if (discount > rules.maxDiscount) blocked.push('discount ' + discount.toFixed(1) + '% exceeds cap ' + rules.maxDiscount + '%');
        if (margin < rules.minMargin) blocked.push('margin at target ' + margin.toFixed(1) + '% below floor ' + rules.minMargin + '% (assumed cost ' + rules.costPct + '% of current price)');
        d.action = blocked.length ? 'BLOCKED_BY_GUARDRAIL' : 'MATCH_PRICE';
        d.reason = blocked.length ? blocked.join('; ') + '.'
          : 'Like-for-like gap of ' + ru(d.gap) + ' vs ' + esc(best.r.brand) + '; within discount, margin and budget guardrails. Needs approval.';
        d.discount = +discount.toFixed(1); d.margin = +margin.toFixed(1);
      }
    }
    decisions.push(d);
  }
  // Allocate the daily budget to the largest gaps first; the rest are blocked, not dropped.
  let budgetLeft = rules.budget;
  const rank = { MATCH_PRICE: 0, BLOCKED_BY_GUARDRAIL: 1, REVIEW_MATCH: 2, FIX_OWN_DATA: 3, HOLD: 4, NO_DATA: 5 };
  decisions.sort((a, b) => rank[a.action] - rank[b.action] || (b.gap || 0) - (a.gap || 0));
  for (const d of decisions) {
    if (d.action !== 'MATCH_PRICE') continue;
    if (d.dailyCost > budgetLeft) {
      d.action = 'BLOCKED_BY_GUARDRAIL';
      d.reason = 'Daily cost ' + ru(d.dailyCost) + ' exceeds remaining category budget ' + ru(budgetLeft) + '.';
    } else budgetLeft -= d.dailyCost;
  }
  decisions.sort((a, b) => rank[a.action] - rank[b.action] || (b.gap || 0) - (a.gap || 0));
  // Neighbourhood parity: same item, own price drifting across locations.
  const byItem = new Map();
  for (const d of decisions) {
    if (!byItem.has(d.item)) byItem.set(d.item, new Map());
    if (d.ownPrices.length === 1) byItem.get(d.item).set(d.location, d.ownPrices[0]);
  }
  const parity = [];
  for (const [item, locs] of byItem) {
    const prices = [...locs.values()];
    if (prices.length > 1 && Math.min(...prices) > 0) {
      const spread = 100 * (Math.max(...prices) - Math.min(...prices)) / Math.min(...prices);
      if (spread > rules.parity) parity.push({ item, locs: Object.fromEntries(locs), spread: +spread.toFixed(1) });
    }
  }
  return { decisions, parity, budgetLeft, rules };
}
function guardrailsTop() {
  const { decisions, parity, budgetLeft, rules } = pgDecisions();
  window.__pgDecisions = decisions;
  const approvals = pgApprovals();
  const count = a => decisions.filter(d => d.action === a).length;
  const badge = a => '<span class="pg-badge pg-' + a + '">' + a.replaceAll('_', ' ') + '</span>';
  const rows = decisions.map((d, i) => {
    const key = [B.id, d.item, d.location, d.channel, d.best].join('|');
    const approved = approvals[key];
    const actionCell = d.action === 'MATCH_PRICE'
      ? (approved ? '<span class="pg-approved">Approved ✓</span>'
                  : btn('pg-approve', 'Approve', '', 'compact primary', 'data-num="' + i + '"'))
      : '';
    return '<tr><td><b>' + esc(d.item) + '</b><small>' + esc(d.cat) + ' · ' + esc(d.location) + ' · ' + esc(d.channel) + '</small></td>' +
      '<td>' + (d.ownPrices.map(p => ru(p)).join(' / ') || '—') + '</td>' +
      '<td>' + (d.best == null ? '—' : ru(d.best) + '<small>' + esc(d.bestBrand) + '</small>') + '</td>' +
      '<td>' + (d.gap == null ? '—' : delta(d.gap)) + '</td>' +
      '<td>' + badge(d.action) + '</td><td>' + esc(d.reason) + '</td><td>' + actionCell + '</td></tr>';
  }).join('');
  const parityHtml = parity.length
    ? '<ul>' + parity.map(p => '<li><b>' + esc(p.item) + '</b>: ' +
        Object.entries(p.locs).map(([l, v]) => esc(l) + ' ' + ru(v)).join(' · ') +
        ' — spread ' + p.spread + '% across locations</li>').join('') + '</ul>'
    : '<p>No neighbourhood parity drift above ' + rules.parity + '% in this snapshot.</p>';
  const field = (id, label, val, suffix) =>
    '<label class="pg-field">' + label + '<span><input id="' + id + '" type="number" min="0" step="any" value="' + val + '"> ' + suffix + '</span></label>';
  return '<section class="panel pg-panel"><div class="tabletitle row"><h2>PriceGuard decisions</h2>' +
    btn('pg-load-real', 'Load real INR prices', 'down', 'compact primary') + ' ' + btn('pg-export', 'Export decisions CSV', 'down', 'compact') + '</div>' +
    '<p>Guardrails decide what automation may propose. Questionable matches, missing prices and ' +
    'conflicting own data never drive a price change. Every MATCH still needs a human approval, recorded in the audit log.</p>' +
    '<div class="facts">' +
    dataPair('Match price', num(count('MATCH_PRICE'))) +
    dataPair('Blocked by guardrail', num(count('BLOCKED_BY_GUARDRAIL'))) +
    dataPair('Needs review', num(count('REVIEW_MATCH') + count('FIX_OWN_DATA'))) +
    dataPair('Budget left today', ru(budgetLeft)) + '</div>' +
    '<div class="pg-rules">' +
    field('pgMaxDiscount', 'Max discount', rules.maxDiscount, '%') +
    field('pgMinMargin', 'Margin floor', rules.minMargin, '%') +
    field('pgBudget', 'Daily budget cap', rules.budget, '') +
    field('pgCostPct', 'Assumed cost', rules.costPct, '% of price') +
    field('pgParity', 'Parity tolerance', rules.parity, '%') +
    btn('pg-rules', 'Apply rules', '', 'compact primary') + '</div>' +
    '<div class="scroll"><table><thead><tr><th>Item</th><th>Our price</th><th>Lowest comparable</th>' +
    '<th>Gap</th><th>Decision</th><th>Why</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<h3>Neighbourhood parity</h3>' + parityHtml +
    '<p class="footnote">Approvals recorded: ' + Object.keys(approvals).length +
    '. Margin uses the assumed-cost setting above until real cost data is imported.</p></section>';
}
function pgApplyRules() {
  const read = (id, fallback) => { const v = parseFloat($('#' + id).value); return Number.isFinite(v) && v >= 0 ? v : fallback; };
  const rules = { maxDiscount: read('pgMaxDiscount', 12), minMargin: read('pgMinMargin', 8),
    budget: read('pgBudget', 25000), costPct: read('pgCostPct', 70), parity: read('pgParity', 5) };
  localStorage.setItem('priceguard.rules.v1', JSON.stringify(rules));
  render();
  toast('PriceGuard rules updated.');
}
function pgApprove(i) {
  const d = (window.__pgDecisions || [])[i];
  if (!d || d.action !== 'MATCH_PRICE') return;
  const approvals = pgApprovals();
  const key = [B.id, d.item, d.location, d.channel, d.best].join('|');
  approvals[key] = { item: d.item, location: d.location, from: d.ownPrices[0], to: d.best,
    dailyCost: d.dailyCost, snapshot: B.id, approvedAt: new Date().toISOString() };
  localStorage.setItem('priceguard.approvals.v1', JSON.stringify(approvals));
  render();
  toast('Approved: ' + d.item + ' → ' + ru(d.best) + '. Recorded in the PriceGuard audit log.');
}
function pgExport() {
  const { decisions } = pgDecisions();
  const csv = 'item,category,location,channel,own_price,lowest_comparable,competitor,gap,decision,reason,daily_cost\n' +
    decisions.map(d => [d.item, d.cat, d.location, d.channel, d.ownPrices.join('/'), d.best ?? '',
      d.bestBrand ?? '', d.gap ?? '', d.action, '"' + d.reason.replaceAll('"', '""') + '"', d.dailyCost ?? ''].join(',')).join('\n');
  download('PriceGuard-decisions.csv', csv);
}

// ---- One-click real-data import: Open Prices (Open Food Facts), INR ----
// Real crowdsourced shelf/receipt prices, ODbL licence with attribution.
// your_price = median observed market price per barcode (benchmark).
function pgTransformReal(items) {
  const byCode = new Map();
  for (const it of items) {
    const code = it.product && it.product.code;
    if (code && it.price > 0) {
      if (!byCode.has(code)) byCode.set(code, []);
      byCode.get(code).push(it.price);
    }
  }
  const median = xs => { const s = [...xs].sort((a, b) => a - b);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
  const rows = [];
  let skipped = 0;
  for (const it of items) {
    const p = it.product || {}, loc = it.location || {};
    const name = (p.product_name || '').trim();
    if (!name || !(it.price > 0) || !p.code) { skipped++; continue; }
    const item = (name + ' ' + (p.quantity || '')).trim();
    const store = loc.osm_brand || loc.osm_name || 'Unknown store';
    const cats = (p.categories_tags || []).filter(c => c.startsWith('en:'));
    rows.push({
      item, product: item, brand: store, outlet: store,
      location: loc.osm_address_city || loc.osm_address_country || 'India',
      channel: 'Offline', cat: cats.length ? cats[cats.length - 1].slice(3).replaceAll('-', ' ') : 'Grocery',
      ours: median(byCode.get(p.code)), comp: it.price,
      mrp: it.price_without_discount || null,
      at: (it.date || '') + 'T12:00', stock: true,
      source: 'open-prices', barcode: p.code
    });
  }
  return { rows, skipped, products: byCode.size };
}
async function pgLoadReal() {
  try {
    toast('Fetching real INR prices from Open Prices (Open Food Facts)…', 8000);
    const items = [];
    let page = 1, pages = 1;
    while (page <= pages) {
      const res = await fetch('https://prices.openfoodfacts.org/api/v1/prices?size=100&page=' +
        page + '&currency=INR&order_by=-date');
      if (!res.ok) throw Error('Open Prices API returned ' + res.status);
      const data = await res.json();
      pages = data.pages;
      items.push(...data.items);
      toast('Fetched page ' + page + ' of ' + pages + ' (' + items.length + ' real observations)…', 8000);
      page++;
    }
    const { rows, skipped, products } = pgTransformReal(items);
    if (!rows.length) throw Error('No usable INR observations returned.');
    const batch = {
      id: uid(), mode: 'file', currency: 'INR',
      vendor: 'Open Prices (Open Food Facts) · INR',
      file: 'open-prices-inr-live', when: clock(),
      expected: null, ...dedupe(rows)
    };
    add(batch);
    navigate('guardrails', true);
    toast(rows.length + ' real price observations loaded across ' + products +
      ' products (' + skipped + ' skipped: no name/price). Benchmark = median market price. Source: Open Food Facts, ODbL.', 9000);
  } catch (e) {
    toast('Real-data import failed: ' + e.message + ' — check connection and try again.', 9000);
  }
}
