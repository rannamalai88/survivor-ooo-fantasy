'use client';

// ============================================================
// End-of-season pieces for Home: the champion + podium hero, the season
// honours (league superlatives) and the league honours (one per manager —
// the same list as the League Wrapped). Shown once the finale is scored
// (season-context `seasonOver`). Read from the standings `calculate` wrote
// and from lib/wrapped.ts.
// ============================================================

import Link from 'next/link';
import { fmtPts, fmtSigned, type Standings, type StandingRow } from '@/lib/standings';
import type { LeagueHonour } from '@/lib/wrapped';
import { formatRank } from '@/lib/utils';
import { Card, CardHeader, Badge, Button, ManagerAvatar, cn } from '@/components/ui';
import { IconCheck } from '@/components/ui/icons';

const MEDAL = ['🥇', '🥈', '🥉'];
const joinNames = (names: string[]) => names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;

function gameLine(r: StandingRow) {
  const part = (rank: number | null, label: string) => (rank ? `${formatRank(rank)} ${label}` : null);
  return [part(r.fantasyRank, 'Fantasy'), part(r.poolRank, 'Pool'), part(r.quinfectaRank, 'Quinfecta')].filter(Boolean).join(' · ');
}

function PodiumStep({ row, place, meId }: { row: StandingRow; place: number; meId?: string }) {
  const isMe = row.managerId === meId;
  const first = place === 1;
  return (
    <Link href={`/managers/${row.managerId}`} className={cn('flex-1 min-w-0 flex flex-col items-center text-center group', first ? 'order-2' : place === 2 ? 'order-1' : 'order-3')}>
      <div className={cn('leading-none mb-1.5', first ? 'text-3xl' : 'text-2xl')}>{MEDAL[place - 1]}</div>
      <ManagerAvatar name={row.name} size={first ? 60 : 46} me={isMe} />
      <div className={cn('mt-2 font-bold text-ink truncate max-w-full group-hover:underline decoration-line underline-offset-4', first ? 'text-xl' : 'text-base')}>{isMe ? 'You' : row.name}</div>
      <div className="num text-sm font-semibold text-muted">{fmtPts(row.championship)} pts</div>
      <div className={cn('mt-2 w-full rounded-t-xl border border-b-0 border-line flex items-start justify-center pt-2 text-xs font-bold text-muted',
        first ? 'h-20 bg-accent/15' : place === 2 ? 'h-14 bg-raised' : 'h-10 bg-raised/60')}>
        {formatRank(place)}
      </div>
    </Link>
  );
}

export function ChampionHero({ standings, meId, seasonName, surveyDone }: { standings: Standings; meId?: string; seasonName: string; surveyDone: boolean | null }) {
  const ranked = [...standings.rows].filter(r => r.rank).sort((a, b) => a.rank! - b.rank!);
  const [first, second, third] = ranked;
  if (!first) return null;
  const me = ranked.find(r => r.managerId === meId);
  const margin = second ? first.championship - second.championship : 0;

  return (
    <Card className="mb-4 overflow-hidden" padded={false}>
      <div className="px-4 sm:px-6 pt-4 sm:pt-5 bg-gradient-to-b from-accent/15 via-accent/5 to-transparent">
        <div className="flex items-center gap-2 flex-wrap mb-3">
          <span className="text-xs font-semibold text-muted">{seasonName} · Final standings</span>
          <Badge tone="accent">🏆 Season complete</Badge>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
          {first.managerId === meId ? <>You are the {seasonName} champion</> : <>{first.name} is the {seasonName} champion</>}
        </h1>
        <p className="text-sm text-muted mt-1">
          {fmtPts(first.championship)} championship points{second && <> — {margin > 0 ? <>{fmtPts(Math.round(margin * 100) / 100)} clear of {second.name}</> : <>level with {second.name}, ahead on card points</>}</>}. {gameLine(first)}.
        </p>

        <div className="flex items-end gap-2 sm:gap-4 mt-5 max-w-md mx-auto">
          {[first, second, third].filter(Boolean).map((r, i) => <PodiumStep key={r.managerId} row={r} place={i + 1} meId={meId} />)}
        </div>
      </div>

      <div className="border-t border-line px-4 sm:px-6 py-3 grid gap-2 sm:grid-cols-2 text-sm">
        {second && <div><span className="font-semibold text-ink">🥈 {second.name}</span> <span className="text-muted">— runner-up. {gameLine(second)}.</span></div>}
        {third && <div><span className="font-semibold text-ink">🥉 {third.name}</span> <span className="text-muted">— third. {gameLine(third)}.</span></div>}
      </div>

      <div className="border-t border-line px-4 sm:px-6 py-3 flex items-center justify-between gap-3 flex-wrap">
        <div className="text-sm text-muted">
          {me?.rank ? <>You finished <b className="text-ink">{formatRank(me.rank)}</b> of {ranked.length} with {fmtPts(me.championship)} points.</> : 'Thanks for playing.'}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button href="/survey" variant="secondary">{surveyDone ? <><IconCheck size={14} />Survey done</> : 'Exit survey'}</Button>
          <Button href="/wrapped">🎁 Your Season Wrapped</Button>
        </div>
      </div>
    </Card>
  );
}

function Honour({ icon, label, who, sub, href }: { icon: string; label: string; who: React.ReactNode; sub?: React.ReactNode; href?: string }) {
  const body = (
    <>
      <div className="text-xs font-medium text-muted">{icon} {label}</div>
      <div className="text-base font-bold tracking-tight text-ink mt-0.5 leading-snug">{who}</div>
      {sub && <div className="text-xs text-muted mt-0.5">{sub}</div>}
    </>
  );
  const cls = cn('rounded-xl bg-raised/60 px-3 py-2.5 block', href && 'hover:bg-raised transition-colors');
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function SeasonHonours({ standings, soleSurvivor }: { standings: Standings; soleSurvivor: string | null }) {
  const rows = standings.rows;
  if (!rows.length) return null;
  const top = <T,>(list: T[], score: (x: T) => number) => { const best = Math.max(...list.map(score)); return list.filter(x => score(x) === best); };

  const fantasy = rows.filter(r => r.fantasyRank === 1);
  const pool = rows.filter(r => r.poolRank === 1);
  const quin = rows.filter(r => r.quinfectaRank === 1);
  const cardPts = top(rows, r => r.rawCardPoints);
  const cards = rows.flatMap(r => Object.entries(r.cards).map(([ep, total]) => ({ name: r.name, id: r.managerId, episode: Number(ep), total })));
  const highCard = cards.length ? top(cards, c => c.total) : [];
  const lucky = top(rows, r => r.luck)[0];
  const unlucky = top(rows, r => -r.luck)[0];
  const couple = standings.couples[0];

  return (
    <Card>
      <CardHeader title="Season honours" subtitle="The shout-outs" action={<Link href="/leaderboard" className="text-accent font-semibold">Full standings</Link>} />
      <div className="grid grid-cols-2 gap-2">
        {fantasy.length > 0 && <Honour icon="⚔️" label="Head-to-Head table" who={joinNames(fantasy.map(r => r.name))} sub={`${fantasy[0].h2hPoints} pts · ${fantasy[0].won}-${fantasy[0].drawn}-${fantasy[0].lost}`} href="/leaderboard" />}
        {pool.length > 0 && <Honour icon="🌊" label="Survivor Pool" who={joinNames(pool.map(r => r.name))} sub={`${pool[0].weeksSurvived} weeks survived`} href="/pool" />}
        {quin.length > 0 && <Honour icon="🎯" label="Quinfecta" who={joinNames(quin.map(r => r.name))} sub="Best final-five call" href="/quinfecta" />}
        {couple && <Honour icon="💞" label="Top couple" who={couple.label} sub={`${fmtPts(Math.round(couple.championship * 100) / 100)} combined points`} href="/leaderboard" />}
        {cardPts.length > 0 && <Honour icon="📈" label="Most card points" who={joinNames(cardPts.map(r => r.name))} sub={`${cardPts[0].rawCardPoints} across the season`} />}
        {highCard.length > 0 && <Honour icon="🔥" label="Card of the season" who={`${highCard[0].total} — ${joinNames(highCard.map(c => c.name))}`} sub={highCard.length === 1 ? `Episode ${highCard[0].episode}` : undefined}
          href={highCard.length === 1 ? `/breakdown/${highCard[0].id}/${highCard[0].episode}` : undefined} />}
        {lucky && lucky.luck > 0 && <Honour icon="🍀" label="Luckiest schedule" who={lucky.name} sub={`${fmtSigned(lucky.luck)} wins vs all-play`} />}
        {unlucky && unlucky.luck < 0 && <Honour icon="😤" label="Most robbed" who={unlucky.name} sub={`${fmtSigned(unlucky.luck)} wins vs all-play`} />}
        {soleSurvivor && <Honour icon="👑" label="Sole Survivor" who={soleSurvivor} sub="Won the actual show" href="/survivors" />}
      </div>
    </Card>
  );
}

/** One honour for every manager, in finishing order. Each opens that manager's Wrapped. */
export function LeagueHonours({ honours, meId }: { honours: LeagueHonour[]; meId?: string }) {
  if (!honours.length) return null;
  return (
    <Card>
      <CardHeader title="League honours" subtitle="One for everybody" action={<Link href="/wrapped?m=league" className="text-accent font-semibold">League Wrapped</Link>} />
      <div className="grid gap-2 sm:grid-cols-2">
        {honours.map(h => {
          const isMe = h.managerId === meId;
          return (
            <Link key={h.managerId} href={isMe ? '/wrapped' : `/wrapped?m=${h.managerId}`}
              className={cn('rounded-xl px-3 py-2.5 flex items-start gap-3 transition-colors', isMe ? 'bg-accent/10 hover:bg-accent/15' : 'bg-raised/60 hover:bg-raised')}>
              <span className="text-2xl leading-none mt-0.5" aria-hidden>{h.emoji}</span>
              <span className="min-w-0">
                <span className="block text-xs font-medium text-muted">{h.title}</span>
                <span className="block text-base font-bold tracking-tight text-ink leading-snug">{h.name}{isMe ? ' (you)' : ''}{h.rank ? <span className="text-xs font-medium text-faint"> · {formatRank(h.rank)}</span> : null}</span>
                <span className="block text-xs text-muted mt-0.5">{h.line}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </Card>
  );
}
