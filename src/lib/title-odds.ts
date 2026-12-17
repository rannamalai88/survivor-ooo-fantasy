// =============================================================================
// lib/title-odds.ts — each manager's chance of winning the league championship
// =============================================================================
// A Monte Carlo simulation of the rest of the season, run in the browser from
// the same rows the Standings page reads. Read-only; nothing is written.
//
// It starts from the state after the last SCORED episode and plays out every
// later episode many times. Each run then scores the championship with the
// real rules (rankAndShare, resolveFixture, scoreQuinfecta from lib/scoring.ts)
// so the odds always follow the rules the league is actually scored under.
//
// What each run assumes:
//   - Survivors: the ones still in the game go out in a uniformly random order.
//     Every remaining non-finale episode sends one home; the finale crowns one
//     winner from whoever is left. (No survivor is assumed to be a favourite.)
//   - Cards: each remaining card is drawn from a normal distribution around that
//     manager's season average, pulled toward the league average
//     (CARD_SHRINK_WEEKS weeks' worth of league-average cards are blended in),
//     with the league's week-to-week spread. Rounded to whole points.
//   - Chips: a chip already played on a locked card is used as played. A manager
//     who still holds Double Fixture (or else Point Shield) is assumed to play it
//     on the last card episode a chip is allowed. Hedge / Triple Down are not
//     modelled (they change a card total, which the spread already covers).
//   - Pool: an Active manager picks a random remaining survivor each week and
//     drowns if that survivor goes home (Dynasty Idol saves the holder once).
//     A Drowned manager makes a random backdoor guess and is Active again if it
//     hits. Everybody submits a pick. Burnt managers are skipped.
//   - Quinfecta: once the finale locks, each manager's real prediction is used.
//     Before that, nobody else's prediction may be fetched (privacy rule), so
//     each manager is given a random guess — i.e. the Quinfecta is a coin-flip
//     game that everyone enters equally.
//   - Overall ties (championship points, then card points) split the title.
//
// The random generator is seeded, so the same data always gives the same odds.
// =============================================================================

import { supabase } from './supabase/client';
import { SEASON_ID, CHIP_FIRST_EP, CHIP_LAST_EP, WEIGHTS, placeFromEliminationOrder, isRulesVersion, type PickChip, type RulesVersion } from './constants';
import { rankAndShare, resolveFixture, scoreQuinfecta } from './scoring';
import { loadStandings, type Standings } from './standings';

export const ODDS_SIMULATIONS = 20_000;
const CARD_SHRINK_WEEKS = 3;
const SEED = 51;

export interface ManagerOdds {
  title: number;      // 0–1, share of runs won (ties split)
  podium: number;     // 0–1, share of runs finishing top 3
  avgRank: number;    // mean overall rank
}

export interface TitleOdds {
  byManager: Record<string, ManagerOdds>;
  simulations: number;
  throughEpisode: number;   // last scored episode the simulation starts from
  decided: boolean;         // season over: odds are just the final result
}

const TTL_MS = 30_000;
let cached: { at: number; promise: Promise<TitleOdds | null> } | null = null;

export function invalidateTitleOdds() { cached = null; }

/** null when there's nothing to simulate yet (no scored episode). */
export function loadTitleOdds(force = false): Promise<TitleOdds | null> {
  if (!force && cached && Date.now() - cached.at < TTL_MS) return cached.promise;
  const promise = fetchAndSimulate(force);
  cached = { at: Date.now(), promise };
  promise.catch(() => { cached = null; });
  return promise;
}

export const fmtOdds = (p: number) =>
  p <= 0 ? '0%' : p >= 1 ? '100%' : p < 0.005 ? '<1%' : p > 0.995 ? '>99%' : `${Math.round(p * 100)}%`;

// --- data ------------------------------------------------------------------------

interface EpisodeLite { number: number; h2h_round: number | null; is_finale: boolean; status: string; lock_at: string; rules_version: number }

async function fetchAndSimulate(force: boolean): Promise<TitleOdds | null> {
  const standings = await loadStandings(force);
  const lastScored = standings.scoredEpisodes[standings.scoredEpisodes.length - 1];
  if (!lastScored) return null;

  const nowIso = new Date().toISOString();
  const [epRes, fxRes, svRes] = await Promise.all([
    supabase.from('episodes').select('number, h2h_round, is_finale, status, lock_at, rules_version').eq('season_id', SEASON_ID).order('number'),
    supabase.from('fixtures').select('round, manager_a, manager_b').eq('season_id', SEASON_ID),
    supabase.from('survivors').select('id, is_active, is_playable, eliminated_episode, elimination_order').eq('season_id', SEASON_ID),
  ]);
  if (epRes.error) throw epRes.error;
  if (fxRes.error) throw fxRes.error;
  if (svRes.error) throw svRes.error;
  const episodes = (epRes.data || []) as EpisodeLite[];
  const finale = episodes.find(e => e.is_finale) ?? episodes[episodes.length - 1];

  // Privacy: other managers' picks are only read for episodes that have locked.
  const locked = episodes.filter(e => e.lock_at && e.lock_at <= nowIso).map(e => e.number);
  const [chipRes, quinRes] = await Promise.all([
    locked.length
      ? supabase.from('weekly_picks').select('manager_id, episode, chip').eq('season_id', SEASON_ID).in('episode', locked).not('chip', 'is', null)
      : Promise.resolve({ data: [], error: null }),
    finale && locked.includes(finale.number)
      ? supabase.from('quinfecta_predictions').select('manager_id, place_1_id, place_2_id, place_3_id, place_4_id, place_5_id').eq('season_id', SEASON_ID)
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (chipRes.error) throw chipRes.error;
  if (quinRes.error) throw quinRes.error;

  // The Quinfecta is scored under the finale's rules version, like the engine does.
  if (!isRulesVersion(finale?.rules_version)) throw new Error(`The finale has an unknown rules_version (${finale?.rules_version ?? 'missing'})`);

  return simulate({
    standings, episodes, lastScored, finaleNumber: finale?.number ?? lastScored, quinfectaRules: finale.rules_version,
    fixtures: (fxRes.data || []) as { round: number; manager_a: string; manager_b: string }[],
    survivors: (svRes.data || []) as SurvivorLite[],
    chips: (chipRes.data || []) as { manager_id: string; episode: number; chip: PickChip }[],
    quinfecta: quinRes.data as QuinRow[] | null,
  });
}

interface SurvivorLite { id: string; is_active: boolean; is_playable: boolean | null; eliminated_episode: number | null; elimination_order: number | null }
interface QuinRow { manager_id: string; place_1_id: string | null; place_2_id: string | null; place_3_id: string | null; place_4_id: string | null; place_5_id: string | null }

interface SimInput {
  standings: Standings;
  episodes: EpisodeLite[];
  lastScored: number;
  finaleNumber: number;
  quinfectaRules: RulesVersion;
  fixtures: { round: number; manager_a: string; manager_b: string }[];
  survivors: SurvivorLite[];
  chips: { manager_id: string; episode: number; chip: PickChip }[];
  quinfecta: QuinRow[] | null;
}

// --- simulation ------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulate(input: SimInput): TitleOdds {
  const { standings, episodes, lastScored, finaleNumber, quinfectaRules, fixtures, survivors, chips, quinfecta } = input;
  const rows = standings.rows;
  const ids = rows.map(r => r.managerId);
  const n = ids.length;

  const remaining = episodes.filter(e => e.number > lastScored && e.number <= finaleNumber);
  const byManager: Record<string, ManagerOdds> = {};

  // Season over: report the final table as certainty.
  if (remaining.length === 0) {
    const top = rows.filter(r => r.rank === 1);
    for (const r of rows) byManager[r.managerId] = {
      title: r.rank === 1 ? 1 / Math.max(top.length, 1) : 0,
      podium: r.rank !== null && r.rank <= 3 ? 1 : 0,
      avgRank: r.rank ?? n,
    };
    return { byManager, simulations: 0, throughEpisode: lastScored, decided: true };
  }

  // Survivors as of the last scored episode (anything later is simulated, so a
  // pull that ran ahead of Calculate doesn't half-count).
  const playable = survivors.filter(s => s.is_playable !== false);
  const stillIn = playable.filter(s => s.is_active || (s.eliminated_episode !== null && s.eliminated_episode > lastScored)).map(s => s.id);
  const knownPlace: Record<string, number> = {};
  for (const s of playable) {
    if (!stillIn.includes(s.id) && s.elimination_order) knownPlace[s.id] = placeFromEliminationOrder(s.elimination_order);
  }

  // Cards: shrunk mean per manager, league spread.
  const allCards = rows.flatMap(r => Object.values(r.cards));
  const leagueMean = allCards.length ? allCards.reduce((a, b) => a + b, 0) / allCards.length : 0;
  const resid: number[] = [];
  const cardMean: Record<string, number> = {};
  for (const r of rows) {
    const v = Object.values(r.cards);
    const own = v.length ? v.reduce((a, b) => a + b, 0) / v.length : leagueMean;
    for (const x of v) resid.push(x - own);
    cardMean[r.managerId] = (own * v.length + leagueMean * CARD_SHRINK_WEEKS) / (v.length + CARD_SHRINK_WEEKS);
  }
  const sd = resid.length > 1 ? Math.sqrt(resid.reduce((a, b) => a + b * b, 0) / (resid.length - 1)) : 10;

  // Chips on the remaining card episodes.
  const cardEps = remaining.filter(e => e.h2h_round && !e.is_finale);
  const lastChipEp = [...cardEps].reverse().find(e => e.number >= CHIP_FIRST_EP && e.number <= CHIP_LAST_EP)?.number ?? null;
  const usedBefore = new Map<string, Set<PickChip>>();
  const played = new Map<string, PickChip>(); // `${manager}:${episode}` → chip on a locked remaining card
  for (const c of chips) {
    if (c.episode <= lastScored) {
      if (!usedBefore.has(c.manager_id)) usedBefore.set(c.manager_id, new Set());
      usedBefore.get(c.manager_id)!.add(c.chip);
    } else played.set(`${c.manager_id}:${c.episode}`, c.chip);
  }
  const lockedRemaining = new Set(remaining.filter(e => e.lock_at && e.lock_at <= new Date().toISOString()).map(e => e.number));
  const chipFor = (m: string, ep: number): PickChip | null => {
    if (lockedRemaining.has(ep)) {
      const c = played.get(`${m}:${ep}`) ?? null;
      return c === 'double_fixture' || c === 'point_shield' ? c : null;
    }
    if (ep !== lastChipEp) return null;
    const used = usedBefore.get(m) ?? new Set<PickChip>();
    for (const c of played.entries()) if (c[0].startsWith(`${m}:`)) used.add(c[1]);
    if (!used.has('double_fixture')) return 'double_fixture';
    if (!used.has('point_shield')) return 'point_shield';
    return null;
  };
  const chipPlan = new Map<string, PickChip | null>();
  for (const e of cardEps) for (const m of ids) chipPlan.set(`${m}:${e.number}`, chipFor(m, e.number));

  const fixturesByRound = new Map<number, { manager_a: string; manager_b: string }[]>();
  for (const f of fixtures) {
    if (!fixturesByRound.has(f.round)) fixturesByRound.set(f.round, []);
    fixturesByRound.get(f.round)!.push(f);
  }

  const quinByManager = new Map<string, (string | null)[]>();
  for (const q of quinfecta || []) quinByManager.set(q.manager_id, [q.place_1_id, q.place_2_id, q.place_3_id, q.place_4_id, q.place_5_id]);
  const useRealQuinfecta = quinfecta !== null;

  const rand = mulberry32(SEED);
  const normal = () => {
    const u = 1 - rand(), v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const shuffle = <T,>(arr: T[]) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };

  const titleShare: Record<string, number> = {}, podium: Record<string, number> = {}, rankSum: Record<string, number> = {};
  for (const m of ids) { titleShare[m] = 0; podium[m] = 0; rankSum[m] = 0; }

  const base = rows.map(r => ({
    id: r.managerId, h2h: r.h2hPoints, raw: r.rawCardPoints, weeks: r.weeksSurvived,
    pool: r.poolStatus, idolLeft: r.hasIdol && !r.idolUsed,
  }));

  for (let run = 0; run < ODDS_SIMULATIONS; run++) {
    // Survivor elimination order for the rest of the season (first out first).
    const order = shuffle(stillIn);
    const bootsByEp = new Map<number, string[]>();
    let k = 0;
    for (const e of remaining) {
      const isFinale = e.number === finaleNumber;
      const count = isFinale ? Math.max(order.length - k - 1, 0) : Math.min(1, Math.max(order.length - k - 1, 0));
      bootsByEp.set(e.number, order.slice(k, k + count));
      k += count;
    }
    const place: Record<string, number> = { ...knownPlace };
    order.forEach((id, i) => { place[id] = order.length - i; });

    const st = base.map(b => ({ ...b }));
    const sIdx = new Map(st.map((s, i) => [s.id, i]));
    let alive = [...stillIn];

    for (const e of remaining) {
      // Cards + fixture
      if (e.h2h_round && !e.is_finale) {
        const card: Record<string, number> = {};
        for (const m of ids) card[m] = Math.round(cardMean[m] + sd * normal());
        for (const f of fixturesByRound.get(e.h2h_round) || []) {
          const a = st[sIdx.get(f.manager_a)!], b = st[sIdx.get(f.manager_b)!];
          if (!a || !b) continue;
          const res = resolveFixture(card[a.id], card[b.id], chipPlan.get(`${a.id}:${e.number}`) ?? null, chipPlan.get(`${b.id}:${e.number}`) ?? null);
          a.h2h += res.a.points; b.h2h += res.b.points;
        }
        for (const s of st) s.raw += card[s.id];
      }
      // Pool
      const boots = new Set(bootsByEp.get(e.number) || []);
      if (alive.length) {
        for (const s of st) {
          if (s.pool === 'burnt') continue;
          const pick = alive[Math.floor(rand() * alive.length)];
          if (s.pool === 'active') {
            if (!boots.has(pick)) s.weeks += 1;
            else if (s.idolLeft) { s.idolLeft = false; s.weeks += 1; }
            else s.pool = 'drowned';
          } else if (s.pool === 'drowned' && boots.has(pick)) {
            s.pool = 'active';
          }
        }
      }
      alive = alive.filter(id => !boots.has(id));
    }

    // Quinfecta
    const top5 = Object.entries(place).filter(([, p]) => p <= 5).sort((a, b) => a[1] - b[1]).map(([id]) => id);
    const contenders = stillIn.length >= 5 ? stillIn : [...stillIn, ...top5.filter(id => !stillIn.includes(id))];
    const quin: Record<string, number> = {};
    for (const s of st) {
      const pred = useRealQuinfecta ? (quinByManager.get(s.id) ?? [null, null, null, null, null]) : shuffle(contenders).slice(0, 5);
      quin[s.id] = scoreQuinfecta(pred, place, quinfectaRules).total;
    }

    // Championship, exactly as calculate scores it
    const fantasy = new Map(rankAndShare(st, s => [s.h2h, s.raw]).map(r => [r.item.id, r.curvePoints]));
    const pool = new Map(rankAndShare(st, s => [s.weeks]).map(r => [r.item.id, r.curvePoints]));
    const qn = new Map(rankAndShare(st, s => [quin[s.id]]).map(r => [r.item.id, r.curvePoints]));
    const totals = st.map(s => ({
      id: s.id, raw: s.raw,
      champ: fantasy.get(s.id)! * WEIGHTS.fantasy + pool.get(s.id)! * WEIGHTS.pool + qn.get(s.id)! * WEIGHTS.quinfecta,
    }));
    const overall = rankAndShare(totals, t => [Math.round(t.champ * 100), t.raw]);
    const winners = overall.filter(o => o.rank === 1);
    for (const o of overall) {
      if (o.rank === 1) titleShare[o.item.id] += 1 / winners.length;
      if (o.rank <= 3) podium[o.item.id] += 1;
      rankSum[o.item.id] += o.rank;
    }
  }

  for (const m of ids) byManager[m] = {
    title: titleShare[m] / ODDS_SIMULATIONS,
    podium: podium[m] / ODDS_SIMULATIONS,
    avgRank: rankSum[m] / ODDS_SIMULATIONS,
  };
  return { byManager, simulations: ODDS_SIMULATIONS, throughEpisode: lastScored, decided: false };
}

