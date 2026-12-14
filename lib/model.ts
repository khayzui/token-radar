// LAUNCH RADAR's model: one sealed snapshot in, one ranked pre-token board out.
//
// The board ranks every protocol the snapshot records with no token (no market cap, no CoinGecko id,
// no symbol), minus the products of tokens that already trade (bridges, liquid staking, wrapped or
// staked products, exchange products, versioned pools): those are not launches still to come. The
// house watchlist is the floor and is covered in full; the radar adds every other pre-token protocol
// the snapshot carries, at any size, because a launch worth farming is often found below the floor.
//
// Implied value is priced from the snapshot's own market. The snapshot's live-token protocols show
// what the market pays per dollar of TVL, category by category; a pre-token protocol is priced at its
// category's comparable multiple, shrunk toward the market-wide median when the category has few
// traded peers, then adjusted for its own seven-day momentum, how long it has run with no token, and
// how many chains it spans:
//
//   multiple   = shrink(category median mcap/TVL of live peers, global median, k = 4), clamped
//   momentum   = 1 + clamp(change_7d, -50, 100) / 100 x 0.35
//   maturity   = 0.55 + 0.45 x min(age_days, 1095) / 1095        (age unknown: 300 days)
//   breadth    = 1 + min(chains - 1, 10) x 0.01
//   implied    = max(1, round(tvl_usd x multiple x momentum x maturity x breadth))
//
// The p25/p75 of the same category multiples give an implied range, so every value carries its own
// uncertainty. A separate Signal Score (0-100) grades launch readiness from size, momentum, maturity,
// chain breadth and whether the category has token precedent; the verdict reads FARM NOW, WATCH or
// LONG SHOT, and every row lists its risk flags in plain words. No protocol name is special-cased:
// the same functions score every row, and the dashboard recomputes each row from these inputs.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, stated in the dashboard so a reader can re-derive every number. */
export interface ModelConstants {
  shrink_k: number;
  multiple_min: number;
  multiple_max: number;
  momentum_weight: number;
  momentum_floor: number;
  momentum_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_per_chain: number;
  breadth_max_chains: number;
}

export const MODEL: ModelConstants = {
  shrink_k: 4,
  multiple_min: 0.02,
  multiple_max: 2.5,
  momentum_weight: 0.35,
  momentum_floor: -50,
  momentum_cap: 100,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1095,
  unknown_age_days: 300,
  breadth_per_chain: 0.01,
  breadth_max_chains: 10,
};

/** The model's version label: the dashboard names it beside every value it explains. */
export const MODEL_VERSION = 'launch-radar-2';

/** How many live-token protocols the Market comps view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row, with the model's workings and the farm plan. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  signal_score: number;
  verdict: 'FARM NOW' | 'WATCH' | 'LONG SHOT';
  risk_flags: string[];
  model: {
    category_multiple: number;
    category_peers: number;
    global_multiple: number;
    momentum_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the comps view shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** One category's comparable multiples, from the snapshot's live-token protocols. */
export interface CategoryComp {
  category: string;
  peers: number;
  median: number;
  p25: number;
  p75: number;
  multiple: number;
  live_share: number;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  protocols_scanned: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  farm_now_size: number;
  live_size: number;
  global_multiple: number;
  global_p25: number;
  global_p75: number;
  comps: CategoryComp[];
  rows: BoardRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** Categories that are products of a token that already trades, never a launch still to come. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** A name carrying one of these words is a wrapped or staked product, not a future launch. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;
/** Exchange products begin with the exchange's name. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** Whether a protocol is one the board may rank: pre-token, and not a product of a traded token. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || PRODUCT_WORD.test(p.name) || EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** The median of a non-empty list. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The q-quantile (0..1) of a non-empty list, nearest-rank. */
function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = clamp(Math.round(q * (sorted.length - 1)), 0, sorted.length - 1);
  return sorted[at]!;
}

/** The comparable multiples the snapshot's live-token protocols support, by category. */
export function categoryComps(snapshot: Snapshot, model: ModelConstants = MODEL): { global: number; globalP25: number; globalP75: number; comps: CategoryComp[]; byCategory: Map<string, CategoryComp> } {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const allRatios = live.map((p) => p.mcap_usd! / p.tvl_usd);
  const global = live.length > 0 ? median(allRatios) : 0.25;
  const globalP25 = live.length > 0 ? quantile(allRatios, 0.25) : global;
  const globalP75 = live.length > 0 ? quantile(allRatios, 0.75) : global;
  const ratios = new Map<string, number[]>();
  const totals = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const cat = p.category ?? 'Uncategorized';
    totals.set(cat, (totals.get(cat) ?? 0) + 1);
  }
  for (const p of live) {
    const cat = p.category ?? 'Uncategorized';
    const list = ratios.get(cat) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    ratios.set(cat, list);
  }
  const comps: CategoryComp[] = [];
  const byCategory = new Map<string, CategoryComp>();
  for (const [cat, list] of ratios) {
    const med = median(list);
    const shrunk = clamp((list.length * med + model.shrink_k * global) / (list.length + model.shrink_k), model.multiple_min, model.multiple_max);
    const comp: CategoryComp = {
      category: cat,
      peers: list.length,
      median: round4(med),
      p25: round4(quantile(list, 0.25)),
      p75: round4(quantile(list, 0.75)),
      multiple: round4(shrunk),
      live_share: round4(list.length / Math.max(1, totals.get(cat) ?? list.length)),
    };
    comps.push(comp);
    byCategory.set(cat, comp);
  }
  comps.sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  return { global: round4(global), globalP25: round4(globalP25), globalP75: round4(globalP75), comps, byCategory };
}

/** The momentum multiplier from seven-day TVL change; unreported growth is neutral, never invented. */
export function momentumMult(change7d: number | null, model: ModelConstants = MODEL): number {
  const growth = clamp(change7d ?? 0, model.momentum_floor, model.momentum_cap);
  return 1 + (growth / 100) * model.momentum_weight;
}

/** The maturity multiplier: a protocol that has run longer with no token is priced nearer full value. */
export function maturityMult(age: number | null, model: ModelConstants = MODEL): number {
  const days = age ?? model.unknown_age_days;
  return model.maturity_floor + (Math.min(Math.max(days, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
}

/** The chain-breadth multiplier: a protocol live on more chains carries a wider future holder base. */
export function breadthMult(chains: string[], model: ModelConstants = MODEL): number {
  return 1 + Math.min(Math.max(chains.length - 1, 0), model.breadth_max_chains) * model.breadth_per_chain;
}

/** One protocol priced: its comparable multiple, the three adjustments, and the implied range. */
export function priceProtocol(p: SnapshotProtocol, asOf: string, comp: CategoryComp | undefined, global: number, globalP25: number, globalP75: number, model: ModelConstants = MODEL): { implied: number; low: number; high: number; multiple: number; peers: number; momentum: number; maturity: number; breadth: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const multiple = comp ? comp.multiple : clamp(global, model.multiple_min, model.multiple_max);
  const momentum = momentumMult(p.change_7d, model);
  const maturity = maturityMult(age, model);
  const breadth = breadthMult(p.chains, model);
  const at = (mult: number): number => Math.max(1, Math.round(p.tvl_usd * mult * momentum * maturity * breadth));
  // The range blends the category's own quartiles with the market's, by the same shrinkage: a
  // category with no traded peers still carries the market's spread, never a single point.
  const peers = comp ? comp.peers : 0;
  const blend = (catQ: number, globalQ: number): number => clamp((peers * clamp(catQ, model.multiple_min, model.multiple_max) + model.shrink_k * globalQ) / (peers + model.shrink_k), model.multiple_min, model.multiple_max);
  const lowMult = blend(comp ? comp.p25 : globalP25, globalP25);
  const highMult = blend(comp ? comp.p75 : globalP75, globalP75);
  return { implied: at(multiple), low: at(lowMult), high: at(highMult), multiple, peers, momentum, maturity, breadth, age };
}

/** The launch-readiness score, 0-100: size, momentum, maturity, breadth, category token precedent. */
export function signalScore(p: SnapshotProtocol, age: number | null, comp: CategoryComp | undefined): { score: number; verdict: BoardRow['verdict'] } {
  const sizePts = clamp(((Math.log10(Math.max(p.tvl_usd, 1)) - 6.7) / (9.5 - 6.7)) * 30, 0, 30);
  const momentumPts = p.change_7d === null ? 8 : clamp(((clamp(p.change_7d, -30, 30) + 30) / 60) * 20, 0, 20);
  let maturityPts: number;
  if (age === null) maturityPts = 10;
  else if (age < 90) maturityPts = 6;
  else if (age < 180) maturityPts = 12;
  else if (age <= 900) maturityPts = 20;
  else maturityPts = 16;
  const breadthPts = p.chains.length >= 6 ? 15 : p.chains.length >= 3 ? 12 : p.chains.length === 2 ? 8 : 4;
  const precedentPts = comp === undefined || comp.peers === 0 ? 3 : 6 + 9 * clamp(comp.live_share, 0, 1);
  const score = Math.round(clamp(sizePts + momentumPts + maturityPts + breadthPts + precedentPts, 0, 100));
  const verdict: BoardRow['verdict'] = score >= 68 ? 'FARM NOW' : score >= 45 ? 'WATCH' : 'LONG SHOT';
  return { score, verdict };
}

/** The plain-words reasons to be careful with one protocol, from its own record. */
export function riskFlags(p: SnapshotProtocol, age: number | null, comp: CategoryComp | undefined): string[] {
  const flags: string[] = [];
  if (p.change_7d !== null && p.change_7d < -12) flags.push(`TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in 7 days — momentum is against you`);
  if (p.change_7d === null) flags.push('Seven-day growth is unreported in the snapshot');
  if (age !== null && age < 60) flags.push(`Listed only ${age} days ago — little track record`);
  if (age === null) flags.push('Listing date unknown — age cannot be verified from the snapshot');
  if (p.chains.length <= 1) flags.push('Single-chain — one chain incident can strand the position');
  if (comp === undefined || comp.peers === 0) flags.push('No live-token precedent in its category — the multiple is the market median, not a peer price');
  if (p.tvl_usd < 25_000_000) flags.push('TVL under $25M — thin exit if the protocol stumbles');
  return flags;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const { global, globalP25, globalP75, byCategory } = categoryComps(snapshot, model);
  const watchlist = new Set(snapshot.watchlist);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names is ranked, whatever else the radar adds.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The radar proper: every other rankable pre-token protocol in the snapshot, at any size.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => {
    const comp = byCategory.get(p.category ?? 'Uncategorized');
    const priced = priceProtocol(p, snapshot.as_of, comp, global, globalP25, globalP75, model);
    const signal = signalScore(p, priced.age, comp);
    return { p, comp, priced, signal };
  });
  scored.sort((a, b) => b.priced.implied - a.priced.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    on_watchlist: watchlist.has(s.p.slug),
    age_days: s.priced.age,
    implied_value_usd: s.priced.implied,
    implied_low_usd: s.priced.low,
    implied_high_usd: s.priced.high,
    signal_score: s.signal.score,
    verdict: s.signal.verdict,
    risk_flags: riskFlags(s.p, s.priced.age, s.comp),
    model: {
      category_multiple: round4(s.priced.multiple),
      category_peers: s.priced.peers,
      global_multiple: global,
      momentum_multiplier: round4(s.priced.momentum),
      maturity_multiplier: round4(s.priced.maturity),
      breadth_multiplier: round4(s.priced.breadth),
      age_days: s.priced.age,
    },
    farm_steps: farmSteps(s.p, s.priced.age, s.signal.verdict, s.priced.implied).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's TVL and the radar's verdict. */
function capitalFor(p: SnapshotProtocol, verdict: BoardRow['verdict']): number {
  let capital = p.tvl_usd >= 1_000_000_000 ? 250 : p.tvl_usd >= 300_000_000 ? 150 : p.tvl_usd >= 100_000_000 ? 100 : p.tvl_usd >= 25_000_000 ? 75 : 50;
  if (verdict === 'LONG SHOT') capital = Math.max(25, Math.round(capital / 2));
  return capital;
}

/** How long to hold, from the protocol's age and verdict: younger, weaker signals get a longer window. */
function holdDaysFor(age: number | null, verdict: BoardRow['verdict']): number {
  let hold = age === null ? 45 : age < 180 ? 60 : age < 365 ? 45 : 30;
  if (verdict === 'LONG SHOT') hold += 15;
  return hold;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('risk curator') || c.includes('curator') || c.includes('allocator') || c.includes('capital alloc')) return `Deposit $${capital} of USDC into a ${name}-curated vault on ${chain} and keep the vault shares in the farm wallet.`;
  if (c.includes('rwa')) return `Mint or buy $${capital} of ${name}'s yield asset on ${chain} and hold it; RWA points usually weight holding time over churn.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('cdp')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it so both sides of the market see activity.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('basis')) return `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain} and keep the LP position open.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC onto ${name} and use it in two of the chain's native apps, so the wallet reads as a chain user, not a tourist.`;
  if (c.includes('payment')) return `Route $${capital} through ${name} as a real payment to a second wallet you control, then route it back a week later.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active for its full term.`;
  if (c.includes('restak') || c.includes('staking pool') || c.includes('staking')) return `Stake $${capital} of the staking asset through ${name} on ${chain} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small, hedged position rather than a directional bet.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and place one small market position you can afford to lose entirely.`;
  if (c.includes('stable') || c.includes('wrapper')) return `Mint or wrap $${capital} through ${name} on ${chain} and hold the resulting asset in the farm wallet.`;
  if (c.includes('governance')) return `Take a $${capital} position on ${name} and join its governance or incentive program with the same wallet.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The weekly qualifying action that keeps a position visible to a snapshot. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Each week, top up or partially repay the position once so the wallet shows continuing use, not a single deposit.';
  if (c.includes('dex') || c.includes('basis')) return 'Each week, add or remove a small amount of liquidity once so the LP position shows continuing use.';
  if (c.includes('chain')) return 'Each week, make one small transaction in a different app on the chain so the wallet reads as an active user.';
  if (c.includes('curator') || c.includes('allocator') || c.includes('rwa') || c.includes('yield')) return 'Each week, add a small top-up or claim and restake any yield so the vault position shows continuing use.';
  return 'Each week, make one small qualifying action — a deposit, a swap, a vote or a top-up — so the wallet shows continuing use.';
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time, derived from the
 * protocol's own record (category, chains, TVL, age) and the radar's verdict. The risk step is
 * written from the row's own flags, so a falling protocol is farmed smaller and watched closer.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, verdict: BoardRow['verdict'], implied: number): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p, verdict);
  const hold = holdDaysFor(age, verdict);
  const gas = capital >= 150 ? 8 : 4;
  const riskStep: FarmStep =
    p.change_7d !== null && p.change_7d < -12
      ? {
          text: `TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the last 7 days: start at half size ($${Math.max(25, Math.round(capital / 2))}), and only add the rest if TVL stops falling for two straight weeks.`,
          cost: 'the same capital, split in two',
          time: '5 minutes a week to recheck',
        }
      : age !== null && age < 60
        ? {
            text: `This protocol listed only ${age} days ago: keep the position small, verify the contract address from the protocol's own site before every deposit, and never approve unlimited spending.`,
            cost: 'no extra cost, only care',
            time: '5 minutes before each deposit',
          }
        : {
            text: `Set a weekly exit check: if TVL drops more than 25% from your entry week, or the protocol announces a token with no user allocation, unwind the position and keep the log.`,
            cost: 'about $3 of gas to exit',
            time: '5 minutes a week',
          };
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline. Never farm from the wallet that holds your savings.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p),
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot; the radar prices ${p.name} at an implied $${implied.toLocaleString('en-US')} if its record holds.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    riskStep,
    {
      text: `Once a month, open the protocol's own points or rewards page and confirm the wallet is credited; claim only from links the protocol itself publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes a month',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log, so you can repeat the position, prove it, or unwind it without guessing.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the Market comps view: the market's own values. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const { global, globalP25, globalP75, comps } = categoryComps(snapshot, model);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    protocols_scanned: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.on_watchlist).length,
    farm_now_size: board.filter((r) => r.verdict === 'FARM NOW').length,
    live_size: live.length,
    global_multiple: global,
    global_p25: globalP25,
    global_p75: globalP75,
    comps,
    rows: board,
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, farm steps, values. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows: the gate wants at least 100`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
