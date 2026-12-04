// Token Launch Radar: renders window.RADAR_DATA (written beside this page by
// main.ts) as a sortable, filterable board with a detail view per protocol.
// No network, no framework: the page is three files and the data script.
'use strict';

const D = window.RADAR_DATA;
const rows = D.rows;
const bySlug = new Map(rows.map((r) => [r.slug, r]));

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function fmtUsd(v) {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${Math.round(v)}`;
}
function fmtPct(v) {
  if (v === null) return '<span class="dim">n/a</span>';
  const cls = v >= 0 ? 'pos' : 'neg';
  return `<span class="${cls}">${v >= 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
}
function fmtAge(days) {
  const y = days / 365;
  return y >= 1 ? `${y.toFixed(1)}y` : `${Math.round(days / 30)}mo`;
}
function badge(r) {
  return r.watchlist
    ? '<span class="badge wl">WATCHLIST</span>'
    : '<span class="badge early">EARLY FIND</span>';
}

/* ---------- header and method ---------- */
$('stamp-date').textContent = D.as_of;
$('stamp-source').textContent = D.source.replace(/^DefiLlama /, '');
$('stamp-floor').textContent = fmtUsd(D.floor_usd);
$('stats').innerHTML = [
  [D.scanned, 'protocols scanned'],
  [D.board_size, 'pre-token protocols ranked'],
  [`${D.watchlist_size}/${D.watchlist_size}`, 'watchlist covered'],
  [D.early_size, 'early finds below the floor'],
  [D.live_size, 'already trading, set aside'],
].map(([v, label]) => `<div class="stat"><b>${v}</b><span>${label}</span></div>`).join('');
$('multiples').innerHTML =
  D.multiples.map((m) => `<span class="mult">${esc(m.category)} <b>×${m.multiple.toFixed(2)}</b> <span>(${m.samples} traded)</span></span>`).join('') +
  `<span class="mult">All other categories <b>×${D.global_multiple.toFixed(2)}</b> <span>(global median)</span></span>`;

/* ---------- state: controls, mirrored into the URL hash ---------- */
const state = { q: '', cat: '', chain: '', seg: 'all', mintvl: 0, sort: 'rank', slug: '' };

function readHash() {
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  for (const k of ['q', 'cat', 'chain', 'seg', 'sort', 'slug']) {
    if (h.get(k) !== null) state[k] = h.get(k);
  }
  if (h.get('mintvl') !== null) state.mintvl = Number(h.get('mintvl')) || 0;
}
function writeHash() {
  const h = new URLSearchParams();
  for (const k of ['q', 'cat', 'chain', 'seg', 'sort', 'slug']) if (state[k]) h.set(k, state[k]);
  if (state.mintvl) h.set('mintvl', String(state.mintvl));
  history.replaceState(null, '', `#${h.toString()}`);
}

/* ---------- filters ---------- */
const cats = [...new Set(rows.map((r) => r.category ?? 'Uncategorised'))].sort();
$('cat').innerHTML += cats.map((c) => `<option>${esc(c)}</option>`).join('');
const chains = [...new Set(rows.flatMap((r) => r.chains))].sort();
$('chain').innerHTML += chains.map((c) => `<option>${esc(c)}</option>`).join('');

function visible() {
  let out = rows.filter((r) => {
    if (state.seg === 'watchlist' && !r.watchlist) return false;
    if (state.seg === 'early' && r.watchlist) return false;
    if (state.cat && (r.category ?? 'Uncategorised') !== state.cat) return false;
    if (state.chain && !r.chains.includes(state.chain)) return false;
    if (r.tvl_usd < state.mintvl) return false;
    if (state.q) {
      const q = state.q.toLowerCase();
      if (!r.name.toLowerCase().includes(q) && !r.slug.includes(q)) return false;
    }
    return true;
  });
  const key = {
    rank: (a, b) => a.rank - b.rank,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    change: (a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity),
    age: (a, b) => b.age_days - a.age_days,
    multiple: (a, b) => b.multiple - a.multiple,
  }[state.sort];
  return out.sort(key);
}

function renderBoard() {
  const list = visible();
  $('count').textContent = `Showing ${list.length} of ${rows.length} ranked protocols`;
  $('rows').innerHTML = list
    .map(
      (r) => `<tr data-slug="${esc(r.slug)}" class="${r.slug === state.slug ? 'sel' : ''}">
        <td class="num">${r.rank}</td>
        <td><span class="pname">${esc(r.name)}</span>${badge(r)}</td>
        <td>${esc(r.category ?? 'Uncategorised')}</td>
        <td>${esc(r.chains.slice(0, 2).join(', '))}${r.chains.length > 2 ? ` <span class="dim">+${r.chains.length - 2}</span>` : ''}</td>
        <td class="num">${fmtUsd(r.tvl_usd)}</td>
        <td class="num">${fmtPct(r.change_7d)}</td>
        <td class="num">${fmtAge(r.age_days)}${r.age_estimated ? '<span class="dim"> est.</span>' : ''}</td>
        <td class="num">×${r.multiple.toFixed(2)}</td>
        <td class="num value">${fmtUsd(r.implied_value_usd)}</td>
      </tr>`,
    )
    .join('');
  for (const tr of $('rows').querySelectorAll('tr')) {
    tr.addEventListener('click', () => select(tr.dataset.slug, true));
  }
}

/* ---------- detail view ---------- */
function bar(label, value, top, amount) {
  const pct = Math.max(2, Math.round((Math.log10(Math.max(10, value)) / Math.log10(Math.max(11, top))) * 100));
  return `<div class="bar"><span>${label}</span><span class="track"><span class="fill" style="width:${pct}%"></span></span><span class="amt">${amount}</span></div>`;
}

function select(slug, scroll) {
  state.slug = slug;
  writeHash();
  const r = bySlug.get(slug);
  const box = $('detail');
  if (!r) {
    box.hidden = true;
    renderBoard();
    return;
  }
  const v0 = r.tvl_usd;
  const v1 = v0 * r.multiple;
  const v2 = v1 * r.growth_factor;
  const v3 = v2 * r.age_factor;
  const v4 = v3 * r.chain_factor;
  box.innerHTML = `
    <h2>${esc(r.name)} ${badge(r)} <span class="big">${fmtUsd(r.implied_value_usd)}</span></h2>
    <p class="note">Rank #${r.rank} of ${rows.length} · ${esc(r.category ?? 'Uncategorised')} ·
      tracked by DefiLlama since ${r.listed_at ?? 'an unrecorded date'} ·
      ${fmtAge(r.age_days)} with no token recorded${r.age_estimated ? ' (age estimated from the board median: the snapshot gives no listing date)' : ''} ·
      TVL ${fmtUsd(r.tvl_usd)}, ${r.change_7d === null ? 'seven-day change unreported' : `${r.change_7d >= 0 ? '+' : ''}${r.change_7d.toFixed(1)}% in seven days`}.</p>
    <h3>How the implied value builds up</h3>
    <div class="bars">
      ${bar('TVL today', v0, v4, fmtUsd(v0))}
      ${bar(`× category multiple ${r.multiple.toFixed(2)}`, v1, v4, fmtUsd(v1))}
      ${bar(`× growth ${r.growth_factor.toFixed(2)}`, v2, v4, fmtUsd(v2))}
      ${bar(`× age ${r.age_factor.toFixed(2)}`, v3, v4, fmtUsd(v3))}
      ${bar(`× chains ${r.chain_factor.toFixed(2)}`, v4, v4, fmtUsd(r.implied_value_usd))}
    </div>
    <p class="note">The multiple is the median market-cap-to-TVL ratio of ${r.multiple_samples > 0 ? `${r.multiple_samples} traded ${esc(r.category ?? '')} protocols in this snapshot` : 'traded protocols across the whole snapshot (this category has too few traded peers to measure)'}.</p>
    <h3>How to farm it</h3>
    <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <h3>Chains</h3>
    <div class="chips">${r.chains.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>`;
  box.hidden = false;
  renderBoard();
  if (scroll) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------- already trading ---------- */
$('liverows').innerHTML = D.live
  .map(
    (p) => `<tr>
      <td><span class="pname">${esc(p.name)}</span></td>
      <td>${esc(p.symbol ?? '—')}</td>
      <td>${esc(p.category ?? 'Uncategorised')}</td>
      <td class="num">${fmtUsd(p.tvl_usd)}</td>
      <td class="num">${fmtUsd(p.mcap_usd)}</td>
      <td class="num">×${p.ratio.toFixed(2)}</td>
    </tr>`,
  )
  .join('');

/* ---------- wiring ---------- */
function syncControls() {
  $('q').value = state.q;
  $('cat').value = state.cat;
  $('chain').value = state.chain;
  $('mintvl').value = String(state.mintvl);
  $('sort').value = state.sort;
  for (const b of document.querySelectorAll('.seg button')) {
    b.classList.toggle('on', b.dataset.seg === state.seg);
  }
}
$('q').addEventListener('input', (e) => { state.q = e.target.value; writeHash(); renderBoard(); });
$('cat').addEventListener('change', (e) => { state.cat = e.target.value; writeHash(); renderBoard(); });
$('chain').addEventListener('change', (e) => { state.chain = e.target.value; writeHash(); renderBoard(); });
$('mintvl').addEventListener('change', (e) => { state.mintvl = Number(e.target.value) || 0; writeHash(); renderBoard(); });
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; writeHash(); renderBoard(); });
for (const b of document.querySelectorAll('.seg button')) {
  b.addEventListener('click', () => {
    state.seg = b.dataset.seg;
    syncControls();
    writeHash();
    renderBoard();
  });
}

readHash();
syncControls();
renderBoard();
if (state.slug) select(state.slug, false);
