'use client';

// ============================================================
// Quinfecta — /quinfecta
// Everyone's predicted final five, side by side.
// Before the finale locks: only who has submitted (never what) is fetched.
// After lock: every prediction, plus how the league split on each place.
// Once the final five places are known (after the FSG pull): per-place
// points, scored with the same scoreQuinfecta the engine uses.
// ============================================================

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/context/AuthContext';
import { useSeasonContext } from '@/lib/season-context';
import { SEASON_ID, CAST_SIZE, placeFromEliminationOrder, QUINFECTA_EXACT, QUINFECTA_ADJACENT, QUINFECTA_PERFECT_BONUS, RULES_VERSIONS, isRulesVersion } from '@/lib/constants';
import { scoreQuinfecta } from '@/lib/scoring';
import { Page, PageHeader, Card, CardHeader, StatTile, Badge, SurvivorAvatar, ManagerAvatar, EmptyState, Skeleton, cn } from '@/components/ui';
import { IconCheck } from '@/components/ui/icons';

interface Survivor { id: string; name: string; tribe: string; photo_url: string | null; is_active: boolean; elimination_order: number | null }
interface Prediction { manager_id: string; place_1_id: string | null; place_2_id: string | null; place_3_id: string | null; place_4_id: string | null; place_5_id: string | null }

const PLACES = ['1st', '2nd', '3rd', '4th', '5th'];
const FINAL_N = PLACES.length;
const picksOf = (p: Prediction) => [p.place_1_id, p.place_2_id, p.place_3_id, p.place_4_id, p.place_5_id];

export default function QuinfectaPage() {
  const { manager, managers } = useAuth();
  const { episodes, loading: seasonLoading } = useSeasonContext();
  const [survivors, setSurvivors] = useState<Survivor[]>([]);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [submitted, setSubmitted] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(iv); }, []);

  const finale = episodes.find(e => e.is_finale) || null;
  // Scored under the finale's rules version, exactly like the engine (calculate).
  const quinRules = finale && isRulesVersion(finale.rules_version) ? finale.rules_version : null;
  const tiesShared = !!quinRules && RULES_VERSIONS[quinRules].quinfectaTies === 'shared';
  const isLocked = !!finale && now >= new Date(finale.lock_at).getTime();
  const lockLabel = finale ? new Date(finale.lock_at).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' CT' : '';

  useEffect(() => {
    if (!finale) return;
    setLoading(true);
    (async () => {
      const svP = supabase.from('survivors').select('id, name, tribe, photo_url, is_active, elimination_order').eq('season_id', SEASON_ID).eq('is_playable', true);
      if (!isLocked) {
        // Before lock only fetch who submitted — never the predictions themselves.
        const [{ data }, { data: sv }] = await Promise.all([supabase.from('quinfecta_predictions').select('manager_id').eq('season_id', SEASON_ID), svP]);
        setSubmitted((data || []).map((r: any) => r.manager_id));
        setPredictions([]);
        setSurvivors((sv || []) as Survivor[]);
      } else {
        const [{ data }, { data: sv }] = await Promise.all([
          supabase.from('quinfecta_predictions').select('manager_id, place_1_id, place_2_id, place_3_id, place_4_id, place_5_id').eq('season_id', SEASON_ID),
          svP,
        ]);
        setPredictions((data || []) as Prediction[]);
        setSubmitted((data || []).map((r: any) => r.manager_id));
        setSurvivors((sv || []) as Survivor[]);
      }
      setLoading(false);
    })();
  }, [finale?.number, isLocked]);

  const byId = useMemo(() => new Map(survivors.map(s => [s.id, s])), [survivors]);

  // Final five places, exactly as `calculate` derives them (FSG place 1 = winner).
  const actualPlace = useMemo(() => {
    const out: Record<string, number> = {};
    for (const s of survivors) if (s.elimination_order && s.elimination_order > CAST_SIZE - FINAL_N) out[s.id] = placeFromEliminationOrder(s.elimination_order);
    return out;
  }, [survivors]);
  const resultsIn = Object.keys(actualPlace).length === FINAL_N;

  const board = useMemo(() => managers.map(m => {
    const p = predictions.find(x => x.manager_id === m.id);
    const picks = p ? picksOf(p) : null;
    return { m, picks, score: picks && resultsIn && quinRules ? scoreQuinfecta(picks, actualPlace, quinRules) : null };
  }).sort((a, b) => (b.score?.total ?? 0) - (a.score?.total ?? 0) || a.m.name.localeCompare(b.m.name)), [managers, predictions, actualPlace, resultsIn, quinRules]);

  // How the league split: for each predicted survivor, how many managers put them in each place.
  const split = useMemo(() => {
    const counts = new Map<string, number[]>();
    for (const p of predictions) picksOf(p).forEach((id, i) => {
      if (!id) return;
      if (!counts.has(id)) counts.set(id, Array(FINAL_N).fill(0));
      counts.get(id)![i]++;
    });
    return [...counts.entries()].map(([id, c]) => {
      const n = c.reduce((s, x) => s + x, 0);
      return { id, counts: c, avg: c.reduce((s, x, i) => s + x * (i + 1), 0) / n };
    }).sort((a, b) => (actualPlace[a.id] ?? 99) - (actualPlace[b.id] ?? 99) || a.avg - b.avg);
  }, [predictions, actualPlace]);

  // Most-picked winner(s) — ties are all named.
  const favourites = useMemo(() => {
    const top = Math.max(0, ...split.map(r => r.counts[0]));
    return { votes: top, ids: top > 0 ? split.filter(r => r.counts[0] === top).map(r => r.id) : [] };
  }, [split]);
  const topScore = resultsIn && board.length ? Math.max(...board.map(b => b.score?.total ?? 0)) : null;
  const finalFive = useMemo(() => Object.entries(actualPlace).sort((a, b) => a[1] - b[1]).map(([id]) => byId.get(id)).filter(Boolean) as Survivor[], [actualPlace, byId]);
  const maxPoints = QUINFECTA_EXACT * FINAL_N + QUINFECTA_PERFECT_BONUS;
  // FSG can list two finishers at the same place (a tied 2nd leaves nobody 3rd), so label each
  // by their real place rather than by position in the list.
  const sharedPlaces = [...new Set(finalFive.map(s => actualPlace[s.id]))].filter(p => finalFive.filter(s => actualPlace[s.id] === p).length > 1);
  const emptyPlaces = PLACES.map((_, i) => i + 1).filter(p => !finalFive.some(s => actualPlace[s.id] === p));
  // Places a finisher counts as exact in: just their own, or — when ties are shared — their
  // place plus the empty one(s) after it (mirrors scoreQuinfecta).
  const exactAt = (id: string, place: number) => {
    const actual = actualPlace[id];
    if (actual === undefined) return false;
    const last = tiesShared ? actual + finalFive.filter(s => actualPlace[s.id] === actual).length - 1 : actual;
    return place >= actual && place <= last;
  };

  return (
    <Page width="xl">
      <PageHeader title="Quinfecta"
        subtitle={<>Predict the final five in finishing order. Exact place +{QUINFECTA_EXACT}, one place off +{QUINFECTA_ADJACENT}, all five exact +{QUINFECTA_PERFECT_BONUS} bonus.</>} />

      {seasonLoading || (finale && loading) ? <Skeleton className="h-80 w-full" /> : !finale ? (
        <EmptyState icon="🎯" title="No finale on the schedule yet." />
      ) : !isLocked ? (
        <>
          <EmptyState icon="🔒" title="Predictions are revealed when the finale locks.">
            Locks {lockLabel}. {submitted.length} of {managers.length} are in. <Link href="/picks" className="text-accent font-semibold">Make yours</Link>
          </EmptyState>
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 mt-4">
            {managers.map(m => (
              <Card key={m.id} className={cn('flex items-center gap-2 !p-3', m.id === manager?.id && 'ring-2 ring-accent/40')}>
                <ManagerAvatar name={m.name} size={28} me={m.id === manager?.id} />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink truncate">{m.name}</div>
                  <div className={cn('text-[11px] font-medium inline-flex items-center gap-1', submitted.includes(m.id) ? 'text-positive' : 'text-faint')}>
                    {submitted.includes(m.id) ? <><IconCheck size={12} />In</> : 'Not yet'}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </>
      ) : predictions.length === 0 ? (
        <EmptyState icon="🎯" title="Nobody submitted a Quinfecta." />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
            <StatTile label="Predictions in" value={`${predictions.length}/${managers.length}`} />
            {favourites.ids.length > 0 && <StatTile label="Most picked to win" value={<span className={cn(favourites.ids.length > 1 && 'block text-base leading-snug py-1')}>{favourites.ids.map(id => byId.get(id)?.name ?? '?').join(' · ')}</span>}
              sub={`${favourites.votes} of ${predictions.length} managers${favourites.ids.length > 1 ? ' each' : ''}`} />}
            <StatTile label={resultsIn ? 'Top score' : 'Max score'} value={resultsIn ? topScore : maxPoints} sub={resultsIn ? `of ${maxPoints}` : 'all five exact'} className="col-span-2 sm:col-span-1" />
          </div>

          {resultsIn && (
            <Card className="mb-4">
              <CardHeader title="How it finished" subtitle={sharedPlaces.length > 0
                ? `${sharedPlaces.map(p => `${finalFive.filter(s => actualPlace[s.id] === p).map(s => s.name).join(' and ')} tied for ${PLACES[p - 1]}`).join('; ')}${emptyPlaces.length ? tiesShared
                    ? `, so they share ${sharedPlaces.map(p => PLACES[p - 1]).concat(emptyPlaces.map(p => PLACES[p - 1])).join(' and ')} — either one counts as exact in either spot`
                    : `, so nobody finished ${emptyPlaces.map(p => PLACES[p - 1]).join(' or ')} — a ${emptyPlaces.map(p => PLACES[p - 1]).join(' / ')}-place pick of either scores as one place off`
                  : ''}.`
                : undefined} />
              <div className="flex flex-wrap gap-x-5 gap-y-3">
                {finalFive.map(s => (
                  <Link key={s.id} href={`/survivors/${s.id}`} className="flex items-center gap-2 hover:underline decoration-line underline-offset-4">
                    <SurvivorAvatar name={s.name} tribe={s.tribe} photoUrl={s.photo_url} size={32} />
                    <div>
                      <div className="text-[11px] font-semibold text-muted">{sharedPlaces.includes(actualPlace[s.id]) && 'Tied '}{PLACES[actualPlace[s.id] - 1]}{actualPlace[s.id] === 1 && ' · Sole Survivor 👑'}</div>
                      <div className="text-sm font-semibold text-ink">{s.name}</div>
                    </div>
                  </Link>
                ))}
              </div>
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <Card padded={false} className="lg:col-span-2 min-w-0">
              <div className="px-4 pt-4 sm:px-5">
                <CardHeader title="Everyone's final five" subtitle={resultsIn ? 'Sorted by Quinfecta points' : 'Points land after the finale is pulled from FSG'} />
              </div>
              {/* Only the table scrolls sideways; the Manager column stays frozen */}
              <div className="overflow-x-auto">
                <table className="data-table border-separate border-spacing-0">
                  <thead><tr>
                    <th className="sticky-col !px-2.5 sm:!px-3">Manager</th>
                    {PLACES.map((p, i) => <th key={p} className="text-center !px-0.5 sm:!px-1.5">{p}{i === 0 && ' 👑'}</th>)}
                    {resultsIn && <th className="text-right !pl-1 sm:!pl-3">Pts</th>}
                  </tr></thead>
                  <tbody>
                    {board.map(({ m, picks, score }) => (
                      <tr key={m.id} className={cn(m.id === manager?.id && 'row-me bg-accent/[0.07]')}>
                        <td className="sticky-col !px-2.5 sm:!px-3">
                          <Link href={`/managers/${m.id}`} className="flex items-center gap-2 hover:underline decoration-line underline-offset-4">
                            <ManagerAvatar name={m.name} size={24} me={m.id === manager?.id} className="hidden sm:inline-flex" />
                            <span className="font-medium text-ink">{m.name}</span>
                          </Link>
                        </td>
                        {PLACES.map((p, i) => {
                          const s = picks?.[i] ? byId.get(picks[i]!) : undefined;
                          const line = score?.perPlace[i];
                          return (
                            <td key={p} className="text-center !px-0.5 sm:!px-1.5">
                              {s ? (
                                <span title={line?.note} className={cn('inline-flex flex-col items-center gap-1 rounded-lg px-0.5 sm:px-1.5 py-1.5 min-w-[44px] sm:min-w-[60px]',
                                  line && (line.points === QUINFECTA_EXACT ? 'bg-positive/15' : line.points > 0 ? 'bg-accent/10' : 'opacity-60'))}>
                                  <SurvivorAvatar name={s.name} tribe={s.tribe} photoUrl={s.photo_url} size={30} />
                                  <span className="text-[10px] sm:text-[11px] font-medium text-ink leading-none">{s.name}</span>
                                  {line && <span className={cn('num text-[10px] font-bold leading-none', line.points === QUINFECTA_EXACT ? 'text-positive' : line.points > 0 ? 'text-accent' : 'text-faint')}>{line.points > 0 ? `+${line.points}` : '0'}</span>}
                                </span>
                              ) : <span className="text-faint">·</span>}
                            </td>
                          );
                        })}
                        {resultsIn && (
                          <td className="num text-right font-bold text-ink !pl-1 sm:!pl-3">
                            {score?.perfect && <Badge tone="positive" className="mr-1.5">Perfect</Badge>}
                            {score ? score.total : '—'}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {resultsIn && (
                <div className="px-4 sm:px-5 py-3 border-t border-line text-xs text-muted flex flex-wrap gap-x-4 gap-y-1">
                  <span><b className="text-positive">+{QUINFECTA_EXACT}</b> exact place</span>
                  <span><b className="text-accent">+{QUINFECTA_ADJACENT}</b> one place off</span>
                  <span>+{QUINFECTA_PERFECT_BONUS} bonus for all five exact</span>
                </div>
              )}
            </Card>

            <div className="space-y-4">
              <Card padded={false}>
                <div className="px-4 pt-4 sm:px-5"><CardHeader title="How the league split" subtitle="Managers who put each survivor in each place" /></div>
                <div className="overflow-x-auto">
                <table className="data-table">
                  <thead><tr>
                    <th className="!pr-1">Survivor</th>
                    {PLACES.map(p => <th key={p} className="text-center !px-1.5">{p}</th>)}
                    <th className="text-right !pl-1.5">Avg</th>
                  </tr></thead>
                  <tbody>
                    {split.map(row => {
                      const s = byId.get(row.id);
                      const max = Math.max(...row.counts);
                      return (
                        <tr key={row.id}>
                          <td className="!pr-1">
                            <Link href={`/survivors/${row.id}`} className="flex items-center gap-2 hover:underline decoration-line underline-offset-4">
                              {s && <SurvivorAvatar name={s.name} tribe={s.tribe} photoUrl={s.photo_url} size={22} />}
                              <span className="font-medium text-ink">{s?.name ?? '?'}</span>
                            </Link>
                          </td>
                          {row.counts.map((n, i) => (
                            <td key={i} className={cn('num text-center !px-1.5', n === 0 ? 'text-faint' : n === max ? 'font-bold text-ink' : 'text-muted',
                              exactAt(row.id, i + 1) && 'bg-positive/10')}
                              title={exactAt(row.id, i + 1) ? (actualPlace[row.id] === i + 1 ? `Finished ${PLACES[i]}` : `Tied ${PLACES[actualPlace[row.id] - 1]} — counts as exact here`) : undefined}>{n || '·'}</td>
                          ))}
                          <td className="num text-right text-muted !pl-1.5">{row.avg.toFixed(1)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
                <div className="px-4 sm:px-5 py-3 border-t border-line text-xs text-muted">
                  Avg is the average predicted place.{resultsIn && ' The shaded cell is where they actually finished.'}
                </div>
              </Card>
              <Card className="text-sm text-muted leading-relaxed">
                <b className="text-ink">How the Quinfecta counts.</b> Each place is scored on its own, up to {maxPoints}. Managers are ranked by Quinfecta points and that rank feeds the championship. <Link href="/rules#quinfecta" className="text-accent font-semibold">Rules</Link>
              </Card>
            </div>
          </div>
        </>
      )}
    </Page>
  );
}
