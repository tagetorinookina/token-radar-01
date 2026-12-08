'use strict';
/* Token Launch Radar — renders window.RADAR (written by main.ts as data.js).
   Views: board (filterable table), ranking (top 20), stats (per-category
   aggregates and the measured multiples), trading (already-tokenised, set
   aside unranked), and a per-protocol detail view. Hash-routed throughout. */

const R = window.RADAR;
const view = document.getElementById('view');
const MAX_IMPLIED = R.rows.length ? R.rows[0].implied_value_usd : 1;
const PRICED_PEERS = R.multiples.reduce((s, m) => s + m.peers, 0);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function money(n) {
  if (n === null || n === undefined) return '—';
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + Math.round(n);
}
const mult = (x) => '×' + (x >= 10 ? x.toFixed(2) : x.toFixed(3));
const pct = (x) => (x === null ? '—' : (x >= 0 ? '+' : '') + x.toFixed(1) + '%');
const pctCls = (x) => (x === null ? '' : x >= 0 ? 'up' : 'down');
const star = (r) => (r.watchlist ? ' <span class="star" title="On the snapshot watchlist">★</span>' : '');

function stripHTML() {
  const cov = R.rows.filter((r) => r.watchlist).length;
  return `<section class="strip">
    <div class="stat"><div class="k">Board rows</div><div class="v">${R.board_size}</div><div class="s">pre-token, ranked</div></div>
    <div class="stat"><div class="k">Watchlist coverage</div><div class="v"><em>${cov}/${R.watchlist_size}</em></div><div class="s">every watchlist protocol ranked</div></div>
    <div class="stat"><div class="k">TVL tracked</div><div class="v">${money(R.total_tvl_usd)}</div><div class="s">across the board</div></div>
    <div class="stat"><div class="k">Aggregate implied</div><div class="v">${money(R.total_implied_usd)}</div><div class="s">if every board protocol launched</div></div>
    <div class="stat"><div class="k">Median implied</div><div class="v">${money(R.median_implied_usd)}</div><div class="s">the board's middle row</div></div>
  </section>`;
}

function methodHTML() {
  const rows = R.multiples
    .map((m) => `<tr><td>${esc(m.category)}</td><td>${mult(m.multiple)}</td><td>${m.peers}${m.fallback ? ' (global used)' : ''}</td></tr>`)
    .join('');
  return `<details class="method"><summary>How the implied value is made</summary>
  <div class="method-body">
    <p><b>implied = TVL × category multiple × momentum × track record × footprint.</b>
    The category multiple is the winsorised median market-cap/TVL of the snapshot's own token-bearing
    protocols in the same category, measured fresh on every run — never a hardcoded list of names.
    A category with fewer than three priced peers uses the global median, ${mult(R.global_multiple)}
    across ${PRICED_PEERS} priced protocols. Momentum maps the seven-day TVL change to 0.70–1.75.
    Track record rises on a log curve from 0.85 to 1.00 over five tracked years. Footprint adds 5%
    per extra chain, capped at six chains. Protocols whose token already trades are set aside,
    unranked, under Already trading.</p>
    <table><tr><th>Category</th><th>Multiple</th><th>Priced peers</th></tr>${rows}
    <tr><td>Global fallback</td><td>${mult(R.global_multiple)}</td><td>${PRICED_PEERS}</td></tr></table>
  </div></details>`;
}

const SORTS = [
  ['rank', 'Rank'], ['implied', 'Implied value'], ['tvl', 'TVL'],
  ['ch7', '7d change'], ['age', 'Track record'], ['cost', 'Farm setup cost'],
];

function boardHTML(params) {
  const q = (params.get('q') || '').toLowerCase();
  const cat = params.get('cat') || '';
  const chain = params.get('chain') || '';
  const wl = params.get('wl') === '1';
  const sort = params.get('sort') || 'rank';
  let rows = R.rows.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || (r.category || '').toLowerCase().includes(q) || r.slug.includes(q)) &&
    (!cat || (r.category || '(none)') === cat) &&
    (!chain || r.chains.includes(chain)) &&
    (!wl || r.watchlist));
  const by = {
    rank: (a, b) => a.rank - b.rank,
    implied: (a, b) => b.implied_value_usd - a.implied_value_usd,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    ch7: (a, b) => (b.change_7d ?? -1e9) - (a.change_7d ?? -1e9),
    age: (a, b) => (b.age_years ?? -1) - (a.age_years ?? -1),
    cost: (a, b) => a.plan.setup_usd - b.plan.setup_usd,
  };
  rows = rows.sort(by[sort] || by.rank);
  const cats = [...new Set(R.rows.map((r) => r.category || '(none)'))].sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  const opt = (v, cur, label) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label || v)}</option>`;
  const body = rows.map((r) => `<tr tabindex="0" data-slug="${esc(r.slug)}">
    <td class="rank">${r.rank}</td>
    <td class="l name">${esc(r.name)}${star(r)}<span class="cat">${esc(r.category || 'Uncategorised')} · ${r.chains.length} chain${r.chains.length === 1 ? '' : 's'}</span></td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num ${pctCls(r.change_7d)}">${pct(r.change_7d)}</td>
    <td class="implied">${money(r.implied_value_usd)}<span class="bar" style="width:${Math.max(2, (r.implied_value_usd / MAX_IMPLIED) * 100).toFixed(1)}%"></span></td>
    <td class="num">${r.age_years === null ? '—' : r.age_years.toFixed(1) + 'y'}</td>
  </tr>`).join('');
  return `${stripHTML()}
  <form class="controls" id="controls">
    <input type="search" name="q" placeholder="Search name or category…" value="${esc(params.get('q') || '')}" aria-label="Search">
    <select name="cat" aria-label="Category"><option value="">All categories</option>${cats.map((c) => opt(c, cat)).join('')}</select>
    <select name="chain" aria-label="Chain"><option value="">All chains</option>${chains.map((c) => opt(c, chain)).join('')}</select>
    <label class="toggle"><input type="checkbox" name="wl"${wl ? ' checked' : ''}> Watchlist only ★</label>
    <select name="sort" aria-label="Sort">${SORTS.map(([v, l]) => opt(v, sort, l)).join('')}</select>
    <span class="count">${rows.length} of ${R.board_size} protocols</span>
  </form>
  <table class="board"><thead><tr>
    <th class="rank">#</th><th class="l">Protocol</th><th>TVL</th><th>7d</th><th>Implied value</th><th>Tracked</th>
  </tr></thead><tbody>${body || '<tr><td colspan="6" class="l">No protocol matches those filters.</td></tr>'}</tbody></table>
  ${methodHTML()}`;
}

function rankingHTML() {
  const top = R.rows.slice(0, 20);
  const rows = top.map((r) => `<div class="rank-row${r.rank === 1 ? ' top' : ''}" tabindex="0" data-slug="${esc(r.slug)}">
    <div class="rank-no">${r.rank}</div>
    <div class="rank-main"><span class="nm">${esc(r.name)}${star(r)}</span>
      <span class="meta"> · ${esc(r.category || 'Uncategorised')} · TVL ${money(r.tvl_usd)} · <span class="${pctCls(r.change_7d)}">${pct(r.change_7d)} 7d</span></span>
      <span class="rank-bar"><i style="width:${Math.max(2, (r.implied_value_usd / MAX_IMPLIED) * 100).toFixed(1)}%"></i></span></div>
    <div class="rank-vals"><div class="iv">${money(r.implied_value_usd)}</div><div class="tv">implied value</div></div>
  </div>`).join('');
  return `${stripHTML()}<p class="note">The top 20 by implied value. Select any row for its model breakdown and farm plan.</p>${rows}`;
}

function statsHTML() {
  const maxTvl = Math.max(...R.aggregates.map((a) => a.tvl_usd));
  const maxImp = Math.max(...R.aggregates.map((a) => a.implied_usd));
  const blocks = R.aggregates.map((a) => `<section class="agg">
    <div class="agg-head"><span class="cn">${esc(a.category)}</span>
      <span class="mult">${mult(a.multiple)}</span>
      <span class="cnt">${a.count} protocols · multiple from ${a.peers} priced peer${a.peers === 1 ? '' : 's'}${a.fallback ? ' — too few, global median used' : ''}</span></div>
    <div class="agg-grid">
      <div class="agg-line"><span class="lab">TVL tracked</span><span class="agg-track"><i class="tvl" style="width:${(a.tvl_usd / maxTvl * 100).toFixed(1)}%"></i></span><span class="val">${money(a.tvl_usd)}</span></div>
      <div class="agg-line"><span class="lab">Implied total</span><span class="agg-track"><i class="imp" style="width:${(a.implied_usd / maxImp * 100).toFixed(1)}%"></i></span><span class="val">${money(a.implied_usd)}</span></div>
    </div></section>`).join('');
  return `<p class="note">Every figure below is aggregated from this snapshot alone: the board's protocols
  grouped by category, with the exact multiple the model applied and the number of priced peers it was
  measured from. A category with fewer than three priced peers is priced at the global median,
  ${mult(R.global_multiple)}, and says so.</p>${blocks}`;
}

function tradingHTML() {
  const body = R.trading.map((t) => `<tr>
    <td class="l name">${esc(t.name)}<span class="cat">${esc(t.category || 'Uncategorised')}</span></td>
    <td class="l">${esc(t.symbol || '—')}</td>
    <td class="num">${money(t.tvl_usd)}</td><td class="num">${money(t.mcap_usd)}</td></tr>`).join('');
  return `<p class="note">These ${R.trading_size} protocols already record a token in the snapshot, so the radar
  does not rank them; their market caps are the raw material the category multiples are measured from.</p>
  <table class="board"><thead><tr><th class="l">Protocol</th><th class="l">Symbol</th><th>TVL</th><th>Market cap</th></tr></thead>
  <tbody>${body}</tbody></table>`;
}

function factorRow(name, value, basis) {
  const w = Math.min(100, (value / 2) * 100).toFixed(1);
  return `<div class="factor"><span class="fname">${name}</span>
    <span class="fbar"><i style="width:${w}%"></i><span class="neutral"></span></span>
    <span class="fval">${mult(value)}</span><span class="fbasis">${basis}</span></div>`;
}

function detailHTML(slug) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) return boardHTML(new URLSearchParams());
  const f = r.factors;
  const catName = r.category || 'Uncategorised';
  const multBasis = f.multiple === R.global_multiple && (R.multiples.find((m) => m.category === catName)?.fallback ?? true)
    ? `Too few priced ${esc(catName)} peers to price the category alone, so the global median across ${PRICED_PEERS} priced protocols is used.`
    : `Winsorised median mcap/TVL of the priced ${esc(catName)} protocols in this snapshot.`;
  const momBasis = r.change_7d === null
    ? 'No seven-day change reported; momentum stays neutral at ×1.000.'
    : `Seven-day TVL change of ${pct(r.change_7d)} maps to 1 + change/100, clamped between ×0.70 and ×1.75.`;
  const trackBasis = r.age_years === null
    ? 'DefiLlama gives no listing date for this protocol; the 0.85 floor applies.'
    : `Tracked for ${r.age_years.toFixed(2)} years (since ${esc(r.listed_at)}) with no token recorded; the log curve reaches ×1.000 at five years.`;
  const footBasis = `${r.chains.length} chain${r.chains.length === 1 ? '' : 's'} (${r.chains.map(esc).join(', ')}); +5% per chain beyond the first, capped at six chains.`;
  const steps = r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('');
  return `<a class="back" href="#board">← Back to the board</a>
  <div class="detail-head"><h2>${esc(r.name)}${star(r)}</h2>
    <p class="sub">Rank #${r.rank} of ${R.board_size} · ${esc(catName)} · TVL ${money(r.tvl_usd)} ·
    <span class="${pctCls(r.change_7d)}">${pct(r.change_7d)} in 7 days</span> · implied value <b>${money(r.implied_value_usd)}</b></p>
    <div class="chips">${r.chains.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div></div>
  <section class="panel"><h3>Why this implied value</h3>
    <p class="formula">TVL <b>${money(r.tvl_usd)}</b> ${mult(f.multiple)} category <b>${mult(f.momentum)}</b> momentum
    <b>${mult(f.track)}</b> track record <b>${mult(f.footprint)}</b> footprint = <b>${money(r.implied_value_usd)}</b></p>
    ${factorRow('Category multiple', f.multiple, multBasis)}
    ${factorRow('Momentum', f.momentum, momBasis)}
    ${factorRow('Track record', f.track, trackBasis)}
    ${factorRow('Footprint', f.footprint, footBasis)}
  </section>
  <section class="panel"><h3>The farm plan</h3>
    <div class="plan-summary">
      <div class="stat"><div class="k">Setup cost</div><div class="v">$${r.plan.setup_usd.toLocaleString('en-US')}</div><div class="s">gas for the opening steps</div></div>
      <div class="stat"><div class="k">Upkeep</div><div class="v">${r.plan.weekly_minutes} min</div><div class="s">per week, every week</div></div>
      <div class="stat"><div class="k">Horizon</div><div class="v">${r.plan.horizon_weeks} weeks</div><div class="s">the run the plan assumes</div></div>
    </div>
    <ol class="steps">${steps}</ol>
  </section>`;
}

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  if (path.startsWith('p/')) return { view: 'detail', slug: decodeURIComponent(path.slice(2)) };
  if (path === 'ranking' || path === 'stats' || path === 'trading') return { view: path };
  return { view: 'board', params: new URLSearchParams(qs || '') };
}

function render() {
  const route = parseHash();
  document.querySelectorAll('#tabs a').forEach((a) => {
    a.classList.toggle('active', a.dataset.view === route.view || (route.view === 'detail' && a.dataset.view === 'board'));
  });
  view.innerHTML =
    route.view === 'detail' ? detailHTML(route.slug) :
    route.view === 'ranking' ? rankingHTML() :
    route.view === 'stats' ? statsHTML() :
    route.view === 'trading' ? tradingHTML() :
    boardHTML(route.params || new URLSearchParams());
  view.querySelectorAll('[data-slug]').forEach((node) => {
    const go = () => { location.hash = '#p/' + encodeURIComponent(node.dataset.slug); };
    node.addEventListener('click', go);
    node.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
  const form = document.getElementById('controls');
  if (form) {
    form.addEventListener('change', () => {
      const fd = new FormData(form);
      const p = new URLSearchParams();
      const q = (fd.get('q') || '').toString().trim();
      if (q) p.set('q', q);
      if (fd.get('cat')) p.set('cat', fd.get('cat').toString());
      if (fd.get('chain')) p.set('chain', fd.get('chain').toString());
      if (fd.get('wl')) p.set('wl', '1');
      if (fd.get('sort') && fd.get('sort') !== 'rank') p.set('sort', fd.get('sort').toString());
      const target = '#board' + (p.toString() ? '?' + p.toString() : '');
      if (location.hash === target) render(); else location.hash = target;
    });
    form.addEventListener('submit', (e) => e.preventDefault());
  }
  window.scrollTo(0, 0);
}

document.getElementById('snapshot-note').textContent =
  `Snapshot as of ${R.as_of} · ${R.protocol_count} protocols · watchlist floor ${money(R.floor_usd)}`;
window.addEventListener('hashchange', render);
render();
