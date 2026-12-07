'use strict';
/* Token Radar dashboard. All data arrives in ../data.js as window.RADAR_DATA,
   written by main.ts from the sealed snapshot. No network, no framework. */
const DATA = window.RADAR_DATA;
const rows = DATA.rows;
const bySlug = new Map(rows.map((r) => [r.slug, r]));

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function fmtMoney(n) {
  if (n === null || n === undefined) return '—';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}
function fmtFull(n) {
  if (n === null || n === undefined) return '—';
  return `$${Math.round(n).toLocaleString('en-US')}`;
}
function fmtPct(n) {
  if (n === null || n === undefined) return '<span class="flat">n/a</span>';
  const cls = n > 0.05 ? 'pos' : n < -0.05 ? 'neg' : 'flat';
  return `<span class="${cls}">${n > 0 ? '+' : ''}${n.toFixed(1)}%</span>`;
}
function fmtX(n) { return `×${n.toFixed(3)}`; }
function ageText(days) {
  if (days === null || days === undefined) return 'not in record';
  if (days < 60) return `${days} days`;
  if (days < 730) return `${(days / 30.44).toFixed(1)} months`;
  return `${(days / 365.25).toFixed(1)} years`;
}

/* ---------------------------------------------------------- header + method */
function renderChips() {
  const s = DATA.stats;
  const chip = (label, value, hot) => `<span class="chip${hot ? ' hot' : ''}">${label} <b>${value}</b></span>`;
  $('chips').innerHTML = [
    chip('Snapshot', s.as_of),
    chip('Protocols scanned', s.protocols_scanned),
    chip('Pre-token ranked', s.pre_token_ranked, true),
    chip('Watchlist covered', `${s.watchlist_covered}/${s.watchlist_total}`, true),
    chip('Already trading', s.token_bearing),
    chip('Set aside as products', s.set_aside_products),
  ].join('');
}
function renderMultiples() {
  const s = DATA.stats;
  const head = '<tr><th>Category</th><th class="n">Token-bearing peers</th><th class="n">Median mcap / TVL</th></tr>';
  const body = s.multiples.slice(0, 14).map((m) =>
    `<tr><td>${esc(m.category)}</td><td class="n">${m.peers}</td><td class="n">${fmtX(m.median)}</td></tr>`).join('');
  const global = `<tr><td><b>All categories (fallback)</b></td><td class="n">${s.comparables}</td><td class="n">${fmtX(s.global_multiple)}</td></tr>`;
  $('multiples').innerHTML = head + body + global;
  $('method-note').textContent =
    `Multiples are measured from the ${s.comparables} protocols in this snapshot that record both a token and a market cap, each ratio winsorised to [0.02, 3.00] before the median. ` +
    `${s.set_aside_products} further protocols record no token but are wrapped, staked, bridged or versioned products of tokens that already trade — they are set aside with the traded set, not ranked.`;
}

/* ------------------------------------------------------------------- board */
const state = { q: '', cat: '', chain: '', sort: 'rank', wl: false };
function fillSelects() {
  const cats = [...new Set(rows.map((r) => r.category).filter(Boolean))].sort();
  $('cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option>${esc(c)}</option>`).join('');
  const chains = [...new Set(rows.flatMap((r) => r.chains))].sort();
  $('chain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => `<option>${esc(c)}</option>`).join('');
}
function visibleRows() {
  let out = rows.filter((r) => {
    if (state.wl && !r.watchlist) return false;
    if (state.cat && r.category !== state.cat) return false;
    if (state.chain && !r.chains.includes(state.chain)) return false;
    if (state.q) {
      const q = state.q.toLowerCase();
      if (!r.name.toLowerCase().includes(q) && !r.slug.includes(q)) return false;
    }
    return true;
  });
  const by = {
    rank: (a, b) => a.rank - b.rank,
    implied: (a, b) => b.implied_value_usd - a.implied_value_usd,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    change: (a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity),
    age: (a, b) => (b.factors.age_days ?? -1) - (a.factors.age_days ?? -1),
    cost: (a, b) => a.farm.total_cost_usd - b.farm.total_cost_usd,
  }[state.sort];
  out = [...out].sort(by);
  return out;
}
function renderBoard() {
  const list = visibleRows();
  $('count').textContent = `Showing ${list.length} of ${rows.length} ranked protocols. Click any row for its factor breakdown and full farm plan. ★ marks the snapshot's own watchlist.`;
  const maxRatio = Math.max(...rows.map((r) => r.implied_value_usd / r.tvl_usd), 0.01);
  const head = '<thead><tr><th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th class="n">TVL</th><th class="n">7d</th><th class="n">Implied value</th><th class="n">Farm setup</th></tr></thead>';
  const body = list.map((r) => {
    const chainText = r.chains.length <= 2 ? r.chains.join(', ') : `${r.chains.slice(0, 2).join(', ')} +${r.chains.length - 2}`;
    const ratio = r.implied_value_usd / r.tvl_usd;
    return `<tr data-slug="${esc(r.slug)}">
      <td class="rank">${r.rank}</td>
      <td><span class="pname">${esc(r.name)}</span>${r.watchlist ? '<span class="star">★ watchlist</span>' : ''}</td>
      <td class="cat">${esc(r.category ?? '—')}</td>
      <td class="chains">${esc(chainText)}</td>
      <td class="n">${fmtMoney(r.tvl_usd)}</td>
      <td class="n">${fmtPct(r.change_7d)}</td>
      <td class="n"><span class="implied">${fmtMoney(r.implied_value_usd)}</span><span class="ratiobar"><i style="width:${Math.max(4, Math.round((ratio / maxRatio) * 100))}%"></i></span></td>
      <td class="n cost">${fmtFull(r.farm.total_cost_usd)}</td>
    </tr>`;
  }).join('');
  $('board-table').innerHTML = head + `<tbody>${body}</tbody>`;
  for (const tr of $('board-table').querySelectorAll('tbody tr')) {
    tr.addEventListener('click', () => { location.hash = `#/p/${tr.dataset.slug}`; });
  }
}

/* ------------------------------------------------------------------ detail */
function renderDetail(slug) {
  const r = bySlug.get(slug);
  if (!r) { location.hash = '#/'; return; }
  const f = r.factors;
  const stat = (k, v) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  const factorRow = (name, mult, why) => `<tr><td>${name}</td><td class="n">${mult}</td><td class="why">${why}</td></tr>`;
  $('detail-panel').innerHTML = `
    <div class="detail-head">
      <div>
        <a class="back" href="#/">&larr; Back to the board</a>
        <h2>${esc(r.name)}${r.watchlist ? '<span class="star">★ watchlist</span>' : ''}</h2>
        <p class="sub">Radar rank #${r.rank} of ${rows.length} · ${esc(r.category ?? 'Uncategorised')} · ${esc(r.chains.join(', '))}</p>
      </div>
      <div class="big-implied"><div class="v">${fmtFull(r.implied_value_usd)}</div><div class="k">Implied launch value</div></div>
    </div>
    <div class="stat-grid">
      ${stat('TVL', fmtFull(r.tvl_usd))}
      ${stat('7-day TVL change', r.change_7d === null ? 'not reported' : `${r.change_7d > 0 ? '+' : ''}${r.change_7d.toFixed(1)}%`)}
      ${stat('Running without a token', ageText(f.age_days))}
      ${stat('First tracked', r.listed_at ?? 'not in record')}
      ${stat('Chains', `${f.chain_count}`)}
      ${stat('Implied / TVL', fmtX(r.implied_value_usd / r.tvl_usd))}
    </div>
    <h3 class="subhead">Where the implied value comes from</h3>
    <table class="factors-t">
      ${factorRow('TVL (base)', fmtFull(r.tvl_usd), 'The protocol\'s total value locked in the snapshot.')}
      ${factorRow(`Category multiple`, fmtX(f.multiple), esc(f.multiple_basis) + '.')}
      ${factorRow('Momentum', fmtX(f.momentum_factor), r.change_7d === null ? 'No seven-day change reported; scored neutral.' : `Seven-day TVL change of ${r.change_7d.toFixed(1)}%, mapped through 1 + change/200, clamped.`)}
      ${factorRow('Track record', fmtX(f.track_factor), `${ageText(f.age_days)} running with no token, on a log curve saturating near five years.`)}
      ${factorRow('Footprint', fmtX(f.footprint_factor), `${f.chain_count} chain${f.chain_count === 1 ? '' : 's'} in the snapshot; +5% per extra chain, capped at six.`)}
      <tr class="total"><td>Implied value</td><td class="n">${fmtFull(r.implied_value_usd)}</td><td class="why">The product of the base and the four factors, rounded to whole dollars.</td></tr>
    </table>
    <h3 class="subhead">The farm plan</h3>
    <div class="plan-meta">
      <span class="pill">Setup + first actions <b>${fmtFull(r.farm.total_cost_usd)}</b></span>
      <span class="pill">Upkeep <b>${r.farm.weekly_minutes} min/week</b></span>
      <span class="pill">Horizon <b>${esc(r.farm.horizon_weeks)} weeks</b></span>
      <span class="pill">Working position sized by TVL band</span>
    </div>
    <ol class="plan">
      ${r.farm.steps.map((s) => `<li>${esc(s.text)}</li>`).join('')}
    </ol>`;
  show('detail');
}

/* ----------------------------------------------------------------- trading */
function renderTrading() {
  const head = '<thead><tr><th>Protocol</th><th>Symbol</th><th>Category</th><th class="n">TVL</th><th class="n">Market cap</th></tr></thead>';
  const body = DATA.traded.map((t) => `<tr>
      <td><span class="pname">${esc(t.name)}</span></td>
      <td class="cat">${esc(t.symbol ?? '—')}</td>
      <td class="cat">${esc(t.category ?? '—')}</td>
      <td class="n">${fmtMoney(t.tvl_usd)}</td>
      <td class="n">${t.mcap_usd ? fmtMoney(t.mcap_usd) : '—'}</td>
    </tr>`).join('');
  $('trading-table').innerHTML = head + `<tbody>${body}</tbody>`;
}

/* ------------------------------------------------------------------ router */
function show(which) {
  $('board-panel').hidden = which !== 'board';
  $('method').hidden = which === 'detail';
  $('trading-panel').hidden = which !== 'trading';
  $('detail-panel').hidden = which !== 'detail';
  $('tab-board').classList.toggle('active', which === 'board');
  $('tab-trading').classList.toggle('active', which === 'trading');
  if (which !== 'detail') window.scrollTo(0, 0);
}
function route() {
  const hash = location.hash || '#/';
  const [path, query] = hash.slice(1).split('?');
  if (path.startsWith('/p/')) { renderDetail(decodeURIComponent(path.slice(3))); return; }
  if (path === '/trading') { show('trading'); return; }
  if (query) {
    const params = new URLSearchParams(query);
    if (params.has('cat')) { state.cat = params.get('cat'); $('cat').value = state.cat; }
    if (params.has('chain')) { state.chain = params.get('chain'); $('chain').value = state.chain; }
    if (params.has('sort')) { state.sort = params.get('sort'); $('sort').value = state.sort; }
    if (params.has('q')) { state.q = params.get('q'); $('q').value = state.q; }
    if (params.has('wl')) { state.wl = true; $('wl').checked = true; }
  }
  show('board');
  renderBoard();
}

$('q').addEventListener('input', (e) => { state.q = e.target.value; renderBoard(); });
$('cat').addEventListener('change', (e) => { state.cat = e.target.value; renderBoard(); });
$('chain').addEventListener('change', (e) => { state.chain = e.target.value; renderBoard(); });
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
$('wl').addEventListener('change', (e) => { state.wl = e.target.checked; renderBoard(); });
window.addEventListener('hashchange', route);

renderChips();
renderMultiples();
fillSelects();
renderTrading();
route();
