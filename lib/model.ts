// model.ts — the token launch radar's value model and board builder.
//
// implied = TVL x category multiple x momentum x track record x footprint
//
// Every input is a figure the snapshot itself carries. The category multiple
// is measured from the snapshot on each run: the winsorised median mcap/TVL
// of the token-bearing protocols in the same category (a category with fewer
// than three priced peers falls back to the global median). Momentum reads
// the seven-day TVL change, track record reads how long DefiLlama has
// tracked the protocol without a token, and footprint reads its chain count.
// No protocol is named anywhere in the model.

import { farmPlan, type FarmPlan } from './farm.ts';

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Factors {
  multiple: number;
  momentum: number;
  track: number;
  footprint: number;
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface RadarRow extends BoardRow {
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_years: number | null;
  watchlist: boolean;
  factors: Factors;
  plan: FarmPlan['summary'];
}

export interface CategoryStat {
  category: string;
  multiple: number;
  peers: number;
  fallback: boolean;
}

export interface CategoryAggregate {
  category: string;
  count: number;
  tvl_usd: number;
  implied_usd: number;
  multiple: number;
  peers: number;
  fallback: boolean;
}

export interface TradingRow {
  name: string;
  symbol: string | null;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
}

export interface Radar {
  as_of: string;
  floor_usd: number;
  protocol_count: number;
  watchlist_size: number;
  board_size: number;
  trading_size: number;
  total_tvl_usd: number;
  total_implied_usd: number;
  median_implied_usd: number;
  global_multiple: number;
  multiples: CategoryStat[];
  aggregates: CategoryAggregate[];
  rows: RadarRow[];
  trading: TradingRow[];
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot has no protocols or watchlist array');
  }
  return raw;
}

function median(sorted: number[]): number {
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Clamp a sample to its 5th–95th percentile band, then take the median. */
function winsorisedMedian(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const lo = s[Math.floor(0.05 * s.length)]!;
  const hi = s[Math.min(s.length - 1, Math.floor(0.95 * s.length))]!;
  return median(s.map((v) => Math.min(Math.max(v, lo), hi)).sort((a, b) => a - b));
}

interface Multiples {
  global: number;
  byCategory: Map<string, CategoryStat>;
}

function measureMultiples(protocols: Protocol[]): Multiples {
  // A priced peer records a market cap: mcap_usd is set and not zeroed. (One
  // protocol carries -1, DefiLlama's unpriced marker; winsorising absorbs it.)
  const priced = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd !== 0 && p.tvl_usd > 0);
  const global = winsorisedMedian(priced.map((p) => p.mcap_usd! / p.tvl_usd));
  const groups = new Map<string, number[]>();
  for (const p of priced) {
    const key = p.category ?? '(none)';
    const list = groups.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    groups.set(key, list);
  }
  const byCategory = new Map<string, CategoryStat>();
  for (const [category, ratios] of groups) {
    if (ratios.length >= 3) {
      byCategory.set(category, { category, multiple: winsorisedMedian(ratios), peers: ratios.length, fallback: false });
    } else {
      byCategory.set(category, { category, multiple: global, peers: ratios.length, fallback: true });
    }
  }
  return { global, byCategory };
}

function multipleOf(m: Multiples, category: string | null): CategoryStat {
  return (
    m.byCategory.get(category ?? '(none)') ?? {
      category: category ?? '(none)',
      multiple: m.global,
      peers: 0,
      fallback: true,
    }
  );
}

function momentumOf(change_7d: number | null): number {
  if (change_7d === null) return 1;
  return Math.min(1.75, Math.max(0.7, 1 + change_7d / 100));
}

function dayDiff(from: string, to: string): number {
  const a = Date.parse(from + 'T00:00:00Z');
  const b = Date.parse(to + 'T00:00:00Z');
  return Math.round((b - a) / 86_400_000);
}

function ageYears(p: Protocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  return Math.max(0, dayDiff(p.listed_at, asOf) / 365.25);
}

/** 0.85 on day one, rising on a log curve to 1.00 at five years, flat after. */
function trackOf(age: number | null): number {
  if (age === null) return 0.85;
  const t = Math.min(1, Math.log1p(age) / Math.log1p(5));
  return 0.85 + 0.15 * t;
}

function footprintOf(chains: string[]): number {
  return 1 + 0.05 * Math.min(Math.max(chains.length - 1, 0), 5);
}

const WRAPPER_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSION_SUFFIX = /\s?(V1|V2|V3|v1|v2|v3|1\.0|2\.0|3\.0)$/;
const WRAPPER_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * A pre-token protocol stays off the board when it reads as a wrapped,
 * staked, bridged or exchange-issued product of a token that already trades:
 * the house's watchlist exclusions, without the watchlist's TVL floor.
 */
function isWrapperProduct(p: Protocol): boolean {
  if (p.category !== null && WRAPPER_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (WRAPPER_WORD.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x));
}

function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const multiples = measureMultiples(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);

  const scored: RadarRow[] = [];
  for (const p of snapshot.protocols) {
    if (!recordsNoToken(p) || isWrapperProduct(p)) continue;
    const stat = multipleOf(multiples, p.category);
    const age = ageYears(p, snapshot.as_of);
    const factors: Factors = {
      multiple: stat.multiple,
      momentum: momentumOf(p.change_7d),
      track: trackOf(age),
      footprint: footprintOf(p.chains),
    };
    const implied = Math.max(
      1,
      Math.round(p.tvl_usd * factors.multiple * factors.momentum * factors.track * factors.footprint),
    );
    const plan = farmPlan({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      watchlist: watchlist.has(p.slug),
    });
    scored.push({
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: implied,
      farm_steps: plan.steps,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_years: age === null ? null : Math.round(age * 100) / 100,
      watchlist: watchlist.has(p.slug),
      factors,
      plan: plan.summary,
    });
  }
  scored.sort(
    (a, b) =>
      b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1),
  );
  scored.forEach((row, i) => {
    row.rank = i + 1;
  });

  const board: BoardRow[] = scored.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps,
  }));

  const trading: TradingRow[] = snapshot.protocols
    .filter((p) => !recordsNoToken(p))
    .map((p) => ({ name: p.name, symbol: p.symbol, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd }))
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || b.tvl_usd - a.tvl_usd || (a.name < b.name ? -1 : 1));

  const aggregateMap = new Map<string, CategoryAggregate>();
  for (const row of scored) {
    const key = row.category ?? '(none)';
    const stat = multipleOf(multiples, row.category);
    const agg = aggregateMap.get(key) ?? {
      category: key,
      count: 0,
      tvl_usd: 0,
      implied_usd: 0,
      multiple: stat.multiple,
      peers: stat.peers,
      fallback: stat.fallback,
    };
    agg.count += 1;
    agg.tvl_usd += row.tvl_usd;
    agg.implied_usd += row.implied_value_usd;
    aggregateMap.set(key, agg);
  }
  const aggregates = [...aggregateMap.values()].sort((a, b) => b.implied_usd - a.implied_usd);
  const multipleTable = [...multiples.byCategory.values()].sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));

  const impliedSorted = scored.map((r) => r.implied_value_usd).sort((a, b) => a - b);
  const radar: Radar = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    protocol_count: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: scored.length,
    trading_size: trading.length,
    total_tvl_usd: scored.reduce((s, r) => s + r.tvl_usd, 0),
    total_implied_usd: scored.reduce((s, r) => s + r.implied_value_usd, 0),
    median_implied_usd: impliedSorted.length === 0 ? 0 : median(impliedSorted),
    global_multiple: multiples.global,
    multiples: multipleTable,
    aggregates,
    rows: scored,
    trading,
  };
  return { board, radar };
}

/** The dashboard's data, written beside the page as data.js. */
export function dataScript(radar: Radar): string {
  return 'window.RADAR=' + JSON.stringify(radar).replace(/<\//g, '<\\/') + ';\n';
}

/** A short reason the board breaks the gate's shape, or null when it holds. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const ranks = new Set<number>();
  let previous = Number.POSITIVE_INFINITY;
  let allEqual = board.length > 1;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (const row of byRank) {
    if (!known.has(row.slug)) return `row names a protocol the snapshot does not list: ${row.slug}`;
    if (seen.has(row.slug)) return `slug appears twice: ${row.slug}`;
    seen.add(row.slug);
    if (ranks.has(row.rank)) return `rank appears twice: ${row.rank}`;
    ranks.add(row.rank);
    if (row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) return `implied value out of range on ${row.slug}`;
    if (row.implied_value_usd > previous) return `implied value rises at rank ${row.rank}`;
    if (row.implied_value_usd !== byRank[0]!.implied_value_usd) allEqual = false;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `farm_steps count out of range on ${row.slug}`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `farm step of ${len} characters on ${row.slug}`;
    }
  }
  for (let r = 1; r <= board.length; r++) if (!ranks.has(r)) return `rank ${r} is missing`;
  if (allEqual) return 'every implied value is the same';
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist protocol missing from the board: ${slug}`;
  return null;
}
