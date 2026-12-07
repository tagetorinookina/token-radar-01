// Farm plans: what a reader should actually do, per protocol.
//
// Each plan is six steps built from a playbook for the protocol's category,
// priced with the gas costs of the chains it really runs on and sized by
// its TVL band. The playbooks name the actions a points program or a launch
// snapshot can see — supplying, borrowing, providing liquidity, minting,
// restaking, trading, governing — and every step states what it costs in
// dollars and how long it takes. Wording varies by protocol: the plan reads
// the protocol's own name, chains, TVL, age and seven-day momentum, and a
// per-slug hash picks between phrasings so two protocols in one category do
// not read as photocopies.

import type { Protocol } from './model.ts';

export interface FarmStep {
  text: string;
  cost_usd: number;
  minutes: number;
}

export interface FarmPlan {
  steps: FarmStep[];
  total_cost_usd: number;
  weekly_minutes: number;
  horizon_weeks: string;
}

interface ChainCost {
  gas: number; // typical cost of one contract call, USD
}

const CHAIN_COSTS: Record<string, ChainCost> = {
  Ethereum: { gas: 14 },
  Solana: { gas: 0.05 },
  Base: { gas: 0.12 },
  Arbitrum: { gas: 0.25 },
  Optimism: { gas: 0.2 },
  Polygon: { gas: 0.02 },
  BSC: { gas: 0.15 },
  Avalanche: { gas: 0.3 },
  Bitcoin: { gas: 2.5 },
  Sui: { gas: 0.01 },
  Aptos: { gas: 0.01 },
  Tron: { gas: 1.2 },
  TON: { gas: 0.05 },
  Cosmos: { gas: 0.05 },
  Near: { gas: 0.01 },
  Linea: { gas: 0.15 },
  Scroll: { gas: 0.2 },
  zkSync: { gas: 0.15 },
  Mantle: { gas: 0.1 },
  Monad: { gas: 0.05 },
};

function gasOf(chain: string): number {
  return CHAIN_COSTS[chain]?.gas ?? 0.4;
}

export function usd(n: number): string {
  if (n >= 1000) return `$${Math.round(n).toLocaleString('en-US')}`;
  if (n >= 10) return `$${Math.round(n)}`;
  return `$${n.toFixed(2)}`;
}

function gasText(chain: string): string {
  const g = gasOf(chain);
  return g < 1 ? `about ${usd(g)}` : `about ${usd(g)}`;
}

// Small deterministic hash so phrasing choices are stable across runs.
export function slugHash(slug: string): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export interface FarmContext {
  p: Protocol;
  primary: string;
  secondary: string | null;
  gas: number;
  gas2: number;
  size: number;
  half: number;
  band: string;
  ageDays: number | null;
  ageText: string;
  watchlist: boolean;
  hash: number;
}

export function farmContext(p: Protocol, ageDays: number | null, watchlist: boolean): FarmContext {
  const primary = p.chains[0] ?? 'Ethereum';
  const secondary = p.chains.length > 1 ? p.chains[1] : null;
  const size = p.tvl_usd >= 500_000_000 ? 10_000 : p.tvl_usd >= 100_000_000 ? 4_000 : p.tvl_usd >= 25_000_000 ? 1_500 : 600;
  const band =
    p.tvl_usd >= 500_000_000
      ? 'one of the largest protocols still without a token'
      : p.tvl_usd >= 100_000_000
        ? 'a large protocol by any measure'
        : p.tvl_usd >= 25_000_000
          ? 'a mid-sized protocol'
          : 'an early protocol, small enough that a single wallet still registers';
  let ageText = 'with no listing date in the record';
  if (ageDays !== null && p.listed_at !== null) {
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const [y, m] = p.listed_at.split('-').map(Number);
    const years = (ageDays / 365.25).toFixed(1);
    ageText = `tracked since ${months[(m ?? 1) - 1]} ${y}, about ${years} years without a token`;
  }
  return {
    p,
    primary,
    secondary,
    gas: gasOf(primary),
    gas2: gasOf(secondary ?? primary),
    size,
    half: Math.round(size / 2),
    band,
    ageDays,
    ageText,
    watchlist,
    hash: slugHash(p.slug),
  };
}

function openStep(c: FarmContext): FarmStep {
  const { p, primary } = c;
  const note = c.watchlist
    ? ` ${p.name} is one of the 40 protocols on the snapshot's own watchlist, so this farm starts with the house's blessing.`
    : '';
  if (c.hash % 2 === 0) {
    return {
      text: `Set up a fresh wallet for ${p.name} and fund it on ${primary} with an exchange withdrawal, keeping this farm separate from your main funds and easy to audit later.${note} Make one small test transaction before committing the full amount. Cost: the withdrawal fee (about $1–15 depending on the exchange) plus ${gasText(primary)} for the test. Time: 20 minutes.`,
      cost_usd: 8 + c.gas,
      minutes: 20,
    };
  }
  return {
    text: `Start on ${primary}, where ${p.name} holds the bulk of its ${usd(p.tvl_usd)} TVL: bridge or withdraw ${usd(c.size)} there and run one test transaction first.${note} A dedicated wallet keeps the position attributable to you if eligibility is ever checked by hand. Cost: ${gasText(primary)} for the test, plus bridge fees of 0.05–0.1% if you bridge in. Time: 25 minutes.`,
    cost_usd: 6 + c.gas + Math.round(c.size * 0.0008),
    minutes: 25,
  };
}

function breadthStep(c: FarmContext): FarmStep {
  const { p, primary, secondary } = c;
  if (secondary !== null) {
    return {
      text: `Repeat the core position on ${secondary}, ${p.name}'s second chain, at half size (${usd(c.half)}). Points exports usually count a wallet once per chain, and ${p.name} runs on ${p.chains.length} chains — covering two of them doubles your surface for roughly ${gasText(secondary)} in ${secondary} gas. Time: 15 minutes.`,
      cost_usd: c.gas2 * 2,
      minutes: 15,
    };
  }
  return {
    text: `Deepen instead of widening: ${p.name} runs only on ${primary}, so open a second, distinct position inside it — a different market, vault or pair — at half size (${usd(c.half)}) rather than splitting across chains it does not use. Two real positions still read as breadth in its own accounting. Cost: about ${gasText(primary)} in ${primary} gas. Time: 10 minutes.`,
    cost_usd: c.gas * 2,
    minutes: 10,
  };
}

function engageStep(c: FarmContext): FarmStep {
  const { p } = c;
  const variant = c.hash % 3;
  if (variant === 0) {
    return {
      text: `Take the governance temperature: read ${p.name}'s last three forum proposals, vote in any live Snapshot or on-chain vote, and leave one substantive comment under your own name. Governance records are public and timestamped — exactly what a launch team can verify without trusting you. Cost: free on Snapshot, ${gasText(c.primary)} for an on-chain vote. Time: 30 minutes.`,
      cost_usd: c.gas,
      minutes: 30,
    };
  }
  if (variant === 1) {
    return {
      text: `Link the same wallet in ${p.name}'s Discord or forum, claim any early-user or tester role it offers, and file one piece of real feedback — a bug, a confusing screen, a market you wish existed. Roles and feedback threads are off-chain records, but they are records a launch can still honour. Cost: free. Time: 25 minutes.`,
      cost_usd: 0,
      minutes: 25,
    };
  }
  return {
    text: `${p.name} has been ${c.ageText}, so its community is not new: answer one newcomer question a week in its Discord and show up to one community call this month. Sustained, recognisable presence is slow to fake and cheap to keep. Cost: free. Time: 20 minutes a week for the first month.`,
    cost_usd: 0,
    minutes: 20,
  };
}

function cadenceStep(c: FarmContext): FarmStep {
  const { p } = c;
  const weekly = Math.max(1, Math.round(c.gas * 2));
  const chg = p.change_7d;
  const variant = c.hash % 3;
  if (chg !== null && variant === 2) {
    const dir = chg >= 0 ? `up ${chg.toFixed(1)}%` : `down ${Math.abs(chg).toFixed(1)}%`;
    const advice =
      chg >= 0
        ? 'momentum is on your side, but size in over two weeks rather than chasing one green week'
        : 'a shrinking protocol is cheaper to farm and easier to be noticed in, but keep tranches small until the trend turns';
    return {
      text: `Hold the ${p.name} position for at least 8–12 weeks with a 10-minute weekly check. Its TVL moved ${dir} in the seven days before the snapshot: ${advice}. Budget about ${usd(weekly)} a week in gas after setup, keep a dated log of every transaction hash, and if a token or points program is announced, do not unwind for two weeks — eligibility snapshots usually predate the announcement. Time: 10 minutes a week.`,
      cost_usd: weekly,
      minutes: 10,
    };
  }
  if (variant === 0) {
    return {
      text: `Run the ${p.name} routine for 8–12 weeks: a 10-minute weekly check of positions and any new markets it opens, rewards claimed and compounded monthly, and a simple spreadsheet logging each transaction hash and date. Running cost after setup is about ${usd(weekly)} a week in gas on ${c.primary}. If a points program or token is announced, hold everything for at least two more weeks before changing anything — snapshots are usually taken before the news, not after. Time: 10 minutes a week.`,
      cost_usd: weekly,
      minutes: 10,
    };
  }
  return {
    text: `${p.name} has been ${c.ageText}; farms like this pay patience, not intensity. Set a weekly 10-minute slot to check the position, skim its forum for launch talk, and top up only on schedule — never in a panic after a rumour. Running cost is about ${usd(weekly)} a week in ${c.primary} gas after setup, and the full plan should run 8–12 weeks before you judge it. Keep dated screenshots of your position monthly: if eligibility is ever disputed, records are the only appeal. Time: 10 minutes a week.`,
    cost_usd: weekly,
    minutes: 10,
  };
}

// ---------------------------------------------------------------- playbooks
// Two core steps per playbook: the position itself, and the second leg that
// turns a passive deposit into the behaviour of a real user.

type CoreSteps = (c: FarmContext) => [FarmStep, FarmStep];

const lending: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Supply ${usd(c.size)} of ETH or a major stablecoin to ${p.name}'s main ${primary} market and leave it supplied for at least 30 days, so the position ages past the short windows most points programs measure. Supplied balance over time is the lending metric every launch reads first. Cost: ${gasText(primary)} to supply plus one token approval at ${gasText(primary)}. Time: 15 minutes.`,
      cost_usd: c.gas * 2,
      minutes: 15,
    },
    {
      text: `Borrow 40–50% against that collateral and re-supply the borrowed asset once — a single loop, never a leverage spiral — so you register as both supplier and borrower. Keep the health factor above 1.6, set a price alert, and never let the loop depend on one volatile asset. Cost: two more ${primary} transactions, about ${usd(c.gas * 2)}. Time: 10 minutes, then 5 minutes a week watching the health factor.`,
      cost_usd: c.gas * 2,
      minutes: 10,
    },
  ];
};

const dexs: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Open a concentrated-liquidity position of ${usd(c.size)} in ${p.name}'s busiest ${primary} pair, ranged about ±10% around the current price, and keep it in range. Fees actually earned are the receipt that matters — an out-of-range position earns nothing and reads as abandoned. Cost: ${gasText(primary)} to mint the position plus ${gasText(primary)} in approvals. Time: 20 minutes.`,
      cost_usd: c.gas * 2,
      minutes: 20,
    },
    {
      text: `Route your ordinary swaps through ${p.name} itself for a month instead of an aggregator: 10–15 swaps of $100–500 across different days and pairs. Organic, varied volume is weighted far above one large wash trade, and it costs you nothing you were not already spending. Cost: price impact only, roughly 0.1–0.3% per swap. Time: 2 minutes per swap.`,
      cost_usd: Math.round(c.size * 0.002),
      minutes: 30,
    },
  ];
};

const cdp: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Deposit ${usd(c.size)} of collateral into a ${p.name} vault on ${primary} and mint its stablecoin at a conservative 250% collateral ratio. Minted-and-held stablecoin supply is the balance a CDP launch is priced on, and a fat ratio means you will never be the forced seller in a wick. Cost: ${gasText(primary)} to open the vault and ${gasText(primary)} to mint. Time: 15 minutes.`,
      cost_usd: c.gas * 2,
      minutes: 15,
    },
    {
      text: `Put the minted stablecoin to work rather than idling it: the deepest stable pool ${p.name} points to, or its stability pool if it runs one — both register as product usage, and the stability pool also earns liquidation flow. Check the collateral ratio weekly and top up if it drifts under 220%. Cost: ${gasText(primary)} to deposit. Time: 10 minutes, then 5 minutes a week.`,
      cost_usd: c.gas,
      minutes: 10,
    },
  ];
};

const yield_: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Deposit ${usd(c.size)} into ${p.name}'s flagship ${primary} vault and hold the receipt token in the same wallet, untouched. Vault share balance multiplied by days held is the metric yield protocols export when they build a points table. Cost: ${gasText(primary)} to deposit plus ${gasText(primary)} for the approval. Time: 10 minutes.`,
      cost_usd: c.gas * 2,
      minutes: 10,
    },
    {
      text: `Compound the yield back into the ${p.name} vault monthly instead of selling it, and add a second, smaller position (${usd(c.half)}) in a different strategy the protocol runs. A wallet that compounds reads as a believer; one that harvests to an exchange every week reads as a mercenary, and launch teams say so openly. Cost: ${gasText(primary)} per compound. Time: 5 minutes a month.`,
      cost_usd: c.gas,
      minutes: 5,
    },
  ];
};

const curator: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Allocate ${usd(c.size)} through the ${p.name}-curated vaults on the lending market it manages — its ${primary} deployment is the flagship. Curators sit between depositors and protocols, and their own eventual token is the one this farm is really for; today the position also earns the underlying market's points. Read the vault's risk page before depositing, not after. Cost: ${gasText(primary)} to deposit. Time: 15 minutes including the reading.`,
      cost_usd: c.gas,
      minutes: 15,
    },
    {
      text: `Spread a second tranche (${usd(c.half)}) across two more of ${p.name}'s vaults with different collateral profiles, and rebalance once a quarter or when a vault's risk curator changes its caps. Holding several of a curator's vaults is the behaviour its own dashboard surfaces first. Cost: ${gasText(primary)} per vault. Time: 15 minutes.`,
      cost_usd: c.gas * 2,
      minutes: 15,
    },
  ];
};

const rwa: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Complete ${p.name}'s onboarding (KYC where the product requires it) and subscribe ${usd(c.size)} to its flagship ${primary} offering. Real-world-asset launches reward holders of record across distribution dates, not traders who pass through — the register is the product. Cost: subscription itself is gas-light at ${gasText(primary)}; the KYC is paperwork, not money. Time: 45 minutes including documents.`,
      cost_usd: c.gas + 2,
      minutes: 45,
    },
    {
      text: `Hold through at least two full distribution cycles and reinvest each payout into the same offering instead of withdrawing it. A holder who reinvested twice reads completely differently from one who exited after week one, and RWA teams keep exactly that ledger. Cost: ${gasText(primary)} per reinvestment. Time: 10 minutes per cycle.`,
      cost_usd: c.gas,
      minutes: 10,
    },
  ];
};

const derivatives: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Fund a ${p.name} account on ${primary} with ${usd(c.size)} of margin and trade small and often: 2–3 perpetual positions a week at 2–3x leverage, sized so a 10% adverse move costs under 2% of the account. Volume with varied direction and holding times is what derivatives launches measure; one giant trade is filtered as a wash. Cost: ${gasText(primary)} to deposit, plus trading fees near 0.05% per fill. Time: 30 minutes to set up.`,
      cost_usd: c.gas + Math.round(c.size * 0.004),
      minutes: 30,
    },
    {
      text: `Add one different ${p.name} instrument a month — an options trade, a longer-dated contract, or a ladder of limit orders at staggered prices — so your flow is not one-dimensional. Then withdraw nothing for the first two months: margin that stays is part of the signal. Cost: fees only, about ${usd(Math.max(2, Math.round(c.size * 0.001)))} a month at this size. Time: 15 minutes a month.`,
      cost_usd: Math.max(2, Math.round(c.size * 0.001)),
      minutes: 15,
    },
  ];
};

const basis: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Run the trade ${p.name} exists for: buy ${usd(c.size)} of spot on ${primary} and short the same notional in its perpetual market, then let the funding payments accrue to the vault or your account. A basis position held for weeks, not hours, is the usage this category's launches are priced on. Cost: ${gasText(primary)} to open both legs plus about 0.05% in trading fees. Time: 30 minutes.`,
      cost_usd: c.gas * 2 + Math.round(c.size * 0.001),
      minutes: 30,
    },
    {
      text: `Rebalance the hedge weekly so the two legs stay delta-neutral as prices move, and keep a running log of funding collected versus fees paid — if the net carry turns negative for three straight weeks, halve the position rather than hoping. Cost: ${gasText(primary)} per rebalance. Time: 10 minutes a week.`,
      cost_usd: c.gas,
      minutes: 10,
    },
  ];
};

const chain: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Bridge ${usd(c.size)} to ${p.name}'s own network through its canonical bridge and leave it there. For a chain, bridged-and-stayed TVL is the founding metric, and a future token is priced on the users who actually moved. Cost: the bridge fee on the source chain, about ${gasText(primary)}, plus any relayer fee. Time: 20 minutes plus settlement.`,
      cost_usd: c.gas + 3,
      minutes: 20,
    },
    {
      text: `In the first week, use three native apps on ${p.name} — its main DEX, a lending market, and one more (a name service, an NFT mint, a native stablecoin) — with small real transactions from the same wallet. Distinct contract interactions per wallet is the chain-level activity score. Cost: native gas is cents per transaction. Time: 40 minutes across the week.`,
      cost_usd: 1,
      minutes: 40,
    },
  ];
};

const restaking: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Restake ${usd(c.size)} of ETH or a liquid staking token through ${p.name} on ${primary} and leave the position untouched — restaked balance over time is the whole scoreboard in this category, and churn is penalised by every points design in it. Cost: ${gasText(primary)} to deposit. Time: 15 minutes.`,
      cost_usd: c.gas,
      minutes: 15,
    },
    {
      text: `Delegate to two mid-sized operators rather than the single largest, and review the delegation once after a month. Operator diversity is behaviour restaking teams explicitly say they track, and it also spreads your slashing risk. Cost: ${gasText(primary)} per delegation change. Time: 10 minutes.`,
      cost_usd: c.gas,
      minutes: 10,
    },
  ];
};

const generic: CoreSteps = (c) => {
  const { p, primary } = c;
  return [
    {
      text: `Use ${p.name}'s core product on ${primary} with ${usd(c.size)} and complete the full loop it is built around — deposit, act, settle — rather than stopping at a token approval. A completed loop is a user; an approval is a wallet that wandered in. Cost: about ${gasText(primary)} per transaction, three or four transactions to close the loop. Time: 20 minutes.`,
      cost_usd: c.gas * 4,
      minutes: 20,
    },
    {
      text: `Repeat the loop weekly at a quarter of the size for four weeks, varying the hour and the amounts slightly. A month of returning, human-looking activity is the pattern launch snapshots keep rewarding, and it cannot be backdated once a token is announced. Cost: about ${gasText(primary)} a week. Time: 10 minutes a week.`,
      cost_usd: c.gas,
      minutes: 10,
    },
  ];
};

const PLAYBOOKS: Record<string, CoreSteps> = {
  Lending: lending,
  'Uncollateralized Lending': lending,
  Dexs: dexs,
  CDP: cdp,
  'CDP Manager': cdp,
  'Dual-Token Stablecoin': cdp,
  'Stablecoin Wrapper': cdp,
  Yield: yield_,
  'Yield Aggregator': yield_,
  Farm: yield_,
  'Leveraged Farming': yield_,
  'Liquidity Manager': yield_,
  'Risk Curators': curator,
  'Onchain Capital Allocator': curator,
  RWA: rwa,
  Derivatives: derivatives,
  'Interest Rate Derivatives': derivatives,
  'Prediction Market': derivatives,
  'OTC Marketplace': derivatives,
  'Basis Trading': basis,
  Chain: chain,
  Restaking: restaking,
  'Staking Pool': restaking,
};

export function buildFarmPlan(p: Protocol, ageDays: number | null, watchlist: boolean): FarmPlan {
  const c = farmContext(p, ageDays, watchlist);
  const playbook = (p.category !== null ? PLAYBOOKS[p.category] : undefined) ?? generic;
  const [coreA, coreB] = playbook(c);
  const steps = [openStep(c), coreA, coreB, breadthStep(c), engageStep(c), cadenceStep(c)];
  const total = steps.reduce((sum, s) => sum + s.cost_usd, 0);
  return {
    steps,
    total_cost_usd: Math.round(total * 100) / 100,
    weekly_minutes: 10,
    horizon_weeks: '8–12',
  };
}
