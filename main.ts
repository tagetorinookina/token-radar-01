// Token launch radar — entry point.
//
// Reads the sealed DefiLlama snapshot, ranks every protocol that records no
// token of its own by the value a launch would imply, attaches a priced farm
// plan to each, and writes the board, the dashboard data and the dossier the
// gate expects:
//
//   node main.ts --input /input/snapshot.json        (output: /output)
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// Standard library only. No network. Two runs write the same bytes: every
// number below is a pure function of the snapshot, and every list is sorted
// before it is written.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import {
  scoreBoard,
  type Snapshot,
  type ScoredProtocol,
} from './lib/model.ts';
import { buildFarmPlan } from './lib/farm.ts';

function arg(name: string, fallback: string): string {
  const argv = process.argv.slice(2);
  const at = argv.indexOf(`--${name}`);
  return at >= 0 && argv[at + 1] ? argv[at + 1] : fallback;
}

const inputArg = arg('input', '/input');
if (!existsSync(inputArg)) {
  process.stderr.write(
    `token radar: no snapshot at ${inputArg}: pass --input <snapshot.json|directory> or mount the sealed /input\n`,
  );
  process.exit(1);
}
const inputFile = statSync(inputArg).isDirectory()
  ? join(inputArg, 'snapshot.json')
  : inputArg;
if (!existsSync(inputFile)) {
  process.stderr.write(
    `token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`,
  );
  process.exit(1);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const here = dirname(fileURLToPath(import.meta.url));

const snapshot = JSON.parse(readFileSync(inputFile, 'utf8')) as Snapshot;
const { scored, traded, stats } = scoreBoard(snapshot);

interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  category: string | null;
  tvl_usd: number;
  change_7d: number | null;
  watchlist: boolean;
  farm_steps: string[];
}

const boardRows: BoardRow[] = [];
const detailRows: unknown[] = [];

scored.forEach((s: ScoredProtocol, i: number) => {
  const p = s.protocol;
  const plan = buildFarmPlan(p, s.factors.age_days, s.watchlist);
  boardRows.push({
    slug: p.slug,
    name: p.name,
    rank: i + 1,
    implied_value_usd: s.implied_value_usd,
    category: p.category,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    watchlist: s.watchlist,
    farm_steps: plan.steps.map((step) => step.text),
  });
  detailRows.push({
    slug: p.slug,
    name: p.name,
    rank: i + 1,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    implied_value_usd: s.implied_value_usd,
    watchlist: s.watchlist,
    factors: s.factors,
    farm: {
      total_cost_usd: plan.total_cost_usd,
      weekly_minutes: plan.weekly_minutes,
      horizon_weeks: plan.horizon_weeks,
      steps: plan.steps,
    },
  });
});

mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, 'board.json'),
  `${JSON.stringify({
    as_of: snapshot.as_of,
    source: snapshot.source,
    model:
      'implied = tvl_usd x category multiple (median mcap/TVL of token-bearing peers measured from this snapshot) x momentum (change_7d) x track record (days listed without a token) x footprint (chain count)',
    rows: boardRows,
  })}\n`,
);

const data = {
  stats,
  rows: detailRows,
  traded: traded.map((p) => ({
    slug: p.slug,
    name: p.name,
    symbol: p.symbol,
    category: p.category,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd,
  })),
};
writeFileSync(join(out, 'data.js'), `window.RADAR_DATA = ${JSON.stringify(data)};\n`);

function copyTree(from: string, to: string): string[] {
  const names: string[] = [];
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from).sort()) {
    const path = join(from, name);
    if (statSync(path).isDirectory()) {
      for (const inner of copyTree(path, join(to, name))) {
        names.push(`${name}/${inner}`);
      }
    } else {
      copyFileSync(path, join(to, name));
      names.push(name);
    }
  }
  return names;
}

copyTree(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyTree(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length === 0) {
  process.stderr.write('token radar: screenshots/ is empty: the dossier needs 3 to 4 images\n');
  process.exit(1);
}

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 512 * 1024 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

process.stdout.write(
  `token radar: ${boardRows.length} pre-token protocols ranked (${stats.watchlist_covered}/${stats.watchlist_total} watchlist), ${traded.length} already trading, as of ${snapshot.as_of}\n`,
);
