// ============================================================
// Season Wrapped — one manager's season in numbers (/wrapped), plus the
// league's season as a whole (`league`, shown as the "League" option there
// and as everyone's honours on Home).
// Client-side and read-only: everything is derived from rows the scoring
// engine already wrote (score_lines, manager_scores, standings) plus the
// picks for locked episodes. Computed for the whole league at once so each
// stat can carry its league rank, then cached for the session.
// ============================================================

import { supabase } from './supabase/client';
import { SEASON_ID, CAST_SIZE, PICK_CHIPS, ROSTER_SLOTS, placeFromEliminationOrder, isRulesVersion } from './constants';
import { loadStandings, type MatchResult, type StandingRow } from './standings';
import { loadSeasonContext } from './season-context';
import { walkPool } from './pool';
import { scoreQuinfecta } from './scoring';

export type WrappedSlot = 'reward' | 'immunity' | 'going_home' | 'mop' | 'title';
export interface WSurvivor { id: string; name: string; tribe: string; photo_url: string | null }
interface Tally { survivor: WSurvivor; count: number; points: number }
interface CardWeek { episode: number; title: string | null; total: number; rank: number; leagueAvg: number; missed: boolean }   // missed: no card submitted that week
interface LineRef { episode: number; slot: WrappedSlot; slotLabel: string; survivor: WSurvivor; total: number }

export interface Wrapped {
  managerId: string;
  name: string;
  leagueSize: number;
  finish: { rank: number | null; points: number; champFantasy: number; champPool: number; champQuinfecta: number; fantasyRank: number | null; poolRank: number | null; quinfectaRank: number | null };
  cards: { total: number; rank: number; played: number; weeks: number; average: number; best: CardWeek | null; worst: CardWeek | null; weeksOnTop: number; aboveAverage: number; byEpisode: { episode: number; total: number; leagueAvg: number }[] };
  picks: {
    made: number; hits: number; hitRank: number;
    backed: Tally[];                 // most-picked in Reward / Immunity / MOP, most first
    mvp: Tally | null;               // earned the most points
    letdown: Tally | null;           // picked 3+ times, earned the least
    target: (Tally & { hits: number }) | null;   // most-picked to go home
    bootsCalled: { survivor: WSurvivor; episode: number }[];
    bestLine: LineRef | null; worstLine: LineRef | null;
  };
  slots: { key: WrappedSlot; label: string; icon: string; hits: number; attempts: number; rank: number }[];
  crowd: { solo: number; soloPoints: number; soloRank: number; chalk: number; chalkRate: number; chalkRank: number; twin: { name: string; same: number } | null; opposite: { name: string; same: number } | null; partner: { name: string; same: number } | null; compared: number };   // twin/opposite/partner: identical picks out of `compared`
  h2h: { won: number; drawn: number; lost: number; points: number; rank: number | null; biggestWin: MatchResult | null; worstLoss: MatchResult | null; closest: MatchResult | null; luck: number; luckRank: number; allPlayWon: number; allPlayGames: number; streak: number };
  chips: { id: string; name: string; icon: string; episode: number; note: string; good: boolean }[];
  chipsUnused: string[];
  pool: { weeks: number; status: string; rank: number | null; drownedEpisode: number | null; drownedOn: WSurvivor | null; idolUsed: boolean; backdoorHits: number };
  quinfecta: { score: number; rank: number | null; perfect: boolean; picks: { place: number; survivor: WSurvivor | null; points: number; note: string }[] } | null;
  persona: { id: string; emoji: string; name: string; line: string };
}

/** One honour per manager — their persona, so it matches the persona slide in their own Wrapped. No two managers share one. */
export interface LeagueHonour { managerId: string; name: string; rank: number | null; emoji: string; title: string; line: string }
export interface LeagueGame { winner: string; loser: string; episode: number; winnerCard: number; loserCard: number; margin: number }
export interface LeaguePair { a: string; b: string; same: number; compared: number }
export interface LeagueBoot { survivor: WSurvivor; episode: number; callers: number; backers: number }   // callers: managers who picked them to go home that week; backers: managers who had them in Reward / Immunity / MOP
export interface LeagueWrapped {
  managers: number; weeks: number; picksMade: number; hits: number; attempts: number; cardPoints: number; averageCard: number;
  chipsPlayed: number; chipsPaid: number;
  table: { managerId: string; name: string; rank: number | null; points: number }[];
  bestCard: { total: number; holders: { managerId: string; name: string; episode: number }[] } | null;
  worstCard: { total: number; holders: { managerId: string; name: string; episode: number }[] } | null;   // cards that were actually submitted
  byEpisode: { episode: number; title: string | null; average: number }[];
  bestWeek: { episode: number; title: string | null; average: number } | null;
  worstWeek: { episode: number; title: string | null; average: number } | null;
  favourite: Tally | null;                       // most-picked in Reward / Immunity / MOP, league-wide
  mvp: Tally | null;                             // earned the league the most points
  mostWanted: (Tally & { hits: number }) | null; // most-picked to go home
  calledBoot: LeagueBoot | null;                 // the boot the most managers called
  blindside: LeagueBoot | null;                  // the boot the fewest called
  h2h: { leaders: string[]; points: number; record: string; blowout: LeagueGame | null; closest: LeagueGame | null; lucky: { name: string; luck: number } | null; robbed: { name: string; luck: number } | null };
  crowd: { twins: LeaguePair | null; opposites: LeaguePair | null; couple: LeaguePair | null; maverick: { name: string; solo: number } | null; chalk: { name: string; rate: number } | null };
  pool: { winners: string[]; weeks: number; afloat: number; firstOut: { names: string[]; episode: number } | null; cameBack: string[] };   // firstOut: the earliest week anyone went under (they may have come back); cameBack: returned through the Backdoor
  quinfecta: { winners: string[]; score: number; perfect: number; winner: WSurvivor | null; calledWinner: number; entries: number; favourite: { survivor: WSurvivor; count: number } | null } | null;
  couples: { label: string; points: number }[];
  honours: LeagueHonour[];                       // in final-standings order
}

export interface WrappedLeague { byManager: Record<string, Wrapped>; managers: { id: string; name: string }[]; seasonName: string; seasonNumber: number; league: LeagueWrapped }

const SLOT_META: Record<WrappedSlot, { label: string; icon: string }> = {
  ...Object.fromEntries(ROSTER_SLOTS.map(s => [s.key, { label: s.label, icon: s.icon }])),
  title: { label: 'Title', icon: '💬' },
} as Record<WrappedSlot, { label: string; icon: string }>;
const SLOTS: WrappedSlot[] = ['reward', 'immunity', 'going_home', 'mop', 'title'];
const PICK_COLUMN: Record<WrappedSlot, string> = { reward: 'reward_pick_id', immunity: 'immunity_pick_id', going_home: 'going_home_pick_id', mop: 'mop_pick_id', title: 'title_pick_id' };
const BACKING: WrappedSlot[] = ['reward', 'immunity', 'mop'];   // slots where you want your survivor to do well

/** 1 = best. Ties share the rank. */
const rankDesc = (value: number, all: number[]) => 1 + all.filter(v => v > value).length;
const stdev = (xs: number[]) => { if (xs.length < 2) return 0; const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length); };

let cached: Promise<WrappedLeague> | null = null;
export function loadWrapped(): Promise<WrappedLeague> {
  if (!cached) { cached = fetchWrapped(); cached.catch(() => { cached = null; }); }
  return cached;
}

async function fetchWrapped(): Promise<WrappedLeague> {
  const [{ season, episodes }, standings] = await Promise.all([loadSeasonContext(), loadStandings()]);
  const now = Date.now();
  // Privacy rule: only picks for episodes that have locked are ever fetched.
  const lockedEps = episodes.filter(e => new Date(e.lock_at).getTime() <= now).map(e => e.number);
  const finaleLocked = episodes.some(e => e.is_finale && lockedEps.includes(e.number));
  const lastEp = lockedEps.length ? Math.max(...lockedEps) : 1;

  const [lineRes, pickRes, scoreRes, survRes, quinRes, coupleRes, poolRes] = await Promise.all([
    supabase.from('score_lines').select('manager_id, episode, slot, survivor_id, multiplier, total').eq('season_id', SEASON_ID),
    supabase.from('weekly_picks').select('manager_id, episode, reward_pick_id, immunity_pick_id, going_home_pick_id, mop_pick_id, title_pick_id, pool_pick_id, pool_backdoor_id').eq('season_id', SEASON_ID).in('episode', lockedEps.length ? lockedEps : [-1]),
    supabase.from('manager_scores').select('manager_id, episode, card_total, title_correct, chip, chip_slot').eq('season_id', SEASON_ID),
    supabase.from('survivors').select('id, name, tribe, photo_url, is_active, is_playable, eliminated_episode, elimination_order').eq('season_id', SEASON_ID),
    finaleLocked
      ? supabase.from('quinfecta_predictions').select('manager_id, place_1_id, place_2_id, place_3_id, place_4_id, place_5_id').eq('season_id', SEASON_ID)
      : Promise.resolve({ data: [] as any[] }),
    supabase.from('couples').select('manager1_id, manager2_id').eq('season_id', SEASON_ID),
    supabase.from('pool_status').select('manager_id, has_immunity_idol').eq('season_id', SEASON_ID),
  ]);

  const lines = (lineRes.data || []) as { manager_id: string; episode: number; slot: string; survivor_id: string | null; multiplier: number; total: number }[];
  const picks = (pickRes.data || []) as any[];
  const scores = (scoreRes.data || []) as { manager_id: string; episode: number; card_total: number | null; title_correct: boolean | null; chip: string | null; chip_slot: string | null }[];
  const survivors = (survRes.data || []) as any[];
  const survById = new Map<string, WSurvivor>(survivors.map(s => [s.id, { id: s.id, name: s.name, tribe: s.tribe, photo_url: s.photo_url }]));
  const poolSurvivors = new Map(survivors.map(s => [s.id, s]));
  const titleOf = new Map(episodes.map(e => [e.number, e.title]));
  const rows = standings.rows;
  const n = rows.length;
  const cardEps = standings.scoredEpisodes.filter(ep => rows.some(r => r.cards[ep] !== undefined));

  // Final five, exactly as `calculate` derives them (FSG place 1 = winner)
  const actualPlace: Record<string, number> = {};
  for (const s of survivors) if (s.is_playable && s.elimination_order && s.elimination_order > CAST_SIZE - 5) actualPlace[s.id] = placeFromEliminationOrder(s.elimination_order);
  // Scored under the finale's rules version, like the engine; an unknown version shows no points.
  const finaleRules = episodes.find(e => e.is_finale)?.rules_version;
  const quinRules = isRulesVersion(finaleRules) ? finaleRules : null;
  const quinReady = Object.keys(actualPlace).length === 5 && quinRules !== null;

  // manager → episode → slot → survivor id picked
  const pickOf = new Map<string, Map<number, Record<WrappedSlot, string | null>>>();
  for (const p of picks) {
    if (!cardEps.includes(p.episode)) continue;
    if (!pickOf.has(p.manager_id)) pickOf.set(p.manager_id, new Map());
    pickOf.get(p.manager_id)!.set(p.episode, Object.fromEntries(SLOTS.map(s => [s, p[PICK_COLUMN[s]] ?? null])) as Record<WrappedSlot, string | null>);
  }
  // episode|slot → survivor → how many managers picked them
  const popularity = new Map<string, Map<string, number>>();
  for (const eps of pickOf.values()) for (const [ep, bySlot] of eps) for (const slot of SLOTS) {
    const id = bySlot[slot]; if (!id) continue;
    const key = `${ep}|${slot}`;
    if (!popularity.has(key)) popularity.set(key, new Map());
    popularity.get(key)!.set(id, (popularity.get(key)!.get(id) || 0) + 1);
  }
  const lineAt = new Map(lines.map(l => [`${l.manager_id}|${l.episode}|${l.slot}`, l]));

  // ---- pass 1: raw numbers per manager ----
  const raw = rows.map((r: StandingRow) => {
    const mine = lines.filter(l => l.manager_id === r.managerId && l.survivor_id);
    const myScores = scores.filter(s => s.manager_id === r.managerId);
    const roster = mine.filter(l => l.slot !== 'title');

    const slotStats = SLOTS.map(key => {
      const ls = mine.filter(l => l.slot === key);
      const hits = key === 'title' ? myScores.filter(s => s.title_correct).length : ls.filter(l => l.multiplier > 1).length;
      return { key, hits, attempts: ls.length };
    });

    const tally = (ls: typeof mine) => {
      const m = new Map<string, Tally>();
      for (const l of ls) {
        const s = survById.get(l.survivor_id!); if (!s) continue;
        const t = m.get(s.id) || { survivor: s, count: 0, points: 0 };
        t.count++; t.points += l.total; m.set(s.id, t);
      }
      return [...m.values()];
    };
    const backed = tally(mine.filter(l => BACKING.includes(l.slot as WrappedSlot))).sort((a, b) => b.count - a.count || b.points - a.points);
    const mvp = [...backed].sort((a, b) => b.points - a.points || b.count - a.count)[0] ?? null;
    const letdown = [...backed].filter(t => t.count >= 3 && t.survivor.id !== mvp?.survivor.id).sort((a, b) => a.points / a.count - b.points / b.count)[0] ?? null;
    const ghLines = mine.filter(l => l.slot === 'going_home');
    const targets = tally(ghLines).sort((a, b) => b.count - a.count);
    const target = targets[0] ? { ...targets[0], hits: ghLines.filter(l => l.survivor_id === targets[0].survivor.id && l.multiplier > 1).length } : null;
    const bootsCalled = ghLines.filter(l => l.multiplier > 1).sort((a, b) => a.episode - b.episode).map(l => ({ survivor: survById.get(l.survivor_id!)!, episode: l.episode })).filter(b => b.survivor);
    const lineRef = (l: (typeof mine)[number] | undefined): LineRef | null => l && survById.get(l.survivor_id!)
      ? { episode: l.episode, slot: l.slot as WrappedSlot, slotLabel: SLOT_META[l.slot as WrappedSlot]?.label ?? l.slot, survivor: survById.get(l.survivor_id!)!, total: l.total } : null;
    const bestLine = lineRef([...roster].sort((a, b) => b.total - a.total)[0]);
    const worstLine = lineRef([...roster].sort((a, b) => a.total - b.total)[0]);

    // Crowd: picks nobody else made, and picks that were the week's favourite
    let made = 0, solo = 0, soloPoints = 0, chalk = 0;
    const myPicks = pickOf.get(r.managerId) || new Map();
    for (const [ep, bySlot] of myPicks) for (const slot of SLOTS) {
      const id = bySlot[slot]; if (!id) continue;
      made++;
      const pop = popularity.get(`${ep}|${slot}`)!;
      const count = pop.get(id) || 0, max = Math.max(...pop.values());
      if (count === 1) { solo++; soloPoints += lineAt.get(`${r.managerId}|${ep}|${slot}`)?.total ?? 0; }
      if (count === max && max >= 3) chalk++;
    }
    const sameAs = (otherId: string) => {
      const theirs = pickOf.get(otherId); if (!theirs) return 0;
      let same = 0;
      for (const [ep, bySlot] of myPicks) { const t = theirs.get(ep); if (!t) continue; for (const slot of SLOTS) if (bySlot[slot] && bySlot[slot] === t[slot]) same++; }
      return same;
    };
    const overlaps = rows.filter(o => o.managerId !== r.managerId).map(o => ({ id: o.managerId, name: o.name, same: sameAs(o.managerId) })).sort((a, b) => b.same - a.same);
    const couple = (coupleRes.data || []).find((c: any) => c.manager1_id === r.managerId || c.manager2_id === r.managerId);
    const partnerId = couple ? (couple.manager1_id === r.managerId ? couple.manager2_id : couple.manager1_id) : null;

    // Cards
    const cardList = cardEps.filter(ep => r.cards[ep] !== undefined).map(ep => {
      const all = rows.map(o => o.cards[ep]).filter(v => v !== undefined) as number[];
      return { episode: ep, title: titleOf.get(ep) ?? null, total: r.cards[ep], rank: rankDesc(r.cards[ep], all), leagueAvg: standings.leagueAvg[ep] ?? 0, missed: !myPicks.has(ep) };
    });
    const byTotal = [...cardList].sort((a, b) => b.total - a.total || a.episode - b.episode);

    // Head to head
    const wins = r.results.filter(x => x.cardResult === 'W'), losses = r.results.filter(x => x.cardResult === 'L');
    let streak = 0, run = 0;
    for (const x of r.results) { run = x.result === 'W' ? run + 1 : 0; streak = Math.max(streak, run); }

    // Chips
    const chips = myScores.filter(s => s.chip).sort((a, b) => a.episode - b.episode).map(s => {
      const def = PICK_CHIPS.find(c => c.id === s.chip);
      const game = r.results.find(x => x.episode === s.episode);
      const line = s.chip_slot ? lineAt.get(`${r.managerId}|${s.episode}|${s.chip_slot}`) : undefined;
      const slotName = s.chip_slot ? SLOT_META[s.chip_slot as WrappedSlot]?.label ?? s.chip_slot : '';
      let note = '', good = false;
      if (s.chip === 'triple_down') { good = !!line && line.multiplier >= 3; note = good ? `${slotName} hit — tripled to ${line!.total}` : `${slotName} missed — no triple`; }
      else if (s.chip === 'hedge') { good = !!line && line.total > 0; note = `${slotName}: the better pick scored ${line?.total ?? 0}`; }
      else if (s.chip === 'double_fixture') { good = game?.result === 'W'; note = game ? (game.result === 'W' ? `Won ${game.myCard}–${game.theirCard}: ${game.h2hPoints} points` : game.result === 'D' ? `Drew: ${game.h2hPoints} points` : `Lost ${game.myCard}–${game.theirCard}: doubled nothing`) : ''; }
      else if (s.chip === 'point_shield') { good = game?.cardResult === 'L'; note = game ? (game.cardResult === 'L' ? `Lost ${game.myCard}–${game.theirCard}, kept a point` : game.cardResult === 'W' ? 'Won anyway — shield not needed' : 'Drew anyway — shield not needed') : ''; }
      return { id: s.chip!, name: def?.name ?? s.chip!, icon: def?.icon ?? '🎟', episode: s.episode, note, good };
    });

    // Pool: the same walk the engine uses
    const byEp: Record<number, any> = {};
    for (const p of picks) if (p.manager_id === r.managerId) byEp[p.episode] = p;
    const walk = walkPool(byEp, poolSurvivors as any, !!(poolRes.data || []).find((p: any) => p.manager_id === r.managerId)?.has_immunity_idol, lastEp);
    const drownedWeek = [...walk.weeks].reverse().find(w => w.type === 'drowned');

    // Quinfecta
    const q = (quinRes.data || []).find((x: any) => x.manager_id === r.managerId);
    const qPicks = q ? [q.place_1_id, q.place_2_id, q.place_3_id, q.place_4_id, q.place_5_id] as (string | null)[] : null;
    const qScore = qPicks && quinReady && quinRules ? scoreQuinfecta(qPicks, actualPlace, quinRules) : null;

    return {
      r, slotStats, backed, mvp, letdown, target, bootsCalled, bestLine, worstLine,
      made, solo, soloPoints, chalk, overlaps, partnerId,
      cardList, byTotal, wins, losses, streak, chips, walk, drownedWeek, qPicks, qScore,
      hits: slotStats.reduce((s, x) => s + x.hits, 0),
      spread: stdev(cardList.map(c => c.total)),
      loyalty: backed[0]?.count ?? 0,
    };
  });

  // ---- pass 2: league ranks + persona ----
  const col = <K extends string>(f: (x: (typeof raw)[number]) => number) => raw.map(f);
  const hitsAll = col(x => x.hits), soloAll = col(x => x.solo), chalkAll = col(x => (x.made ? x.chalk / x.made : 0));
  const luckAll = col(x => x.r.luck), cardAll = col(x => x.r.rawCardPoints);

  // Persona: every manager gets a different one — best fit first. `score` is "higher = more this".
  const TRAITS: { id: string; emoji: string; name: string; score: (x: (typeof raw)[number]) => number; line: (x: (typeof raw)[number], rank: number) => string }[] = [
    { id: 'champion', emoji: '🏆', name: 'The Champion', score: x => (x.r.rank === 1 ? 1 : -1), line: () => 'Top of the table when the torches went out. Nothing else to say.' },
    { id: 'sniper', emoji: '🎯', name: 'The Sniper', score: x => x.hits, line: x => `${x.hits} calls landed out of ${x.slotStats.reduce((s, y) => s + y.attempts, 0)}. Pick, hit, repeat.` },
    { id: 'executioner', emoji: '🔥', name: 'The Executioner', score: x => x.bootsCalled.length + (x.slotStats.find(s => s.key === 'going_home')!.attempts ? 0 : -1), line: x => `Called ${x.bootsCalled.length} boot${x.bootsCalled.length === 1 ? '' : 's'} before Jeff snuffed the torch.` },
    { id: 'maverick', emoji: '🐺', name: 'The Maverick', score: x => x.solo, line: x => `${x.solo} picks that nobody else in the league dared to make.` },
    { id: 'chalk', emoji: '🧮', name: 'The Chalk Artist', score: x => (x.made ? x.chalk / x.made : 0), line: x => `${Math.round((x.made ? x.chalk / x.made : 0) * 100)}% of picks were the league favourite. Safety in numbers.` },
    { id: 'lucky', emoji: '🍀', name: 'The Lucky Charm', score: x => x.r.luck, line: x => `The schedule handed over ${x.r.luck.toFixed(1)} more wins than the cards earned.` },
    { id: 'robbed', emoji: '😤', name: 'The Robbed', score: x => -x.r.luck, line: x => `${Math.abs(x.r.luck).toFixed(1)} wins lost to bad matchups. The schedule owes an apology.` },
    { id: 'poolshark', emoji: '🦈', name: 'The Pool Shark', score: x => x.r.weeksSurvived, line: x => `${x.r.weeksSurvived} weeks afloat in the Survivor Pool.` },
    { id: 'oracle', emoji: '🔮', name: 'The Oracle', score: x => x.qScore?.total ?? -1, line: x => `Saw the final five coming: ${x.qScore?.total ?? 0} Quinfecta points.` },
    { id: 'whisperer', emoji: '💬', name: 'The Title Whisperer', score: x => x.slotStats.find(s => s.key === 'title')!.hits, line: x => `Knew who would say the episode title ${x.slotStats.find(s => s.key === 'title')!.hits} times.` },
    { id: 'loyalist', emoji: '🫡', name: 'The Loyalist', score: x => x.loyalty, line: x => x.backed[0] ? `Backed ${x.backed[0].survivor.name} ${x.backed[0].count} times. Ride or die.` : 'Picked a side and stayed there.' },
    { id: 'rollercoaster', emoji: '🎢', name: 'The Rollercoaster', score: x => x.spread, line: x => x.byTotal.length ? `From a ${x.byTotal[0].total}-point card to ${x.byTotal[x.byTotal.length - 1].total}. Never a dull week.` : 'Never a dull week.' },
    { id: 'steady', emoji: '🧘', name: 'Steady Eddie', score: x => -x.spread, line: (_x, rank) => `No fireworks, no disasters. ${rank === 1 ? 'The most consistent cards in the league.' : 'Some of the most consistent cards in the league.'}` },
  ];
  const fits = raw.flatMap((x, mi) => TRAITS.map((t, ti) => ({ mi, ti, rank: rankDesc(t.score(x), raw.map(t.score)), ok: t.id !== 'champion' || x.r.rank === 1 })))
    .filter(f => f.ok).sort((a, b) => a.rank - b.rank || a.ti - b.ti);
  const personaOf = new Map<number, { ti: number; rank: number }>();
  const usedTraits = new Set<number>();
  for (const f of fits) { if (personaOf.has(f.mi) || usedTraits.has(f.ti)) continue; personaOf.set(f.mi, f); usedTraits.add(f.ti); }

  const byManager: Record<string, Wrapped> = {};
  raw.forEach((x, mi) => {
    const { r } = x;
    const p = personaOf.get(mi) ?? { ti: 1, rank: 1 };
    const trait = TRAITS[p.ti];
    const nameOf = (id: string | null) => rows.find(o => o.managerId === id)?.name ?? null;
    const partner = x.partnerId ? x.overlaps.find(o => o.id === x.partnerId) : undefined;
    byManager[r.managerId] = {
      managerId: r.managerId, name: r.name, leagueSize: n,
      finish: { rank: r.rank, points: r.championship, champFantasy: r.champFantasy, champPool: r.champPool, champQuinfecta: r.champQuinfecta, fantasyRank: r.fantasyRank, poolRank: r.poolRank, quinfectaRank: r.quinfectaRank },
      cards: {
        total: r.rawCardPoints, rank: rankDesc(r.rawCardPoints, cardAll), played: x.cardList.filter(c => !c.missed).length, weeks: x.cardList.length,
        average: x.cardList.length ? Math.round((x.cardList.reduce((s, c) => s + c.total, 0) / x.cardList.length) * 10) / 10 : 0,
        best: x.byTotal[0] ?? null, worst: x.byTotal.length > 1 ? x.byTotal[x.byTotal.length - 1] : null,
        weeksOnTop: x.cardList.filter(c => c.rank === 1).length, aboveAverage: x.cardList.filter(c => c.total > c.leagueAvg).length,
        byEpisode: x.cardList.map(c => ({ episode: c.episode, total: c.total, leagueAvg: c.leagueAvg })),
      },
      picks: { made: x.made, hits: x.hits, hitRank: rankDesc(x.hits, hitsAll), backed: x.backed.slice(0, 3), mvp: x.mvp, letdown: x.letdown, target: x.target, bootsCalled: x.bootsCalled, bestLine: x.bestLine, worstLine: x.worstLine },
      slots: x.slotStats.map(s => ({ ...s, ...SLOT_META[s.key], rank: rankDesc(s.hits, raw.map(o => o.slotStats.find(y => y.key === s.key)!.hits)) })),
      crowd: {
        solo: x.solo, soloPoints: x.soloPoints, soloRank: rankDesc(x.solo, soloAll),
        chalk: x.chalk, chalkRate: x.made ? x.chalk / x.made : 0, chalkRank: rankDesc(x.made ? x.chalk / x.made : 0, chalkAll),
        twin: x.overlaps[0] ? { name: x.overlaps[0].name, same: x.overlaps[0].same } : null,
        opposite: x.overlaps.length > 1 ? { name: x.overlaps[x.overlaps.length - 1].name, same: x.overlaps[x.overlaps.length - 1].same } : null,
        partner: partner ? { name: nameOf(x.partnerId) ?? partner.name, same: partner.same } : null,
        compared: x.made,
      },
      h2h: {
        won: r.won, drawn: r.drawn, lost: r.lost, points: r.h2hPoints, rank: r.fantasyRank,
        biggestWin: [...x.wins].sort((a, b) => (b.myCard - b.theirCard) - (a.myCard - a.theirCard))[0] ?? null,
        worstLoss: [...x.losses].sort((a, b) => (a.myCard - a.theirCard) - (b.myCard - b.theirCard))[0] ?? null,
        closest: [...r.results].sort((a, b) => Math.abs(a.myCard - a.theirCard) - Math.abs(b.myCard - b.theirCard))[0] ?? null,
        luck: r.luck, luckRank: rankDesc(r.luck, luckAll), allPlayWon: r.shadowBeat, allPlayGames: r.shadowGames, streak: x.streak,
      },
      chips: x.chips,
      chipsUnused: PICK_CHIPS.filter(c => !x.chips.some(u => u.id === c.id)).map(c => c.name),
      pool: {
        weeks: r.weeksSurvived, status: r.poolStatus, rank: r.poolRank, drownedEpisode: x.walk.drownedEpisode,
        drownedOn: x.drownedWeek?.survivorId ? survById.get(x.drownedWeek.survivorId) ?? null : null,
        idolUsed: x.walk.idolUsed, backdoorHits: x.walk.weeks.filter(w => w.type === 'backdoor_hit').length,
      },
      quinfecta: x.qPicks ? {
        score: x.qScore?.total ?? 0, rank: r.quinfectaRank, perfect: !!x.qScore?.perfect,
        picks: x.qPicks.map((id, i) => ({ place: i + 1, survivor: id ? survById.get(id) ?? null : null, points: x.qScore?.perPlace[i]?.points ?? 0, note: x.qScore?.perPlace[i]?.note ?? '' })),
      } : null,
      persona: { id: trait.id, emoji: trait.emoji, name: trait.name, line: trait.line(x, p.rank) },
    };
  });

  // ---- the league as a whole ----
  const byRank = [...rows].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.name.localeCompare(b.name));
  const allCards = raw.flatMap(x => x.cardList.map(c => ({ ...c, managerId: x.r.managerId, name: x.r.name })));
  const submitted = allCards.filter(c => !c.missed);
  const extreme = (list: typeof allCards, pick: (totals: number[]) => number) => {
    if (!list.length) return null;
    const total = pick(list.map(c => c.total));
    return { total, holders: list.filter(c => c.total === total).map(c => ({ managerId: c.managerId, name: c.name, episode: c.episode })) };
  };
  const weekAvgs = cardEps.map(ep => ({ episode: ep, title: titleOf.get(ep) ?? null, average: standings.leagueAvg[ep] ?? 0 }));
  const weeksByAvg = [...weekAvgs].sort((a, b) => b.average - a.average || a.episode - b.episode);

  const cardLines = lines.filter(l => l.survivor_id && cardEps.includes(l.episode));
  const leagueTally = (ls: typeof lines) => {
    const m = new Map<string, Tally>();
    for (const l of ls) {
      const s = survById.get(l.survivor_id!); if (!s) continue;
      const t = m.get(s.id) || { survivor: s, count: 0, points: 0 };
      t.count++; t.points += l.total; m.set(s.id, t);
    }
    return [...m.values()];
  };
  const backedAll = leagueTally(cardLines.filter(l => BACKING.includes(l.slot as WrappedSlot)));
  const ghAll = cardLines.filter(l => l.slot === 'going_home');
  const wanted = leagueTally(ghAll).sort((a, b) => b.count - a.count || a.survivor.name.localeCompare(b.survivor.name))[0];
  const boots: LeagueBoot[] = survivors.filter(s => s.is_playable && s.eliminated_episode && cardEps.includes(s.eliminated_episode) && survById.has(s.id)).map(s => ({
    survivor: survById.get(s.id)!, episode: s.eliminated_episode as number,
    callers: ghAll.filter(l => l.episode === s.eliminated_episode && l.survivor_id === s.id && l.multiplier > 1).length,
    backers: BACKING.reduce((sum, slot) => sum + (popularity.get(`${s.eliminated_episode}|${slot}`)?.get(s.id) || 0), 0),
  }));

  // Each fixture once, from the higher card's side (a level game from the lower id's side)
  const games: LeagueGame[] = rows.flatMap(r => r.results
    .filter(g => g.myCard > g.theirCard || (g.myCard === g.theirCard && r.managerId < g.opponentId))
    .map(g => ({ winner: r.name, loser: g.opponentName, episode: g.episode, winnerCard: g.myCard, loserCard: g.theirCard, margin: g.myCard - g.theirCard })));
  const pairs = raw.flatMap((x, i) => raw.slice(i + 1).map(y => ({
    a: x.r.name, b: y.r.name, aId: x.r.managerId, bId: y.r.managerId,
    same: x.overlaps.find(o => o.id === y.r.managerId)?.same ?? 0, compared: Math.min(x.made, y.made),
  }))).filter(p => p.compared > 0);
  const bySame = [...pairs].sort((a, b) => b.same - a.same);
  const couplePairs = bySame.filter(p => (coupleRes.data || []).some((c: any) => (c.manager1_id === p.aId && c.manager2_id === p.bId) || (c.manager1_id === p.bId && c.manager2_id === p.aId)));
  const pairOut = (p: (typeof pairs)[number] | undefined): LeaguePair | null => (p ? { a: p.a, b: p.b, same: p.same, compared: p.compared } : null);
  const best = <T,>(list: T[], score: (x: T) => number): T | undefined => [...list].sort((a, b) => score(b) - score(a))[0];

  const fantasyTop = rows.filter(r => r.fantasyRank === 1);
  const poolTop = rows.filter(r => r.poolRank === 1);
  // The first week each manager went under, whether or not the Backdoor brought them back later
  const firstUnder = raw.map(x => ({ name: x.r.name, episode: x.walk.weeks.find(w => w.type === 'drowned' || w.type === 'missed')?.episode ?? null })).filter(u => u.episode !== null) as { name: string; episode: number }[];
  const firstOutEp = firstUnder.length ? Math.min(...firstUnder.map(u => u.episode)) : null;
  const quinEntries = raw.filter(x => x.qPicks);
  const winnerId = Object.keys(actualPlace).find(id => actualPlace[id] === 1) ?? null;
  const winnerPicks = new Map<string, number>();
  for (const x of quinEntries) { const id = x.qPicks![0]; if (id) winnerPicks.set(id, (winnerPicks.get(id) || 0) + 1); }
  const favWinner = [...winnerPicks.entries()].sort((a, b) => b[1] - a[1])[0];
  const allChips = raw.flatMap(x => x.chips);
  const lucky = best(rows, r => r.luck), robbed = best(rows, r => -r.luck);
  const maverick = best(raw, x => x.solo), chalk = best(raw, x => (x.made ? x.chalk / x.made : 0));
  const hitsTotal = raw.reduce((s, x) => s + x.hits, 0);
  const attemptsTotal = raw.reduce((s, x) => s + x.slotStats.reduce((t, y) => t + y.attempts, 0), 0);

  const league: LeagueWrapped = {
    managers: n, weeks: cardEps.length,
    picksMade: raw.reduce((s, x) => s + x.made, 0), hits: hitsTotal, attempts: attemptsTotal,
    cardPoints: allCards.reduce((s, c) => s + c.total, 0),
    averageCard: allCards.length ? Math.round((allCards.reduce((s, c) => s + c.total, 0) / allCards.length) * 10) / 10 : 0,
    chipsPlayed: allChips.length, chipsPaid: allChips.filter(c => c.good).length,
    table: byRank.map(r => ({ managerId: r.managerId, name: r.name, rank: r.rank, points: r.championship })),
    bestCard: extreme(allCards, t => Math.max(...t)), worstCard: extreme(submitted, t => Math.min(...t)),
    byEpisode: weekAvgs, bestWeek: weeksByAvg[0] ?? null, worstWeek: weeksByAvg.length > 1 ? weeksByAvg[weeksByAvg.length - 1] : null,
    favourite: [...backedAll].sort((a, b) => b.count - a.count || b.points - a.points)[0] ?? null,
    mvp: [...backedAll].sort((a, b) => b.points - a.points || b.count - a.count)[0] ?? null,
    mostWanted: wanted ? { ...wanted, hits: ghAll.filter(l => l.survivor_id === wanted.survivor.id && l.multiplier > 1).length } : null,
    calledBoot: [...boots].sort((a, b) => b.callers - a.callers || a.episode - b.episode)[0] ?? null,
    blindside: boots.length > 1 ? [...boots].sort((a, b) => a.callers - b.callers || b.backers - a.backers || b.episode - a.episode)[0] : null,
    h2h: {
      leaders: fantasyTop.map(r => r.name), points: fantasyTop[0]?.h2hPoints ?? 0, record: fantasyTop[0] ? `${fantasyTop[0].won}-${fantasyTop[0].drawn}-${fantasyTop[0].lost}` : '',
      blowout: [...games].sort((a, b) => b.margin - a.margin || a.episode - b.episode)[0] ?? null,
      closest: [...games].sort((a, b) => a.margin - b.margin || a.episode - b.episode)[0] ?? null,
      lucky: lucky && lucky.luck > 0 ? { name: lucky.name, luck: lucky.luck } : null,
      robbed: robbed && robbed.luck < 0 ? { name: robbed.name, luck: robbed.luck } : null,
    },
    crowd: {
      twins: pairOut(bySame[0]), opposites: bySame.length > 1 ? pairOut(bySame[bySame.length - 1]) : null, couple: pairOut(couplePairs[0]),
      maverick: maverick ? { name: maverick.r.name, solo: maverick.solo } : null,
      chalk: chalk && chalk.made ? { name: chalk.r.name, rate: chalk.chalk / chalk.made } : null,
    },
    pool: {
      winners: poolTop.map(r => r.name), weeks: poolTop[0]?.weeksSurvived ?? 0, afloat: rows.filter(r => r.poolStatus === 'finished').length,
      firstOut: firstOutEp !== null ? { names: firstUnder.filter(u => u.episode === firstOutEp).map(u => u.name), episode: firstOutEp } : null,
      cameBack: raw.filter(x => x.walk.weeks.some(w => w.type === 'backdoor_hit')).map(x => x.r.name),
    },
    quinfecta: quinReady && quinEntries.length ? {
      winners: rows.filter(r => r.quinfectaRank === 1).map(r => r.name),
      score: Math.max(...quinEntries.map(x => x.qScore?.total ?? 0)), perfect: quinEntries.filter(x => x.qScore?.perfect).length,
      winner: winnerId ? survById.get(winnerId) ?? null : null,
      calledWinner: winnerId ? winnerPicks.get(winnerId) || 0 : 0, entries: quinEntries.length,
      favourite: favWinner && survById.get(favWinner[0]) ? { survivor: survById.get(favWinner[0])!, count: favWinner[1] } : null,
    } : null,
    couples: standings.couples.map(c => ({ label: c.label, points: c.championship })),
    honours: byRank.map(r => { const p = byManager[r.managerId].persona; return { managerId: r.managerId, name: r.name, rank: r.rank, emoji: p.emoji, title: p.name, line: p.line }; }),
  };

  return {
    byManager,
    managers: rows.map(r => ({ id: r.managerId, name: r.name })).sort((a, b) => a.name.localeCompare(b.name)),
    seasonName: season?.name ?? 'The season',
    seasonNumber: season?.number ?? 0,
    league,
  };
}
