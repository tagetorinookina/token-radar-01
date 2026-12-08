// farm.ts — concrete farm plans for every board protocol.
//
// Each plan is six steps from a category playbook. Every step states what it
// costs (gas priced per call on the protocol's own chains, plus the position
// size its TVL band calls for) and how long it takes. Wording rotates on a
// per-slug hash so two protocols rarely read alike, while the numbers stay
// tied to the protocol's own chains, TVL, age and seven-day direction.

export interface FarmInput {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  watchlist: boolean;
}

export interface PlanSummary {
  setup_usd: number;
  weekly_minutes: number;
  horizon_weeks: number;
}

export interface FarmPlan {
  steps: string[];
  summary: PlanSummary;
}

/** Rough mainnet-style cost of one contract call, in dollars, by chain name. */
const GAS_USD: Record<string, number> = {
  Ethereum: 14, Binance: 0.35, 'BNB Chain': 0.35, Arbitrum: 0.25, Base: 0.12,
  Optimism: 0.18, Polygon: 0.02, Solana: 0.05, Avalanche: 0.3, Tron: 1.1,
  'zkSync Era': 0.15, Linea: 0.1, Scroll: 0.12, Mantle: 0.08, Sui: 0.01,
  Aptos: 0.01, Near: 0.01, Bitcoin: 2.5, Fantom: 0.05, Gnosis: 0.01,
  Cronos: 0.05, Celo: 0.01, Moonbeam: 0.06, Harmony: 0.01, Kava: 0.02,
};
const GAS_DEFAULT = 0.4;

function gasOf(chain: string): number {
  return GAS_USD[chain] ?? GAS_DEFAULT;
}

/** $10,000 style, no cents: the figures in a plan are planning estimates. */
export function usd(n: number): string {
  if (n >= 100) return '$' + Math.round(n).toLocaleString('en-US');
  if (n >= 1) return '$' + n.toFixed(2).replace(/\.?0+$/, '');
  return '$' + n.toFixed(2);
}

function usdShort(n: number): string {
  if (n >= 1_000_000_000) return '$' + trimNum(n / 1_000_000_000) + 'B';
  if (n >= 1_000_000) return '$' + trimNum(n / 1_000_000) + 'M';
  if (n >= 1_000) return '$' + trimNum(n / 1_000) + 'K';
  return usd(n);
}

function trimNum(x: number): string {
  return (Math.round(x * 100) / 100).toString();
}

/** djb2 over the slug: stable across runs, different per protocol. */
function hashOf(slug: string): number {
  let h = 5381;
  for (let i = 0; i < slug.length; i++) h = ((h * 33) ^ slug.charCodeAt(i)) >>> 0;
  return h;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface Ctx {
  p: FarmInput;
  h: number;
  chainA: string;
  chainB: string;
  pos: number;
  gasA: number;
  gasB: number;
  ageText: string;
  moveText: string;
  wlText: string;
}

function makeCtx(p: FarmInput): Ctx {
  const h = hashOf(p.slug);
  const chainA = p.chains[0] ?? 'Ethereum';
  const chainB = p.chains[1] ?? chainA;
  const pos = p.tvl_usd >= 500_000_000 ? 10_000 : p.tvl_usd >= 100_000_000 ? 4_000 : p.tvl_usd >= 25_000_000 ? 1_500 : 600;
  let ageText = 'newly tracked by DefiLlama';
  if (p.listed_at !== null) {
    const [y, m] = p.listed_at.split('-').map(Number);
    ageText = `tracked since ${MONTHS[(m ?? 1) - 1]} ${y}`;
  }
  let moveText = 'no seven-day change reported';
  if (p.change_7d !== null) {
    const pct = Math.abs(p.change_7d).toFixed(1);
    moveText = p.change_7d >= 0 ? `TVL up ${pct}% in the last 7 days` : `TVL down ${pct}% in the last 7 days`;
  }
  const wlText = p.watchlist ? ' It sits on the snapshot watchlist, so size in early rather than late.' : '';
  return { p, h, chainA, chainB, pos, gasA: gasOf(chainA), gasB: gasOf(chainB), ageText, moveText, wlText };
}

interface Step {
  text: string;
  cost: number;
}

type Playbook = (c: Ctx) => { steps: Step[]; weekly: number };

function pick<T>(c: Ctx, salt: number, options: T[]): T {
  return options[(c.h >> salt) % options.length]!;
}

const lending: Playbook = (c) => {
  const hf = pick(c, 2, ['1.8', '2.0', '1.6']);
  const loopCost = c.gasA * 4;
  return {
    weekly: pick(c, 9, [10, 12, 15]),
    steps: [
      { cost: 0, text: `Open ${c.p.name} on ${c.chainA} and read its market list, oracle sources and any points or season page before depositing; it is ${c.ageText} with ${usdShort(c.p.tvl_usd)} of TVL, so verify the contract addresses from the protocol's own docs. About 20 minutes, no gas.` },
      { cost: c.gasA * 2, text: `Supply ${usd(c.pos)} of the deepest stablecoin or ETH market on ${c.chainA}: one approval and one supply call, about ${usd(c.gasA * 2)} in gas and 10 minutes. Keep the receipt token in the same wallet so the position stays attributable.` },
      { cost: loopCost, text: `Borrow at most ${usd(Math.round(c.pos * 0.4))} against the supply and re-supply it for one conservative loop, holding the health factor above ${hf}; four calls at about ${usd(loopCost)} in gas, 15 minutes. Skip the loop entirely if the borrow rate tops the supply rate.` },
      { cost: c.gasB * 2, text: `Repeat a smaller ${usd(Math.round(c.pos * 0.25))} supply to ${c.p.name} on ${c.chainB} so activity is not single-chain; two calls at about ${usd(c.gasB * 2)} in gas, 10 minutes. ${c.moveText}, so re-check utilisation before adding more.` },
      { cost: c.gasA, text: `Set a weekly ${c.p.name} routine: one partial repay and one fresh supply each week (about ${usd(c.gasA)} in gas per touch) so the position shows continuing use over ${8 + (c.h % 5)} weeks rather than a single deposit day.${c.wlText}` },
      { cost: 0, text: `Screenshot the ${c.p.name} position and record supplied, borrowed and health factor in a note; if a token or points conversion is announced, this history is what any retroactive split usually reads. About 10 minutes a week, no gas unless rates spike.` },
    ],
  };
};

const dex: Playbook = (c) => {
  const width = pick(c, 3, ['±10%', '±8%', '±12%']);
  return {
    weekly: pick(c, 9, [15, 18, 20]),
    steps: [
      { cost: 0, text: `Open ${c.p.name} on ${c.chainA} and pick its deepest stable or blue-chip pair by volume, not the highest advertised APR; the protocol is ${c.ageText} at ${usdShort(c.p.tvl_usd)} TVL. About 15 minutes of reading, no gas.` },
      { cost: c.gasA * 3, text: `Provide ${usd(c.pos)} of concentrated liquidity to ${c.p.name} in a ${width} range around the current price on ${c.chainA}: approval, mint and first collect, about ${usd(c.gasA * 3)} in gas and 15 minutes.` },
      { cost: c.gasA * 2, text: `Route two organic swaps of about ${usd(Math.round(c.pos * 0.05))} through the same ${c.p.name} pool on different days, about ${usd(c.gasA * 2)} in gas total, so the wallet shows trader activity as well as LP activity.` },
      { cost: c.gasB * 3, text: `Open a second, smaller position of ${usd(Math.round(c.pos * 0.3))} on ${c.chainB} if the pair exists there; three calls at about ${usd(c.gasB * 3)} in gas. ${c.moveText}, so re-centre the range after any sharp move.` },
      { cost: c.gasA * 2, text: `Rebalance the ${c.p.name} position ${pick(c, 5, ['weekly', 'every week on the same day', 'weekly, on a fixed weekday'])}: collect fees and re-mint if the price left the range, about ${usd(c.gasA * 2)} in gas and 10 minutes a touch. An out-of-range position earns nothing, so this step is the plan, not housekeeping.` },
      { cost: 0, text: `Keep both ${c.p.name} position NFTs and the swap history in one wallet for the full ${8 + (c.h % 5)}-week run; volume and LP duration are the two numbers DEX retroactive drops most often weight.${c.wlText} About 5 minutes to check, no gas.` },
    ],
  };
};

const cdp: Playbook = (c) => ({
  weekly: pick(c, 9, [8, 10, 12]),
  steps: [
    { cost: 0, text: `Read ${c.p.name}'s collateral list, stability fee and liquidation penalty on ${c.chainA} first; it is ${c.ageText} with ${usdShort(c.p.tvl_usd)} locked. A CDP plan fails on liquidation, not on effort, so start with the risk page. About 20 minutes, no gas.` },
    { cost: c.gasA * 2, text: `Open a vault with ${usd(c.pos)} of the most liquid accepted collateral, keeping the collateral ratio at or above 250%; two calls, about ${usd(c.gasA * 2)} in gas and 10 minutes.` },
    { cost: c.gasA, text: `Mint about ${usd(Math.round(c.pos * 0.35))} of the stablecoin and hold half in the wallet; one call at about ${usd(c.gasA)} in gas. Do not leverage the mint into a loop on day one.` },
    { cost: c.gasA * 2, text: `Place ${usd(Math.round(c.pos * 0.15))} of the minted stablecoin in ${c.p.name}'s stability pool or savings module if one is offered, about ${usd(c.gasA * 2)} in gas; this is the position that most resembles the protocol's intended user.` },
    { cost: c.gasA, text: `Top up or repay a small amount weekly (about ${usd(c.gasA)} in gas) to keep the ratio comfortably above 250% as prices move; ${c.moveText}, so check the vault after any 5% collateral swing.` },
    { cost: 0, text: `Record the ${c.p.name} vault ID, ratio and minted amount; run the position for ${8 + (c.h % 5)} weeks and only close it slowly, repaying over two transactions rather than one.${c.wlText} About 8 minutes a week.` },
  ],
});

const curator: Playbook = (c) => ({
  weekly: pick(c, 9, [8, 10, 10]),
  steps: [
    { cost: 0, text: `Compare ${c.p.name}'s vaults on ${c.chainA} by curator strategy, asset and historical drawdown; it is ${c.ageText} at ${usdShort(c.p.tvl_usd)} TVL. Pick the vault whose risk statement you can actually explain. About 25 minutes, no gas.` },
    { cost: c.gasA * 2, text: `Deposit ${usd(Math.round(c.pos * 0.6))} into ${c.p.name}'s core vault: approval plus deposit, about ${usd(c.gasA * 2)} in gas and 10 minutes. Keep the vault shares in the depositing wallet.` },
    { cost: c.gasB * 2, text: `Place ${usd(Math.round(c.pos * 0.4))} in a second ${c.p.name} vault with a different risk profile, on ${c.chainB} if offered there, about ${usd(c.gasB * 2)} in gas, so the activity spans two strategies rather than one.` },
    { cost: c.gasA, text: `Claim or compound any ${c.p.name} vault rewards weekly, about ${usd(c.gasA)} in gas a touch; ${c.moveText}, so read the curator's weekly note before adding new money.` },
    { cost: c.gasA * 2, text: `Rotate a small slice of the ${c.p.name} position, about ${usd(Math.round(c.pos * 0.1))}, between vaults once a month (withdraw plus deposit, about ${usd(c.gasA * 2)} in gas) to register as an active allocator rather than a parked deposit.` },
    { cost: 0, text: `Log ${c.p.name} deposits per vault and hold for ${8 + (c.h % 5)} weeks; curator points programmes, where they exist, usually read deposit duration and diversity.${c.wlText} About 8 minutes a week, no gas beyond the touches above.` },
  ],
});

const rwa: Playbook = (c) => ({
  weekly: pick(c, 9, [5, 5, 8]),
  steps: [
    { cost: 0, text: `Read ${c.p.name}'s offering documents, eligible jurisdictions and minimums before anything else; it is ${c.ageText} at ${usdShort(c.p.tvl_usd)} TVL, and RWA access rules differ sharply by country. About 30 minutes, no gas.` },
    { cost: 0, text: `Complete ${c.p.name}'s KYC and allow-list process exactly once, with the wallet you will hold in; a second wallet later usually cannot inherit the verification. No gas, but allow ${pick(c, 4, ['one to three days', 'two to four days', 'up to a week'])} for approval.` },
    { cost: c.gasA * 2, text: `Subscribe ${usd(c.pos)} into the flagship tokenised asset on ${c.chainA}: approval plus subscription, about ${usd(c.gasA * 2)} in gas and 15 minutes once the window is open.` },
    { cost: c.gasA, text: `Claim the first ${c.p.name} distribution or interest payment on schedule, about ${usd(c.gasA)} in gas; holding through a full distribution cycle is the behaviour these protocols say they reward.` },
    { cost: 0, text: `Add a small top-up of ${usd(Math.round(c.pos * 0.2))} at the next subscription window rather than all at once; ${c.moveText}, and staggered entries read as an investor, not a snapshot grab. About 10 minutes plus that window's gas.` },
    { cost: 0, text: `Keep the ${c.p.name} KYC, subscription confirmations and distribution records together for ${8 + (c.h % 5)} weeks; if a governance or loyalty token follows, this paper trail is the position.${c.wlText}` },
  ],
});

const derivatives: Playbook = (c) => ({
  weekly: pick(c, 9, [20, 25, 30]),
  steps: [
    { cost: c.gasA, text: `Fund a ${c.p.name} account on ${c.chainA} with ${usd(c.pos)} of margin, about ${usd(c.gasA)} in gas for the deposit; the protocol is ${c.ageText} at ${usdShort(c.p.tvl_usd)} TVL, so start at the smallest size that still counts as real flow.` },
    { cost: c.gasA * 3, text: `Open and close three small positions in the first week, each under ${usd(Math.round(c.pos * 0.15))} notional and held for at least an hour; three touches at about ${usd(c.gasA * 3)} in gas. Small-and-often beats one large trade for fee and volume history.` },
    { cost: c.gasA * 2, text: `Trade on two different days each week after that, keeping leverage at or below 3x; about ${usd(c.gasA * 2)} in gas a week. ${c.moveText}, so cut size when volatility jumps rather than stopping entirely.` },
    { cost: c.gasB * 2, text: `If ${c.p.name} runs on ${c.chainB} as well, mirror one small trade a week there, about ${usd(c.gasB * 2)} in gas, so the flow is not single-chain.` },
    { cost: 0, text: `Withdraw and re-deposit a slice of the ${c.p.name} margin once a month; the round trip is cheap on ${c.chainA} (about ${usd(c.gasA * 2)} in gas) and shows the account is managed, not abandoned.` },
    { cost: 0, text: `Track cumulative ${c.p.name} volume, fees paid and open-interest share in a note over ${8 + (c.h % 5)} weeks; perps retroactive splits have historically read exactly those three numbers.${c.wlText}` },
  ],
});

const basis: Playbook = (c) => ({
  weekly: pick(c, 9, [12, 15, 15]),
  steps: [
    { cost: 0, text: `Read how ${c.p.name} builds its hedge (spot basket, perps short, or staked collateral) and what it charges in management and performance fees; it is ${c.ageText} at ${usdShort(c.p.tvl_usd)} TVL. About 20 minutes, no gas.` },
    { cost: c.gasA * 2, text: `Deposit ${usd(c.pos)} of the accepted stablecoin or ETH on ${c.chainA}: approval plus deposit, about ${usd(c.gasA * 2)} in gas and 10 minutes.` },
    { cost: c.gasA, text: `Claim or restake the first ${c.p.name} yield distribution on schedule, about ${usd(c.gasA)} in gas; a basis product's history is written by distributions held through, not deposits alone.` },
    { cost: c.gasB * 2, text: `Add ${usd(Math.round(c.pos * 0.3))} on ${c.chainB} if the same strategy is offered there, about ${usd(c.gasB * 2)} in gas, after the first distribution lands on ${c.chainA}.` },
    { cost: c.gasA, text: `Rebalance the ${c.p.name} position monthly: withdraw about 10% and re-deposit it a week later (about ${usd(c.gasA * 2)} in gas across both touches) so the position shows active management over ${8 + (c.h % 5)} weeks.` },
    { cost: 0, text: `Watch the reported funding rate and hedge ratio in ${c.p.name}'s dashboard weekly; ${c.moveText}, and a negative-funding month is the signal to pause additions, not to exit in a hurry.${c.wlText}` },
  ],
});

const bridge: Playbook = (c) => ({
  weekly: pick(c, 9, [10, 10, 12]),
  steps: [
    { cost: c.gasA + c.gasB, text: `Bridge ${usd(Math.round(c.pos * 0.4))} from ${c.chainA} to ${c.chainB} through ${c.p.name}, paying both sides' gas (about ${usd(c.gasA + c.gasB)} total) plus any quoted bridge fee; the protocol is ${c.ageText} at ${usdShort(c.p.tvl_usd)} TVL. About 15 minutes including the wait.` },
    { cost: c.gasB * 2, text: `Use the funds bridged through ${c.p.name} in one native app on ${c.chainB} the same day (a swap or a supply, about ${usd(c.gasB * 2)} in gas) so the trip ends in activity, not in a parked balance.` },
    { cost: c.gasB + c.gasA, text: `Bridge a smaller amount back the following week, about ${usd(c.gasA + c.gasB)} in gas; two-way flow across two weeks reads as a user, a one-way same-day round trip reads as a bot.` },
    { cost: c.gasA * 2, text: `Repeat with a different asset (ETH instead of a stablecoin, or the reverse) for about ${usd(Math.round(c.pos * 0.2))}, about ${usd(c.gasA * 2)} in gas on the source side; route diversity is what bridge points pages usually count.` },
    { cost: 0, text: `Keep a log of every ${c.p.name} hop — route, asset, amount and time — over ${8 + (c.h % 5)} weeks; if a token follows, this log is how you prove the flow was yours.${c.wlText}` },
    { cost: c.gasB, text: `Once a month, bridge on a third route if one is offered and do one native transaction at the far end, about ${usd(c.gasB)} in gas there; ${c.moveText}, so keep amounts modest while TVL is moving.` },
  ],
});

const restaking: Playbook = (c) => ({
  weekly: pick(c, 9, [8, 10, 12]),
  steps: [
    { cost: 0, text: `Read ${c.p.name}'s operator list, slashing conditions and withdrawal queue on ${c.chainA}; it is ${c.ageText} at ${usdShort(c.p.tvl_usd)} TVL, and restaking risk sits with the operators you pick. About 25 minutes, no gas.` },
    { cost: c.gasA * 2, text: `Stake ${usd(c.pos)} of ETH or the accepted LST: approval plus stake, about ${usd(c.gasA * 2)} in gas and 10 minutes. Split the stake across two operators rather than the default one.` },
    { cost: c.gasA, text: `Delegate or allocate the second half a week later, about ${usd(c.gasA)} in gas, so the position has two dated actions instead of one; operator diversity is the metric these dashboards display.` },
    { cost: c.gasA, text: `Claim ${c.p.name} rewards on the protocol's normal cadence, about ${usd(c.gasA)} in gas a claim; unclaimed rewards left for months read as neglect on most points pages.` },
    { cost: c.gasA * 2, text: `Add ${usd(Math.round(c.pos * 0.2))} after the first reward cycle, about ${usd(c.gasA * 2)} in gas; ${c.moveText}, so re-check the slashing terms before the top-up, not after.` },
    { cost: 0, text: `Hold the ${c.p.name} stake through ${8 + (c.h % 5)} weeks and through at least one full withdrawal-queue cycle on paper (know the exit time even if you never use it).${c.wlText} About 8 minutes a week of checking.` },
  ],
});

const yieldFarm: Playbook = (c) => ({
  weekly: pick(c, 9, [10, 12, 15]),
  steps: [
    { cost: 0, text: `Open ${c.p.name} on ${c.chainA} and rank its vaults by 30-day realised yield rather than headline APY; it is ${c.ageText} at ${usdShort(c.p.tvl_usd)} TVL. About 15 minutes of reading, no gas.` },
    { cost: c.gasA * 2, text: `Deposit ${usd(Math.round(c.pos * 0.7))} into ${c.p.name}'s steadiest vault: approval plus deposit, about ${usd(c.gasA * 2)} in gas and 10 minutes.` },
    { cost: c.gasB * 2, text: `Place the remaining ${usd(Math.round(c.pos * 0.3))} in a second ${c.p.name} vault, on ${c.chainB} if the strategy runs there, about ${usd(c.gasB * 2)} in gas, so yield history spans two strategies.` },
    { cost: c.gasA, text: `Compound weekly: harvest and re-deposit in one touch, about ${usd(c.gasA)} in gas. ${c.moveText}, so if TVL is falling, compound less often and watch the vault's underlying markets instead.` },
    { cost: c.gasA * 2, text: `Move about 10% between ${c.p.name} vaults once a month (withdraw plus deposit, about ${usd(c.gasA * 2)} in gas) to register active management across the ${8 + (c.h % 5)}-week run.` },
    { cost: 0, text: `Record ${c.p.name} deposits, harvests and realised yield per vault; if a token or points season follows, duration-weighted deposits are the usual input.${c.wlText} About 10 minutes a week.` },
  ],
});

const generic: Playbook = (c) => ({
  weekly: pick(c, 9, [10, 12, 15]),
  steps: [
    { cost: 0, text: `Read ${c.p.name}'s docs and find its core action on ${c.chainA} (the one thing a real user does weekly); it is ${c.ageText} at ${usdShort(c.p.tvl_usd)} TVL in the ${c.p.category ?? 'uncategorised'} category. About 20 minutes, no gas.` },
    { cost: c.gasA * 2, text: `Make the first real ${c.p.name} transaction with ${usd(Math.round(c.pos * 0.5))} of capital: typically an approval plus the core call, about ${usd(c.gasA * 2)} in gas and 10 minutes. Keep the position open afterwards.` },
    { cost: c.gasA, text: `Repeat the ${c.p.name} core action at a smaller size, about ${usd(Math.round(c.pos * 0.2))}, a few days later, about ${usd(c.gasA)} in gas; two dated actions in week one read very differently from one.` },
    { cost: c.gasB * 2, text: `If ${c.p.name} also runs on ${c.chainB}, mirror the core action there once, about ${usd(c.gasB * 2)} in gas; ${c.moveText}, so check both deployments are the official contracts first.` },
    { cost: c.gasA, text: `Return weekly for one small ${c.p.name} core action, about ${usd(c.gasA)} in gas a touch, across ${8 + (c.h % 5)} weeks; regularity over size is what most retroactive criteria end up measuring.` },
    { cost: 0, text: `Keep one wallet for ${c.p.name}, one note of dates and amounts, and any governance or feedback channels the team runs; showing up in those is cheap and occasionally counted.${c.wlText}` },
  ],
});

const PLAYBOOKS: Record<string, Playbook> = {
  Lending: lending,
  Dexs: dex,
  CDP: cdp,
  'CDP Manager': cdp,
  'Risk Curators': curator,
  'Onchain Capital Allocator': curator,
  RWA: rwa,
  Derivatives: derivatives,
  Options: derivatives,
  'Options Vault': derivatives,
  'Interest Rate Derivatives': derivatives,
  Synthetics: derivatives,
  'Prediction Market': derivatives,
  'Basis Trading': basis,
  Chain: bridge,
  'Cross Chain Bridge': bridge,
  Restaking: restaking,
  'Staking Pool': restaking,
  Yield: yieldFarm,
  'Yield Aggregator': yieldFarm,
  'Leveraged Farming': yieldFarm,
  Farm: yieldFarm,
  'Liquidity Manager': yieldFarm,
};

/** Build the six-step plan and its cost/time summary for one protocol. */
export function farmPlan(p: FarmInput): FarmPlan {
  const c = makeCtx(p);
  const book = PLAYBOOKS[p.category ?? ''] ?? generic;
  const { steps, weekly } = book(c);
  const setup = steps.reduce((sum, s) => sum + s.cost, 0);
  return {
    steps: steps.map((s) => s.text),
    summary: {
      setup_usd: Math.round(setup * 100) / 100,
      weekly_minutes: weekly,
      horizon_weeks: 8 + (c.h % 5),
    },
  };
}
