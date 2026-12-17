'use client';

// ============================================================
// Standings — /leaderboard
// Championship · Head to Head (with luck + all-play) · Weekly cards · Pool · Quinfecta · Couples
// ============================================================

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useSeason } from '@/hooks/useSeason';
import { useSeasonContext } from '@/lib/season-context';
import { loadStandings, fmtPts, fmtSigned, type Standings, type StandingRow } from '@/lib/standings';
import { loadTitleOdds, fmtOdds, ODDS_SIMULATIONS, type TitleOdds } from '@/lib/title-odds';
import { PLACEMENT_CURVE, WEIGHTS, QUINFECTA_EXACT, QUINFECTA_ADJACENT, QUINFECTA_PERFECT_BONUS } from '@/lib/constants';
import { formatRank } from '@/lib/utils';
import { Page, PageHeader, Card, CardHeader, Segmented, Badge, ManagerAvatar, ResultPill, EmptyState, Skeleton, cn } from '@/components/ui';
import { RankLines, Sparkline } from '@/components/charts';

type Tab = 'championship' | 'h2h' | 'cards' | 'pool' | 'quinfecta' | 'couples';
const POOL_TONE: Record<string, 'positive' | 'negative' | 'neutral' | 'accent'> = { active: 'positive', finished: 'accent', drowned: 'negative', burnt: 'neutral' };
const QUINFECTA_MAX = QUINFECTA_EXACT * 5 + QUINFECTA_PERFECT_BONUS;

export default function LeaderboardPage() {
  const { manager } = useAuth();
  const { season } = useSeason();
  const { seasonOver } = useSeasonContext();
  const [data, setData] = useState<Standings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('championship');
  const [odds, setOdds] = useState<TitleOdds | null>(null);

  useEffect(() => { loadStandings().then(setData).catch(e => setError(e.message)); }, []);
  useEffect(() => { loadTitleOdds().then(setOdds).catch(console.error); }, []);

  const byChampionship = useMemo(() => data ? [...data.rows].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || b.rawCardPoints - a.rawCardPoints) : [], [data]);
  const byH2H = useMemo(() => data ? [...data.rows].sort((a, b) => (a.fantasyRank ?? 99) - (b.fantasyRank ?? 99) || b.rawCardPoints - a.rawCardPoints) : [], [data]);

  const byPool = useMemo(() => data ? [...data.rows].sort((a, b) => (a.poolRank ?? 99) - (b.poolRank ?? 99) || b.weeksSurvived - a.weeksSurvived || a.name.localeCompare(b.name)) : [], [data]);
  const byQuinfecta = useMemo(() => data ? [...data.rows].sort((a, b) => (a.quinfectaRank ?? 99) - (b.quinfectaRank ?? 99) || a.name.localeCompare(b.name)) : [], [data]);
  const quinfectaScored = !!data && data.rows.some(r => r.quinfectaRank !== null);

  const isMe = (r: StandingRow) => r.managerId === manager?.id;
  const latest = data?.scoredEpisodes[data.scoredEpisodes.length - 1];

  const NameCell = ({ r }: { r: StandingRow }) => (
    <td>
      <Link href={`/managers/${r.managerId}`} className="flex items-center gap-2.5 min-w-[120px] hover:underline decoration-line underline-offset-4">
        <ManagerAvatar name={r.name} size={26} me={isMe(r)} />
        <span className={cn('text-ink', isMe(r) ? 'font-bold' : 'font-medium')}>{r.name}</span>
      </Link>
    </td>
  );
  const rowCls = (r: StandingRow) => cn(isMe(r) && 'bg-accent/[0.07]');

  if (error) return <Page><EmptyState icon="⚠️" title="Couldn't load standings">{error}</EmptyState></Page>;

  return (
    <Page width="lg">
      <PageHeader title={seasonOver ? 'Final standings' : 'Standings'} subtitle={`${season?.name ?? ''}${seasonOver ? ' · season complete' : latest ? ` · through Episode ${latest}` : ''}`} />
      <Segmented value={tab} onChange={setTab} className="mb-4" options={[
        { value: 'championship', label: 'Championship' }, { value: 'h2h', label: 'Head to Head' },
        { value: 'cards', label: 'Weekly cards' }, { value: 'pool', label: 'Pool' }, { value: 'quinfecta', label: 'Quinfecta' },
        { value: 'couples', label: 'Couples' },
      ]} />

      {!data ? <Skeleton className="h-96 w-full" /> : data.scoredEpisodes.length === 0 ? (
        <EmptyState icon="🏆" title="Standings appear once Episode 2 is scored." />
      ) : (<>
        {tab === 'championship' && (<>
          <Card padded={false} className="overflow-x-auto mb-4">
            <table className="data-table">
              <thead><tr><th>#</th><th>Manager</th><th>Fantasy</th><th>Pool</th><th>Quinfecta</th><th className="text-right">Total</th>{odds && !odds.decided && <th className="text-right" title="Chance of finishing 1st overall, from simulating the rest of the season">To win</th>}</tr></thead>
              <tbody>
                {byChampionship.map(r => (
                  <tr key={r.managerId} className={rowCls(r)}>
                    <td className="num text-muted font-semibold w-10">{r.rank ? formatRank(r.rank) : '—'}</td>
                    <NameCell r={r} />
                    <td className="num"><span className="text-ink">{fmtPts(r.champFantasy)}</span> <span className="text-faint text-xs">{r.fantasyRank ? formatRank(r.fantasyRank) : ''}</span></td>
                    <td className="num"><span className="text-ink">{fmtPts(r.champPool)}</span> <span className="text-faint text-xs">{r.poolRank ? formatRank(r.poolRank) : ''}</span></td>
                    <td className="num">{r.quinfectaRank ? <><span className="text-ink">{fmtPts(r.champQuinfecta)}</span> <span className="text-faint text-xs">{formatRank(r.quinfectaRank)}</span></> : <span className="text-faint text-xs">after finale</span>}</td>
                    <td className="num text-right text-base font-bold text-ink">{fmtPts(r.championship)}</td>
                    {odds && !odds.decided && (() => {
                      const o = odds.byManager[r.managerId];
                      return (
                        <td className="num text-right" title={o ? `Top 3: ${fmtOdds(o.podium)} · average finish ${o.avgRank.toFixed(1)}` : undefined}>
                          {o ? <span className={cn('font-semibold', o.title >= 0.005 ? 'text-ink' : 'text-faint')}>{fmtOdds(o.title)}</span> : '—'}
                        </td>
                      );
                    })()}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card className="text-sm text-muted leading-relaxed">
            <b className="text-ink">How the championship works.</b> Each game is ranked on its own — Fantasy (Head-to-Head points, tiebreak card points), Pool (weeks survived) and Quinfecta (finale).
            Places 1st–12th earn {PLACEMENT_CURVE.join(' / ')}, multiplied by Fantasy ×{WEIGHTS.fantasy}, Pool ×{WEIGHTS.pool}, Quinfecta ×{WEIGHTS.quinfecta}. Ties split the points for the places they share.
            {odds && !odds.decided && (<>
              <br /><br />
              <b className="text-ink">To win</b> is each manager&apos;s chance of finishing 1st, from playing out the rest of the season {ODDS_SIMULATIONS.toLocaleString()} times from Episode {odds.throughEpisode}&apos;s standings.
              Each run draws everyone&apos;s remaining cards around their season average, sends survivors home in a random order, plays the Pool with random picks, and assumes unused Double Fixture / Point Shield chips get played.
              Quinfecta predictions stay private until the finale locks, so until then everyone&apos;s is a random guess. Hover a percentage for top-3 odds.
            </>)}
          </Card>
        </>)}

        {tab === 'h2h' && (<>
          <Card padded={false} className="overflow-x-auto mb-4">
            <table className="data-table">
              <thead><tr><th>#</th><th>Manager</th><th className="text-right">W-D-L</th><th className="text-right">Pts</th><th className="text-right">Card pts</th><th className="text-right" title="Other managers' cards you outscored, summed over every week">All-play</th><th className="text-right" title="Actual wins minus the wins your all-play record predicts">Luck</th><th>Form</th></tr></thead>
              <tbody>
                {byH2H.map(r => (
                  <tr key={r.managerId} className={rowCls(r)}>
                    <td className="num text-muted font-semibold w-10">{r.fantasyRank ? formatRank(r.fantasyRank) : '—'}</td>
                    <NameCell r={r} />
                    <td className="num text-right text-muted">{r.won}-{r.drawn}-{r.lost}</td>
                    <td className="num text-right font-bold text-ink">{r.h2hPoints}</td>
                    <td className={cn('num text-right', r.rawCardPoints < 0 ? 'text-negative' : 'text-ink')}>{r.rawCardPoints}</td>
                    <td className="num text-right text-muted">{r.shadowGames ? `${r.shadowBeat}/${r.shadowGames}` : '—'}</td>
                    <td className={cn('num text-right font-medium', r.luck > 0.25 ? 'text-positive' : r.luck < -0.25 ? 'text-negative' : 'text-muted')}>{r.played ? fmtSigned(r.luck) : '—'}</td>
                    <td><div className="flex gap-0.5">{r.form.slice(-5).map((f, i) => <ResultPill key={i} result={f} />)}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card className="mb-4">
            <CardHeader title="Head-to-head rank by episode" subtitle="You in blue · hover for everyone" />
            <RankLines series={data.rows.map(r => ({ id: r.managerId, name: r.name, points: r.rankHistory }))} highlightId={manager?.id} episodes={data.scoredEpisodes} total={data.rows.length} height={260} />
          </Card>
          <p className="text-xs text-muted">Win 3 · Draw 1 · Loss 0 (Double Fixture and Point Shield included). <b className="text-ink">All-play</b> is your record if you&apos;d played every card each week. <b className="text-ink">Luck</b> = actual wins − wins your all-play record predicts; positive means your opponents underperformed.</p>
        </>)}

        {tab === 'cards' && (
          <Card padded={false} className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th>Manager</th>{data.scoredEpisodes.map(ep => <th key={ep} className="text-right">E{ep}</th>)}<th className="text-right">Total</th><th>Trend</th></tr></thead>
              <tbody>
                {byH2H.map(r => (
                  <tr key={r.managerId} className={rowCls(r)}>
                    <NameCell r={r} />
                    {data.scoredEpisodes.map(ep => {
                      const v = r.cards[ep];
                      const best = Math.max(...data.rows.map(x => x.cards[ep] ?? -Infinity));
                      return (
                        <td key={ep} className="text-right">
                          {v === undefined ? <span className="text-faint">—</span> : (
                            <Link href={`/breakdown/${r.managerId}/${ep}`} className={cn('num font-semibold hover:underline', v < 0 ? 'text-negative' : 'text-ink', v === best && 'rounded-md bg-positive/15 px-1.5 py-0.5')}>{v}</Link>
                          )}
                        </td>
                      );
                    })}
                    <td className="num text-right font-bold text-ink">{r.rawCardPoints}</td>
                    <td><Sparkline values={data.scoredEpisodes.map(ep => r.cards[ep] ?? 0)} /></td>
                  </tr>
                ))}
                <tr>
                  <td className="text-muted text-xs font-semibold">League avg</td>
                  {data.scoredEpisodes.map(ep => <td key={ep} className="num text-right text-muted">{data.leagueAvg[ep] ?? '—'}</td>)}
                  <td /><td />
                </tr>
              </tbody>
            </table>
            <div className="px-4 py-3 text-xs text-muted border-t border-line">Tap any score for its breakdown. Highlighted = top card that week.</div>
          </Card>
        )}

        {tab === 'pool' && (
          <Card padded={false} className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th>#</th><th>Manager</th><th>Status</th><th className="text-right">Weeks<span className="hidden sm:inline"> survived</span></th><th className="text-right" title={`Pool placement points × ${WEIGHTS.pool}`}>Champ<span className="hidden sm:inline"> pts</span></th></tr></thead>
              <tbody>
                {byPool.map(r => (
                  <tr key={r.managerId} className={rowCls(r)}>
                    <td className="num text-muted font-semibold w-10">{r.poolRank ? formatRank(r.poolRank) : '—'}</td>
                    <NameCell r={r} />
                    <td><Badge tone={POOL_TONE[r.poolStatus] || 'neutral'}>{r.poolStatus}</Badge>{r.idolUsed && <span className="ml-1.5" title="Dynasty Idol used">🛡️</span>}</td>
                    <td className="num text-right font-bold text-ink">{r.weeksSurvived}</td>
                    <td className="num text-right text-muted">{fmtPts(r.champPool)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-4 py-3 text-xs text-muted border-t border-line">Ranked by weeks survived; ties split the points for the places they share. <Link href="/pool" className="text-accent font-semibold whitespace-nowrap">Every pick on the Pool board</Link></div>
          </Card>
        )}

        {tab === 'quinfecta' && (!quinfectaScored ? (
          <EmptyState icon="🎯" title="The Quinfecta is scored after the finale.">Everyone&apos;s final five appears on the <Link href="/quinfecta" className="text-accent font-semibold">Quinfecta page</Link> once the finale locks.</EmptyState>
        ) : (
          <Card padded={false} className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th>#</th><th>Manager</th><th className="text-right" title={`Out of ${QUINFECTA_MAX}`}><span className="hidden sm:inline">Quinfecta </span>pts</th><th className="text-right" title={`Quinfecta placement points × ${WEIGHTS.quinfecta}`}>Champ<span className="hidden sm:inline"> pts</span></th></tr></thead>
              <tbody>
                {byQuinfecta.map(r => (
                  <tr key={r.managerId} className={rowCls(r)}>
                    <td className="num text-muted font-semibold w-10">{r.quinfectaRank ? formatRank(r.quinfectaRank) : '—'}</td>
                    <NameCell r={r} />
                    <td className="num text-right font-bold text-ink">{r.quinfectaScore}</td>
                    <td className="num text-right text-muted">{fmtPts(r.champQuinfecta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-4 py-3 text-xs text-muted border-t border-line">Exact place +{QUINFECTA_EXACT}, one place off +{QUINFECTA_ADJACENT}, all five exact +{QUINFECTA_PERFECT_BONUS} (max {QUINFECTA_MAX}). <Link href="/quinfecta" className="text-accent font-semibold whitespace-nowrap">Everyone&apos;s final five</Link></div>
          </Card>
        ))}

        {tab === 'couples' && (
          <Card padded={false} className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th>#</th><th>Couple</th><th>Partners</th><th className="text-right">Total</th></tr></thead>
              <tbody>
                {data.couples.map(c => {
                  const mine = !!manager && c.managerIds.includes(manager.id);
                  return (
                    <tr key={c.label} className={cn(mine && 'bg-accent/[0.07]')}>
                      <td className="num text-muted font-semibold w-10">{formatRank(c.rank)}</td>
                      <td className="font-semibold text-ink">{c.label}</td>
                      <td className="text-muted text-xs">{c.managerIds.map(id => { const r = data.rows.find(x => x.managerId === id); return r ? `${r.name} ${fmtPts(r.championship)}` : ''; }).join(' + ')}</td>
                      <td className="num text-right font-bold text-ink">{fmtPts(c.championship)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="px-4 py-3 text-xs text-muted border-t border-line">Couples score the sum of both partners&apos; championship points.</div>
          </Card>
        )}
      </>)}
    </Page>
  );
}
