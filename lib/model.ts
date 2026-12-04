// The token launch radar's model: every number on the board is derived from the
// sealed snapshot's own figures, in this file, with no protocol named in code.
//
// The idea, in one paragraph. A protocol that records no token cannot be priced
// from a market, so the radar prices it from its peers: within each category,
// the protocols whose token already trades carry a market cap the market set
// against their TVL, and the median of that ratio is the multiple the market
// pays for a dollar of TVL in that line of work. A pre-token protocol's implied
// value is its TVL times its category's multiple, adjusted by three factors the
// snapshot also carries: how fast its TVL moved in seven days, how long it has
// run with no token recorded, and how many chains it is deployed on. Protocols
// whose token already trades are set aside, never ranked: the radar exists to
// find the launches that have not happened yet.

/** One protocol of the snapshot, exactly the ten fields the file carries. */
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

/** The sealed snapshot: a date, a source line, the watchlist floor and the protocols. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

/** One ranked row of the board: the gate's five fields, then the model's working. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number;
  age_estimated: boolean;
  multiple: number;
  multiple_samples: number;
  growth_factor: number;
  age_factor: number;
  chain_factor: number;
  implied_value_usd: number;
  watchlist: boolean;
  farm_steps: string[];
}

/** A protocol whose token already trades: tracked on the page, never ranked. */
export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

/** Everything the dashboard shows that is not a board row. */
export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  scanned: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  live: LiveRow[];
  multiples: { category: string; multiple: number; samples: number }[];
  global_multiple: number;
  rows: BoardRow[];
}

/** Parse and lightly validate the snapshot's JSON text. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  return raw;
}

const DAY_MS = 86_400_000;

/** Whole days from one YYYY-MM-DD date to another. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / DAY_MS));
}

/** The middle value of a non-empty list of numbers. */
export function median(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Categories whose members are products of another protocol, not launches of their own. */
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Exchange names a wrapped or staked product may begin with. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/**
 * A wrapped, staked or bridged product of a protocol whose token already trades
 * (WBTC, a staked-ETH product, an exchange's wrapped asset): not a launch of its
 * own, so the radar leaves it out of the pre-token field, watchlist rule alike.
 */
export function isProductOfTradedToken(p: Protocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((x) => p.name === x || p.name.startsWith(`${x} `) || p.name.startsWith(`${x}-`));
}

/** A protocol is pre-token when the snapshot records no token for it and it is no product of a traded one. */
export function isPreToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null && !isProductOfTradedToken(p);
}

/** A protocol whose token already trades: it carries a market cap. */
export function hasTradedToken(p: Protocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd > 0;
}

/**
 * The market's multiple per category: for every category with at least three
 * token-bearing protocols, the median market cap to TVL ratio among them, held
 * between 0.02 and 5 so one wild peer cannot carry a whole category. Categories
 * with fewer samples fall back to the global median over every traded token.
 */
export function categoryMultiples(snapshot: Snapshot): {
  byCategory: Map<string, { multiple: number; samples: number }>;
  global: number;
} {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (!hasTradedToken(p) || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd! / p.tvl_usd;
    if (ratio < 0.005 || ratio > 50) continue;
    all.push(ratio);
    const key = p.category ?? 'Uncategorised';
    const list = ratios.get(key) ?? [];
    list.push(ratio);
    ratios.set(key, list);
  }
  const global = all.length > 0 ? clamp(median(all), 0.02, 5) : 0.25;
  const byCategory = new Map<string, { multiple: number; samples: number }>();
  for (const [key, list] of ratios) {
    if (list.length >= 3) {
      byCategory.set(key, { multiple: clamp(median(list), 0.02, 5), samples: list.length });
    }
  }
  return { byCategory, global };
}

/** Seven-day growth as a factor: the change clamped to -50%..+100%, so the factor runs 0.5 to 2.0. */
export function growthFactor(change7d: number | null): number {
  if (change7d === null) return 1;
  return clamp(1 + clamp(change7d, -50, 100) / 100, 0.5, 2);
}

/** Time without a token as a factor: value accrues slowly, on a log curve, capped at 1.8. */
export function ageFactor(ageDays: number): number {
  return clamp(1 + 0.35 * Math.log10(1 + ageDays / 90), 1, 1.8);
}

/** Breadth as a factor: each extra chain adds a little, capped at 1.3. */
export function chainFactor(chainCount: number): number {
  return clamp(1 + 0.06 * Math.max(0, chainCount - 1), 1, 1.3);
}

/** A whole-dollar figure the way a reader scans it: $2.75B, $152.8M, $840K. */
export function fmtUsd(v: number): string {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${Math.round(v)}`;
}

/** A sensible test position for a protocol of this size, as words. */
function positionBand(tvl: number): string {
  if (tvl >= 500_000_000) return 'positions of $1,000-$5,000 are ordinary at this scale';
  if (tvl >= 50_000_000) return 'a position of $250-$1,500 is a sensible size at this scale';
  return 'a position of $100-$750 is a sensible size at this scale';
}

/** What moving money on a chain costs, as words, for the setup step. */
function chainCost(chain: string): string {
  if (chain === 'Ethereum') return 'budget $15-$50 of gas on Ethereum mainnet';
  if (chain === 'Solana') return 'budget under $1 of fees on Solana';
  return `budget $0.10-$3 of fees on ${chain}`;
}

/** The core farming action for a category: what the user actually does, twice a month at least. */
function coreAction(category: string | null, name: string, chain: string): string {
  switch (category) {
    case 'Dexs':
      return `Trade on ${name} itself: swap between the flagship pairs on ${chain} a few times a month, then park a two-sided liquidity position in one busy pair so your address both trades and provides.`;
    case 'Lending':
      return `Supply collateral on ${name} on ${chain} and borrow a modest amount against it (keep the health factor comfortably high), then repay and roll the position monthly so the address shows a full lend-borrow-repay history.`;
    case 'RWA':
      return `Deposit into ${name}'s flagship real-world-asset vault or tokenised product on ${chain} and hold the position: real yield products reward duration, so let the deposit sit and collect the periodic distributions.`;
    case 'Risk Curators':
      return `Allocate into one of ${name}'s curated vaults on ${chain}: curators route deposits across lending markets, and depositors of the vault are the addresses a launch would recognise, so hold the vault shares rather than rotating out.`;
    case 'Onchain Capital Allocator':
      return `Deposit into ${name}'s allocation vault on ${chain} and stay through its rebalances: allocator protocols reward the capital that stays while strategies rotate underneath it.`;
    case 'Yield':
    case 'Yield Aggregator':
      return `Deposit a stablecoin or ETH position into ${name}'s main vault on ${chain} and leave it compounding; if the vault issues a receipt token, keep it in the same wallet so the deposit is easy to attribute.`;
    case 'Derivatives':
    case 'Perps':
      return `Trade modest size on ${name} on ${chain}: open and close a few positions a month with strict position sizing, since activity and volume, not profit, are what a launch snapshot can see.`;
    case 'CDP':
      return `Open a small vault on ${name} on ${chain}: deposit collateral, mint a conservative amount of its stablecoin against it, and keep the collateral ratio well above liquidation through price swings.`;
    case 'Payments':
      return `Use ${name} for real transfers on ${chain}: route payments you would make anyway through it and keep a working balance, so the address reads as a genuine user rather than a one-off visitor.`;
    case 'Chain':
      return `Bridge a working balance to ${name} and use its native applications weekly: a chain that launches a token rewards the addresses that transacted on it early and often.`;
    case 'Gaming':
      return `Play ${name} in real sessions on ${chain} and hold the in-game assets you earn: game protocols reward accounts with history, items and progression, not accounts that logged in once.`;
    case 'Basis Trading':
      return `Deposit into ${name}'s basis vault on ${chain} and hold through funding cycles: the strategy needs stable capital, and deposit duration is the signal a launch can measure.`;
    case 'Indexes':
      return `Buy and hold ${name}'s index product on ${chain}, adding on a monthly cadence: index protocols reward holders who accumulate steadily rather than trade in and out.`;
    default:
      return `Use ${name}'s flagship product on ${chain} end to end, the way a real user would: deposit, transact and hold, on a repeating cadence, so the address builds the history a launch snapshot measures.`;
  }
}

/**
 * The farm plan for one protocol: five concrete steps, each with its cost and
 * its time, built from the protocol's category, chains and size. No step names
 * a points programme or a date the snapshot does not carry.
 */
export function farmSteps(p: Protocol, ageDays: number): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const second = p.chains[1];
  const years = (ageDays / 365).toFixed(1);
  const move =
    p.change_7d === null
      ? 'its seven-day TVL change is unreported'
      : `its TVL moved ${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}% in seven days`;
  const steps: string[] = [
    `Set up: use a wallet you control on ${chain} and fund it from an exchange or a bridge; ${chainCost(chain)}. Allow 20 minutes for the first setup, and keep this wallet dedicated to ${p.name} so its history is clean.`,
    coreAction(p.category, p.name, chain),
    second !== undefined
      ? `Widen: ${p.name} also runs on ${second}; repeat a smaller version of the same activity there, since multi-chain users are the cheapest signal of a genuine user. Adds about 10 minutes and under $3 of fees per month.`
      : `Deepen: increase the ${chain} position gradually over the first month rather than in one lump; a balance that grows and stays reads as conviction, and ${positionBand(p.tvl_usd)}.`,
    `Keep the cadence: interact at least twice a month, about 15 minutes a session. ${p.name} has run ${years} years with no token recorded and holds ${fmtUsd(p.tvl_usd)} of TVL; ${move}, so steady use, not a single burst, is what separates your address from a sybil sweep.`,
    `Watch for the launch: follow ${p.name}'s governance and announcements for a points season, a foundation or a token vote, and keep your own records of deposits and dates. If a claim opens, use only the protocol's official site, and never pay anyone to unlock an airdrop.`,
  ];
  return steps;
}

/** Score one pre-token protocol into a board row (rank is assigned after sorting). */
function scoreRow(
  p: Protocol,
  ctx: {
    byCategory: Map<string, { multiple: number; samples: number }>;
    global: number;
    asOf: string;
    medianAge: number;
    watchlist: Set<string>;
  },
): BoardRow {
  const listed = p.listed_at !== null;
  const ageDays = listed ? daysBetween(p.listed_at!, ctx.asOf) : ctx.medianAge;
  const entry = ctx.byCategory.get(p.category ?? 'Uncategorised');
  const multiple = entry?.multiple ?? ctx.global;
  const gf = growthFactor(p.change_7d);
  const af = ageFactor(ageDays);
  const cf = chainFactor(p.chains.length);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * gf * af * cf));
  return {
    rank: 0,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    age_days: ageDays,
    age_estimated: !listed,
    multiple,
    multiple_samples: entry?.samples ?? 0,
    growth_factor: gf,
    age_factor: af,
    chain_factor: cf,
    implied_value_usd: implied,
    watchlist: ctx.watchlist.has(p.slug),
    farm_steps: farmSteps(p, ageDays),
  };
}

/** How many rows the board carries: every watchlist protocol, then the best of the early field. */
export const BOARD_SIZE = 120;

/**
 * Build the ranked board and everything the dashboard shows. The board holds
 * every watchlist protocol and fills the rest of its 120 places with the
 * highest-valued early protocols below the floor; ranks run by implied value.
 */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const { byCategory, global } = categoryMultiples(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const preToken = snapshot.protocols.filter(isPreToken);
  const knownAges = preToken
    .filter((p) => p.listed_at !== null)
    .map((p) => daysBetween(p.listed_at!, snapshot.as_of));
  const medianAge = knownAges.length > 0 ? Math.round(median(knownAges)) : 365;
  const ctx = { byCategory, global, asOf: snapshot.as_of, medianAge, watchlist };

  const scored = preToken.map((p) => scoreRow(p, ctx));
  const byValue = (a: BoardRow, b: BoardRow): number =>
    b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1);
  const onList = scored.filter((r) => r.watchlist).sort(byValue);
  const early = scored.filter((r) => !r.watchlist).sort(byValue);
  const board = [...onList, ...early.slice(0, Math.max(0, BOARD_SIZE - onList.length))]
    .sort(byValue)
    .map((r, i) => ({ ...r, rank: i + 1 }));

  const live: LiveRow[] = snapshot.protocols
    .filter(hasTradedToken)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
    .slice(0, 14)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: p.tvl_usd > 0 ? p.mcap_usd! / p.tvl_usd : 0,
    }));

  const multiples = [...byCategory.entries()]
    .map(([category, v]) => ({ category, multiple: v.multiple, samples: v.samples }))
    .sort((a, b) => b.samples - a.samples)
    .slice(0, 12);

  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    scanned: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.length - onList.length,
    live_size: snapshot.protocols.filter(hasTradedToken).length,
    live,
    multiples,
    global_multiple: global,
    rows: board,
  };
  return { board, radar };
}

/** The first reason the gate would refuse this board, or null when it is sound. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (const [i, row] of board.entries()) {
    if (!slugs.has(row.slug)) return `row ${i + 1}: slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `row ${i + 1}: slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `row ${i + 1}: rank is ${row.rank}, expected ${i + 1}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `row ${i + 1}: implied value ${row.implied_value_usd} is not a positive whole number`;
    }
    if (row.implied_value_usd > previous) return `row ${i + 1}: implied value rises as rank ascends`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${i + 1}: ${row.farm_steps.length} farm steps, outside 3..12`;
    }
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${i + 1}: a farm step of ${len} characters, outside 20..600`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  }
  return null;
}

/** The dashboard's data file: the radar as a script the page reads with no network. */
export function dataScript(radar: Radar): string {
  return `window.RADAR_DATA = ${JSON.stringify(radar)};\n`;
}
