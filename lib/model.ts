// Token launch radar: the valuation model.
//
// Everything in this file is derived from the sealed snapshot and nothing
// else. The snapshot gives each protocol ten fields; the model uses seven of
// them (tvl_usd, change_7d, mcap_usd, category, chains, listed_at and the
// token markers gecko_id/symbol) and invents nothing it cannot point at.
//
// Implied value answers one question: if this protocol issued a token today
// and the market priced it the way it already prices comparable protocols
// that do have tokens, what would that token be worth?
//
//   implied = tvl_usd
//           x categoryMultiple   (median mcap/TVL of token-bearing peers)
//           x momentumFactor     (from change_7d)
//           x trackRecordFactor  (from listed_at: days running tokenless)
//           x footprintFactor    (from the number of chains it runs on)
//
// The multiples are measured from the snapshot itself on every run, never
// hardcoded: for each category we take every protocol that records a token
// and a market cap, winsorise its mcap/TVL ratio, and use the median.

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
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface FactorBreakdown {
  multiple: number;
  multiple_basis: string;
  multiple_peers: number;
  momentum_factor: number;
  change_7d: number | null;
  track_factor: number;
  age_days: number | null;
  footprint_factor: number;
  chain_count: number;
}

export interface ScoredProtocol {
  protocol: Protocol;
  implied_value_usd: number;
  factors: FactorBreakdown;
  watchlist: boolean;
}

export interface MultipleRow {
  category: string;
  peers: number;
  median: number;
}

export interface ModelStats {
  as_of: string;
  floor_usd: number;
  protocols_scanned: number;
  token_bearing: number;
  comparables: number;
  global_multiple: number;
  pre_token_ranked: number;
  watchlist_covered: number;
  watchlist_total: number;
  set_aside_products: number;
  multiples: MultipleRow[];
}

// Categories that are never a launch candidate on their own: each is a
// wrapped, staked or bridged product of a token that already trades, an
// exchange's own surface, or a later version of a protocol that already
// launched. This mirrors the house's watchlist definition, minus its floor.
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCHANGE_PREFIXES = [
  'Binance',
  'Coinbase',
  'Bybit',
  'Kraken',
  'Bitget',
  'OKX',
  'Bitfinex',
  'Gemini',
];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

export function recordsToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

export function isProductOfTradedToken(p: Protocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (PRODUCT_WORD.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((prefix) => p.name.startsWith(prefix));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

// The peer multiples: one median per category with at least three
// token-bearing protocols that report a market cap, plus a global median
// used for every category too thin to price itself.
export function measureMultiples(protocols: Protocol[]): {
  byCategory: Map<string, { median: number; peers: number }>;
  global: { median: number; peers: number };
} {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (!recordsToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = clamp(p.mcap_usd / p.tvl_usd, 0.02, 3.0);
    all.push(ratio);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category) ?? [];
      list.push(ratio);
      ratiosByCategory.set(p.category, list);
    }
  }
  const byCategory = new Map<string, { median: number; peers: number }>();
  for (const [category, ratios] of ratiosByCategory) {
    if (ratios.length >= 3) {
      byCategory.set(category, { median: median(ratios), peers: ratios.length });
    }
  }
  return { byCategory, global: { median: median(all), peers: all.length } };
}

export function ageInDays(listedAt: string | null, asOf: string): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

// Momentum: a protocol gaining TVL is gathering the users a launch rewards;
// one bleeding TVL is discounted, but never below 0.70 or above 1.75, so a
// single hot week cannot dominate the board.
export function momentumFactor(change7d: number | null): number {
  if (change7d === null) return 1;
  return 1 + clamp(change7d, -60, 150) / 200;
}

// Track record: value grows with the log of days run without a token — a
// protocol tracked for three years has proved demand a three-week one has
// not — and saturates near five years. Unknown listing dates score neutral.
export function trackRecordFactor(ageDays: number | null): number {
  if (ageDays === null) return 1;
  const share = Math.log(1 + ageDays) / Math.log(1 + 1826);
  return 0.75 + 0.45 * clamp(share, 0, 1);
}

// Footprint: every extra chain is another user base a token would launch
// into, worth five points each, capped at six extra chains.
export function footprintFactor(chainCount: number): number {
  return 1 + 0.05 * Math.min(Math.max(chainCount - 1, 0), 6);
}

export function scoreProtocol(
  p: Protocol,
  multiples: ReturnType<typeof measureMultiples>,
  asOf: string,
): { implied: number; factors: FactorBreakdown } {
  const cat = p.category !== null ? multiples.byCategory.get(p.category) : undefined;
  const multiple = cat ? cat.median : multiples.global.median;
  const basis = cat
    ? `median of ${cat.peers} token-bearing ${p.category} peers in this snapshot`
    : `global median of ${multiples.global.peers} token-bearing protocols (too few ${p.category ?? 'uncategorised'} peers to price alone)`;
  const momentum = momentumFactor(p.change_7d);
  const age = ageInDays(p.listed_at, asOf);
  const track = trackRecordFactor(age);
  const footprint = footprintFactor(p.chains.length);
  const implied = Math.max(
    1,
    Math.round(p.tvl_usd * multiple * momentum * track * footprint),
  );
  return {
    implied,
    factors: {
      multiple,
      multiple_basis: basis,
      multiple_peers: cat ? cat.peers : multiples.global.peers,
      momentum_factor: momentum,
      change_7d: p.change_7d,
      track_factor: track,
      age_days: age,
      footprint_factor: footprint,
      chain_count: p.chains.length,
    },
  };
}

export function scoreBoard(snapshot: Snapshot): {
  scored: ScoredProtocol[];
  traded: Protocol[];
  products: Protocol[];
  stats: ModelStats;
} {
  const multiples = measureMultiples(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);
  const scored: ScoredProtocol[] = [];
  const traded: Protocol[] = [];
  const products: Protocol[] = [];
  for (const p of snapshot.protocols) {
    if (recordsToken(p)) {
      traded.push(p);
    } else if (isProductOfTradedToken(p)) {
      products.push(p);
    } else {
      const { implied, factors } = scoreProtocol(p, multiples, snapshot.as_of);
      scored.push({ protocol: p, implied_value_usd: implied, factors, watchlist: watchlist.has(p.slug) });
    }
  }
  scored.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) {
      return b.implied_value_usd - a.implied_value_usd;
    }
    return a.protocol.slug < b.protocol.slug ? -1 : 1;
  });
  traded.sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0));
  const multipleRows: MultipleRow[] = [...multiples.byCategory.entries()]
    .map(([category, v]) => ({ category, peers: v.peers, median: v.median }))
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  const stats: ModelStats = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    protocols_scanned: snapshot.protocols.length,
    token_bearing: traded.length,
    comparables: multiples.global.peers,
    global_multiple: multiples.global.median,
    pre_token_ranked: scored.length,
    watchlist_covered: scored.filter((s) => s.watchlist).length,
    watchlist_total: snapshot.watchlist.length,
    set_aside_products: products.length,
    multiples: multipleRows,
  };
  return { scored, traded, products, stats };
}
