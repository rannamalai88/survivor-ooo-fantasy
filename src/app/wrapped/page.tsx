'use client';

// ============================================================
// Season Wrapped — /wrapped  (?m=<managerId> to see someone else's,
// ?m=league for the whole league's season and everyone's honour)
// A tap-through story of one manager's season: cards, favourite
// castaways, calls landed, the crowd, head-to-head, chips, the side
// games, a persona and the final finish. Numbers come from lib/wrapped.ts.
// Unwraps once the finale is scored. The slides sit on a fixed, saturated
// "stage" (wrap-* tokens in globals.css) that looks the same in both themes.
// ============================================================

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import AuthGuard from '@/components/auth/AuthGuard';
import { useAuth } from '@/context/AuthContext';
import { useSeasonContext } from '@/lib/season-context';
import { loadWrapped, type Wrapped, type WrappedLeague, type WSurvivor } from '@/lib/wrapped';
import { fmtPts, fmtSigned } from '@/lib/standings';
import { formatRank } from '@/lib/utils';
import { Page, Button, EmptyState, Skeleton, SurvivorAvatar, cn } from '@/components/ui';
import { IconChevronLeft, IconChevronRight } from '@/components/ui/icons';

// ---- On-stage type ---------------------------------------------------------------
const Kicker = ({ children }: { children: React.ReactNode }) => <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-wrap-on/80">{children}</div>;
const Headline = ({ children, className }: { children: React.ReactNode; className?: string }) => <h2 className={cn('text-[27px] leading-[1.12] font-extrabold tracking-tight', className)}>{children}</h2>;
const Big = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={cn('text-[80px] leading-[0.95] font-black tracking-tighter text-wrap-pop num', className)}>{children}</div>;
const Body = ({ children, className }: { children: React.ReactNode; className?: string }) => <p className={cn('text-[15px] leading-snug text-wrap-on/85', className)}>{children}</p>;
const Pop = ({ children }: { children: React.ReactNode }) => <b className="text-wrap-pop font-bold">{children}</b>;
const Tile = ({ label, children, className }: { label?: React.ReactNode; children: React.ReactNode; className?: string }) => (
  <div className={cn('rounded-2xl bg-wrap-on/10 px-3.5 py-2.5', className)}>
    {label && <div className="text-[10px] font-bold uppercase tracking-wider text-wrap-on/80 mb-0.5">{label}</div>}
    <div className="text-sm leading-snug text-wrap-on">{children}</div>
  </div>
);
const Face = ({ s, size = 88 }: { s: WSurvivor; size?: number }) => <SurvivorAvatar name={s.name} tribe={s.tribe} photoUrl={s.photo_url} size={size} />;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const joinNames = (names: string[]) => names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
const LEAGUE = 'league';   // the ?m= value for the league's Wrapped
/** A scoreline: "45–30", or "50 to −5" when a card went negative (a dash next to a minus sign is unreadable). */
const scoreline = (a: number, b: number) => (a < 0 || b < 0 ? `${String(a).replace('-', '−')} to ${String(b).replace('-', '−')}` : `${a}–${b}`);

interface Slide { key: string; bg: string; body: React.ReactNode }

function buildSlides(w: Wrapped, isMe: boolean, league: WrappedLeague): Slide[] {
  const You = isMe ? 'You' : w.name;
  const your = isMe ? 'your' : `${w.name}'s`;
  const Your = isMe ? 'Your' : `${w.name}'s`;
  const them = isMe ? 'you' : w.name;
  const slides: Slide[] = [];
  const maxCard = Math.max(1, ...w.cards.byEpisode.map(c => c.total));
  const totalAttempts = w.slots.reduce((s, x) => s + x.attempts, 0);
  const fav = w.picks.backed[0];

  // 1 — cover
  slides.push({ key: 'cover', bg: 'bg-wrap-6', body: (<>
    <Kicker>{league.seasonName} · Fantasy</Kicker>
    <div className="text-6xl">🔥</div>
    <Headline className="!text-[40px] !leading-[1.02]">{Your} Season <span className="text-wrap-pop">Wrapped</span></Headline>
    <Body>{plural(w.cards.weeks, 'week')}. {plural(w.picks.made, 'pick')}. {plural(league.managers.length, 'manager')}. One champion.</Body>
    <Body className="!text-wrap-on/80">Tap the right side to keep going →</Body>
  </>) });

  // 2 — card points
  slides.push({ key: 'points', bg: 'bg-wrap-1', body: (<>
    <Kicker>The scoreboard</Kicker>
    <Body>{You} put up</Body>
    <Big>{w.cards.total}</Big>
    <Body>card points across {plural(w.cards.weeks, 'week')} — {w.cards.rank === 1 ? <Pop>the most in the league</Pop> : <><Pop>{formatRank(w.cards.rank)}</Pop> most in the league</>}.</Body>
    <div className="grid grid-cols-3 gap-2">
      <Tile label="Avg card"><span className="text-xl font-bold num">{w.cards.average}</span></Tile>
      <Tile label="Weeks on top"><span className="text-xl font-bold num">{w.cards.weeksOnTop}</span></Tile>
      <Tile label="Beat the avg"><span className="text-xl font-bold num">{w.cards.aboveAverage}/{w.cards.weeks}</span></Tile>
    </div>
  </>) });

  // 3 — best and worst week
  if (w.cards.best) slides.push({ key: 'weeks', bg: 'bg-wrap-4', body: (<>
    <Kicker>Peak week</Kicker>
    <Headline>Episode {w.cards.best.episode} was {your} night</Headline>
    {w.cards.best.title && <Body className="italic">&ldquo;{w.cards.best.title}&rdquo;</Body>}
    <Big>{w.cards.best.total}</Big>
    <Body>The league averaged {w.cards.best.leagueAvg}. {w.cards.best.rank === 1 ? <>That was the <Pop>best card of the week</Pop>.</> : <>The <Pop>{formatRank(w.cards.best.rank)}</Pop> best card that week.</>}</Body>
    <div>
      <div className="flex items-end gap-1 h-14" aria-hidden>
        {w.cards.byEpisode.map(c => (
          <div key={c.episode} className={cn('flex-1 rounded-t-[3px]', c.episode === w.cards.best!.episode ? 'bg-wrap-pop' : c.episode === w.cards.worst?.episode ? 'bg-wrap-on/80' : 'bg-wrap-on/30')}
            style={{ height: `${Math.max(6, (Math.max(0, c.total) / maxCard) * 100)}%` }} />
        ))}
      </div>
      <div className="flex gap-1 mt-1 text-[9px] text-wrap-on/80 num">{w.cards.byEpisode.map(c => <span key={c.episode} className="flex-1 text-center">{c.episode}</span>)}</div>
    </div>
    {w.cards.worst && <Tile label="The one to forget">{w.cards.worst.missed ? <>Episode {w.cards.worst.episode}: no card went in. <b>0</b> points while the league averaged {w.cards.worst.leagueAvg}.</> : <>Episode {w.cards.worst.episode}: <b>{w.cards.worst.total}</b> points, against a league average of {w.cards.worst.leagueAvg}.</>}</Tile>}
  </>) });

  // 4 — ride or die
  if (fav) slides.push({ key: 'favourite', bg: 'bg-wrap-2', body: (<>
    <Kicker>Ride or die</Kicker>
    <Face s={fav.survivor} size={104} />
    <Headline>{You} backed {fav.survivor.name} <span className="text-wrap-pop">{fav.count}&nbsp;times</span></Headline>
    <Body>across Reward, Immunity and Most Other Points. That faith paid back <Pop>{plural(fav.points, 'point')}</Pop>.</Body>
    {w.picks.backed.length > 1 && (
      <div className="grid grid-cols-2 gap-2">
        {w.picks.backed.slice(1, 3).map(t => (
          <Tile key={t.survivor.id}><span className="flex items-center gap-2"><Face s={t.survivor} size={30} /><span><b>{t.survivor.name}</b><br /><span className="text-wrap-on/80 text-xs">{t.count} picks · {t.points} pts</span></span></span></Tile>
        ))}
      </div>
    )}
  </>) });

  // 5 — MVP
  if (w.picks.mvp) slides.push({ key: 'mvp', bg: 'bg-wrap-3', body: (<>
    <Kicker>Most valuable castaway</Kicker>
    <Face s={w.picks.mvp.survivor} size={104} />
    <Headline>{w.picks.mvp.survivor.name} earned {them} <span className="text-wrap-pop">{plural(w.picks.mvp.points, 'point')}</span></Headline>
    <Body>More than anyone else on {your} cards, from {plural(w.picks.mvp.count, 'pick')}.</Body>
    {w.picks.bestLine && <Tile label="Best single call">{w.picks.bestLine.survivor.name} for {w.picks.bestLine.slotLabel}, Episode {w.picks.bestLine.episode}: <b>+{w.picks.bestLine.total}</b></Tile>}
    {w.picks.letdown && <Tile label="The letdown">{w.picks.letdown.survivor.name}: {plural(w.picks.letdown.count, 'pick')}, just {plural(w.picks.letdown.points, 'point')}.</Tile>}
    {!w.picks.letdown && w.picks.worstLine && w.picks.worstLine.total < 0 && <Tile label="Ouch">{w.picks.worstLine.survivor.name} for {w.picks.worstLine.slotLabel}, Episode {w.picks.worstLine.episode}: <b>{w.picks.worstLine.total}</b></Tile>}
  </>) });

  // 6 — going home
  slides.push({ key: 'boots', bg: 'bg-wrap-6', body: (<>
    <Kicker>The hit list</Kicker>
    <div className="text-5xl">🔥</div>
    <Headline>{w.picks.bootsCalled.length > 0 ? <>{You} called <span className="text-wrap-pop">{plural(w.picks.bootsCalled.length, 'boot')}</span></> : <>{You} never called a boot</>}</Headline>
    <Body>{w.picks.bootsCalled.length > 0 ? 'Named before Jeff snuffed the torch:' : 'Eleven tribal councils, eleven surprises. The tribe kept its secrets.'}</Body>
    {w.picks.bootsCalled.length > 0 && (
      <div className="flex flex-wrap gap-2">
        {w.picks.bootsCalled.map(b => <span key={`${b.episode}-${b.survivor.id}`} className="inline-flex items-center gap-1.5 rounded-full bg-wrap-on/10 pl-1 pr-3 py-1 text-sm"><Face s={b.survivor} size={26} />{b.survivor.name}<span className="text-wrap-on/80 text-xs num">E{b.episode}</span></span>)}
      </div>
    )}
    {w.picks.target && <Tile label="Most wanted">{You} picked <b>{w.picks.target.survivor.name}</b> to go home {plural(w.picks.target.count, 'time')}{w.picks.target.hits > 0 ? <> — and got it right {w.picks.target.hits === 1 ? 'once' : `${w.picks.target.hits} times`}.</> : <> — and {w.picks.target.survivor.name} never left on cue.</>}</Tile>}
  </>) });

  // 7 — report card
  slides.push({ key: 'slots', bg: 'bg-wrap-5', body: (<>
    <Kicker>Report card</Kicker>
    <Headline><span className="text-wrap-pop">{w.picks.hits}</span> of {totalAttempts} calls landed</Headline>
    <Body>{w.picks.hitRank === 1 ? <>The <Pop>most in the league</Pop>.</> : <><Pop>{formatRank(w.picks.hitRank)}</Pop> most in the league.</>}</Body>
    <div className="space-y-2.5">
      {w.slots.map(s => (
        <div key={s.key}>
          <div className="flex items-baseline justify-between text-sm mb-1"><span>{s.icon} {s.label}</span><span className="num text-wrap-on/80 text-xs"><b className="text-wrap-on text-sm">{s.hits}/{s.attempts}</b> · {formatRank(s.rank)}</span></div>
          <div className="h-2 rounded-full bg-wrap-on/15 overflow-hidden"><div className="h-full rounded-full bg-wrap-pop" style={{ width: `${s.attempts ? (s.hits / s.attempts) * 100 : 0}%` }} /></div>
        </div>
      ))}
    </div>
  </>) });

  // 8 — the crowd
  slides.push({ key: 'crowd', bg: 'bg-wrap-1', body: (<>
    <Kicker>With the crowd, or against it</Kicker>
    <Big>{w.crowd.solo}</Big>
    <Body>{w.crowd.solo === 1 ? 'pick' : 'picks'} that <Pop>nobody else</Pop> in the league made{w.crowd.solo > 0 ? <> — worth {plural(w.crowd.soloPoints, 'point')}</> : null}. {w.crowd.soloRank === 1 ? 'The most in the league.' : w.crowd.soloRank >= w.leagueSize ? 'The fewest in the league.' : `${formatRank(w.crowd.soloRank)} most in the league.`}</Body>
    <div className="space-y-2">
      {w.crowd.twin && <Tile label={w.crowd.partner?.name === w.crowd.twin.name ? 'Pick twin — and other half' : 'Pick twin'}><b>{w.crowd.twin.name}</b> — {w.crowd.twin.same} identical picks out of {w.crowd.compared}.</Tile>}
      {w.crowd.opposite && <Tile label="Polar opposite"><b>{w.crowd.opposite.name}</b> — only {w.crowd.opposite.same} in common.</Tile>}
      {w.crowd.partner && w.crowd.partner.name !== w.crowd.twin?.name && w.crowd.partner.name !== w.crowd.opposite?.name && <Tile label="At home">{You} and <b>{w.crowd.partner.name}</b> agreed on {w.crowd.partner.same} picks.</Tile>}
      <Tile label="Chalk"><b>{Math.round(w.crowd.chalkRate * 100)}%</b> of {your} picks were the week&apos;s favourite.</Tile>
    </div>
  </>) });

  // 9 — head to head
  slides.push({ key: 'h2h', bg: 'bg-wrap-4', body: (<>
    <Kicker>Head to head</Kicker>
    <Big className="!text-[68px]">{w.h2h.won}-{w.h2h.drawn}-{w.h2h.lost}</Big>
    <Body>{plural(w.h2h.points, 'point')}{w.h2h.rank ? <> — <Pop>{formatRank(w.h2h.rank)}</Pop> in the table</> : null}.{w.h2h.streak >= 2 ? ` Best run: ${w.h2h.streak} wins in a row.` : ''}</Body>
    <div className="space-y-2">
      {w.h2h.biggestWin && <Tile label="Biggest win">Beat <b>{w.h2h.biggestWin.opponentName}</b> {scoreline(w.h2h.biggestWin.myCard, w.h2h.biggestWin.theirCard)} in Episode {w.h2h.biggestWin.episode}.</Tile>}
      {w.h2h.worstLoss && <Tile label="Roughest night">Lost to <b>{w.h2h.worstLoss.opponentName}</b> {scoreline(w.h2h.worstLoss.myCard, w.h2h.worstLoss.theirCard)} in Episode {w.h2h.worstLoss.episode}.</Tile>}
      <Tile label="The schedule">{w.h2h.luck >= 0.5 ? <>Kind. <b>{fmtSigned(w.h2h.luck)}</b> wins more than {your} cards earned against the whole league.</> : w.h2h.luck <= -0.5 ? <>Cruel. <b>{fmtSigned(w.h2h.luck)}</b> wins versus what {your} cards earned against the whole league.</> : <>Fair. {Your} record is what {your} cards deserved.</>}</Tile>
      {w.h2h.allPlayGames > 0 && <Tile label="Against everyone, every week">{Your} cards beat <b>{Math.round((w.h2h.allPlayWon / w.h2h.allPlayGames) * 100)}%</b> of the cards they faced.</Tile>}
    </div>
  </>) });

  // 10 — chips
  slides.push({ key: 'chips', bg: 'bg-wrap-3', body: (<>
    <Kicker>Chips</Kicker>
    <Headline>{w.chips.length === 0 ? <>{You} never played a chip</> : <>{You} played <span className="text-wrap-pop">{w.chips.length} of {w.chips.length + w.chipsUnused.length}</span></>}</Headline>
    {w.chips.length > 0 && <Body>{w.chips.filter(c => c.good).length === w.chips.length ? (w.chips.length === 1 ? 'And it paid off.' : 'Every one of them paid off.') : w.chips.some(c => c.good) ? `${w.chips.filter(c => c.good).length} of ${w.chips.length} paid off.` : 'None of them landed. It happens.'}</Body>}
    <div className="space-y-2">
      {w.chips.map(c => <Tile key={`${c.id}-${c.episode}`} className="!py-2" label={`Episode ${c.episode}`}><span className="mr-1">{c.icon}</span><b>{c.name}</b> {c.good ? '✓' : '✗'}<br /><span className="text-wrap-on/85">{c.note}</span></Tile>)}
      {w.chipsUnused.length > 0 && <Tile label="Left in the bag">{w.chipsUnused.join(', ')}</Tile>}
    </div>
  </>) });

  // 11 — pool + quinfecta
  slides.push({ key: 'side', bg: 'bg-wrap-2', body: (<>
    <Kicker>The side games</Kicker>
    <Headline>🌊 <span className="text-wrap-pop">{plural(w.pool.weeks, 'week')}</span> in the Pool</Headline>
    <Body>
      {w.pool.status === 'finished' ? 'Still afloat at the finale.' : w.pool.status === 'burnt' ? 'Ran out of survivors to pick — Burnt, not drowned.' : w.pool.drownedOn ? `Drowned in Episode ${w.pool.drownedEpisode} with ${w.pool.drownedOn.name}.` : w.pool.drownedEpisode ? `Drowned in Episode ${w.pool.drownedEpisode}.` : 'Drowned.'}
      {w.pool.rank ? ` ${formatRank(w.pool.rank)} in the Pool.` : ''}{w.pool.idolUsed ? ' The Dynasty Idol was played.' : ''}{w.pool.backdoorHits > 0 ? ` Came back through the Backdoor ${w.pool.backdoorHits === 1 ? 'once' : `${w.pool.backdoorHits} times`}.` : ''}
    </Body>
    {w.quinfecta && (<>
      <Headline className="!text-[22px]">🎯 Quinfecta: <span className="text-wrap-pop">{plural(w.quinfecta.score, 'point')}</span>{w.quinfecta.rank ? <span className="text-wrap-on/80 text-base font-semibold"> · {formatRank(w.quinfecta.rank)}</span> : null}</Headline>
      <div className="grid grid-cols-5 gap-1.5">
        {w.quinfecta.picks.map(p => (
          <div key={p.place} className={cn('rounded-xl px-1 py-2 flex flex-col items-center gap-1 text-center', p.points > 0 ? 'bg-wrap-on/20' : 'bg-wrap-on/10')} title={p.note}>
            <span className="text-[10px] font-bold text-wrap-on/80">{formatRank(p.place)}</span>
            {p.survivor ? <Face s={p.survivor} size={34} /> : <span className="h-[34px]" />}
            <span className="text-[10px] leading-none">{p.survivor?.name ?? '—'}</span>
            <span className={cn('text-[11px] font-bold num leading-none', p.points > 0 ? 'text-wrap-pop' : 'text-wrap-on/80')}>{p.points > 0 ? `+${p.points}` : '0'}</span>
          </div>
        ))}
      </div>
    </>)}
  </>) });

  // 12 — persona
  slides.push({ key: 'persona', bg: 'bg-wrap-5', body: (<>
    <Kicker>{Your} fantasy persona</Kicker>
    <div className="text-[96px] leading-none">{w.persona.emoji}</div>
    <Headline className="!text-[38px] !leading-[1.05] text-wrap-pop">{w.persona.name}</Headline>
    <Body className="!text-[17px]">{w.persona.line}</Body>
  </>) });

  // 13 — the finish
  slides.push({ key: 'finish', bg: 'bg-wrap-6', body: (<>
    <Kicker>{league.seasonName} · Final</Kicker>
    <Body>{w.finish.rank === 1 ? `${You} won the whole thing.` : `${You} finished`}</Body>
    <Big>{w.finish.rank === 1 ? '🏆' : w.finish.rank ? formatRank(w.finish.rank) : '—'}</Big>
    <Body><Pop>{fmtPts(w.finish.points)}</Pop> championship points{w.finish.rank && w.finish.rank > 1 ? <> out of {league.managers.length} managers</> : null}.</Body>
    <div className="grid grid-cols-3 gap-2">
      <Tile label="Fantasy"><span className="text-lg font-bold num">{fmtPts(w.finish.champFantasy)}</span><br /><span className="text-xs text-wrap-on/80">{w.finish.fantasyRank ? formatRank(w.finish.fantasyRank) : '—'}</span></Tile>
      <Tile label="Pool"><span className="text-lg font-bold num">{fmtPts(w.finish.champPool)}</span><br /><span className="text-xs text-wrap-on/80">{w.finish.poolRank ? formatRank(w.finish.poolRank) : '—'}</span></Tile>
      <Tile label="Quinfecta"><span className="text-lg font-bold num">{fmtPts(w.finish.champQuinfecta)}</span><br /><span className="text-xs text-wrap-on/80">{w.finish.quinfectaRank ? formatRank(w.finish.quinfectaRank) : '—'}</span></Tile>
    </div>
    <Tile label="In one line">{w.persona.emoji} {w.persona.name}{fav ? <> · rode with {fav.survivor.name}</> : null}{w.cards.best ? <> · peaked in Episode {w.cards.best.episode}</> : null} · {w.h2h.won}-{w.h2h.drawn}-{w.h2h.lost}</Tile>
    <Body className="!text-wrap-on/80">See you next season.</Body>
  </>) });

  return slides;
}

function buildLeagueSlides(data: WrappedLeague, meId?: string): Slide[] {
  const L = data.league;
  const slides: Slide[] = [];
  const you = (id: string, name: string) => (id === meId ? `${name} (you)` : name);
  const champion = L.table[0];
  const maxAvg = Math.max(1, ...L.byEpisode.map(e => e.average));
  const cardHolders = (c: NonNullable<typeof L.bestCard>) => c.holders.length === 1 ? `${c.holders[0].name}, Episode ${c.holders[0].episode}` : joinNames(c.holders.map(h => `${h.name} (E${h.episode})`));

  // 1 — cover
  slides.push({ key: 'l-cover', bg: 'bg-wrap-6', body: (<>
    <Kicker>{data.seasonName} · Fantasy</Kicker>
    <div className="text-6xl">🏝️</div>
    <Headline className="!text-[40px] !leading-[1.02]">The League&apos;s Season <span className="text-wrap-pop">Wrapped</span></Headline>
    <Body>{plural(L.managers, 'manager')}. {plural(L.weeks, 'week')}. {plural(L.picksMade, 'pick')}. One champion.</Body>
    <Body className="!text-wrap-on/80">Tap the right side to keep going →</Body>
  </>) });

  // 2 — the numbers
  slides.push({ key: 'l-points', bg: 'bg-wrap-1', body: (<>
    <Kicker>The scoreboard</Kicker>
    <Body>Together, the league put up</Body>
    <Big>{L.cardPoints.toLocaleString()}</Big>
    <Body>card points across {plural(L.weeks, 'week')} — an average card of <Pop>{L.averageCard}</Pop>.</Body>
    <div className="grid grid-cols-3 gap-2">
      <Tile label="Calls landed"><span className="text-xl font-bold num">{L.hits}</span><span className="text-xs text-wrap-on/80"> /{L.attempts}</span></Tile>
      <Tile label="Hit rate"><span className="text-xl font-bold num">{L.attempts ? Math.round((L.hits / L.attempts) * 100) : 0}%</span></Tile>
      <Tile label="Chips paid off"><span className="text-xl font-bold num">{L.chipsPaid}</span><span className="text-xs text-wrap-on/80"> /{L.chipsPlayed}</span></Tile>
    </div>
  </>) });

  // 3 — the weeks
  if (L.bestWeek) slides.push({ key: 'l-weeks', bg: 'bg-wrap-4', body: (<>
    <Kicker>The league&apos;s big night</Kicker>
    <Headline>Episode {L.bestWeek.episode} paid everybody</Headline>
    {L.bestWeek.title && <Body className="italic">&ldquo;{L.bestWeek.title}&rdquo;</Body>}
    <Body>The average card scored <Pop>{L.bestWeek.average}</Pop>{L.worstWeek ? <> — against {L.worstWeek.average} in Episode {L.worstWeek.episode}, the toughest week</> : null}.</Body>
    <div>
      <div className="flex items-end gap-1 h-14" aria-hidden>
        {L.byEpisode.map(e => (
          <div key={e.episode} className={cn('flex-1 rounded-t-[3px]', e.episode === L.bestWeek!.episode ? 'bg-wrap-pop' : e.episode === L.worstWeek?.episode ? 'bg-wrap-on/80' : 'bg-wrap-on/30')}
            style={{ height: `${Math.max(6, (Math.max(0, e.average) / maxAvg) * 100)}%` }} />
        ))}
      </div>
      <div className="flex gap-1 mt-1 text-[9px] text-wrap-on/80 num">{L.byEpisode.map(e => <span key={e.episode} className="flex-1 text-center">{e.episode}</span>)}</div>
    </div>
    {L.bestCard && <Tile label="Card of the season"><b>{L.bestCard.total}</b> points — {cardHolders(L.bestCard)}.</Tile>}
    {L.worstCard && <Tile label="The one to forget"><b>{L.worstCard.total}</b> points — {cardHolders(L.worstCard)}.</Tile>}
  </>) });

  // 4 — the league's castaway
  if (L.favourite) slides.push({ key: 'l-favourite', bg: 'bg-wrap-2', body: (<>
    <Kicker>The league&apos;s ride or die</Kicker>
    <Face s={L.favourite.survivor} size={104} />
    <Headline>The league backed {L.favourite.survivor.name} <span className="text-wrap-pop">{L.favourite.count}&nbsp;times</span></Headline>
    <Body>across Reward, Immunity and Most Other Points — for <Pop>{plural(L.favourite.points, 'point')}</Pop> in return.</Body>
    {L.mvp && (L.mvp.survivor.id === L.favourite.survivor.id
      ? <Tile label="Most valuable castaway">Also the top earner: nobody put more points on the league&apos;s cards.</Tile>
      : <Tile label="Most valuable castaway"><span className="flex items-center gap-2"><Face s={L.mvp.survivor} size={30} /><span><b>{L.mvp.survivor.name}</b> earned the league {plural(L.mvp.points, 'point')} from {plural(L.mvp.count, 'pick')}.</span></span></Tile>)}
  </>) });

  // 5 — going home
  if (L.mostWanted) slides.push({ key: 'l-boots', bg: 'bg-wrap-6', body: (<>
    <Kicker>The hit list</Kicker>
    <Face s={L.mostWanted.survivor} size={88} />
    <Headline>{L.mostWanted.survivor.name} was picked to go home <span className="text-wrap-pop">{plural(L.mostWanted.count, 'time')}</span></Headline>
    <Body>{L.mostWanted.hits > 0 ? <>The league&apos;s most wanted. {L.mostWanted.hits === 1 ? 'One of those picks' : `${L.mostWanted.hits} of those picks`} came the week it actually happened.</> : <>The league&apos;s most wanted, and it never once landed on cue.</>}</Body>
    {L.calledBoot && L.calledBoot.callers > 0 && <Tile label="Everybody saw it coming"><b>{L.calledBoot.survivor.name}</b>, Episode {L.calledBoot.episode} — called by {L.calledBoot.callers} of {plural(L.managers, 'manager')}.</Tile>}
    {L.blindside && L.blindside.survivor.id !== L.calledBoot?.survivor.id && <Tile label="The blindside"><b>{L.blindside.survivor.name}</b>, Episode {L.blindside.episode} — {L.blindside.callers === 0 ? 'nobody called it' : `only ${L.blindside.callers} called it`}{L.blindside.backers > 0 ? <>, while the league picked them {plural(L.blindside.backers, 'time')} to score that week</> : null}.</Tile>}
  </>) });

  // 6 — head to head
  slides.push({ key: 'l-h2h', bg: 'bg-wrap-4', body: (<>
    <Kicker>Head to head</Kicker>
    <Headline><span className="text-wrap-pop">{joinNames(L.h2h.leaders)}</span> topped the table</Headline>
    <Body>{plural(L.h2h.points, 'point')}{L.h2h.leaders.length === 1 && L.h2h.record ? <> from a {L.h2h.record} record</> : null}.</Body>
    <div className="space-y-2">
      {L.h2h.blowout && <Tile label="Biggest blowout"><b>{L.h2h.blowout.winner}</b> beat {L.h2h.blowout.loser} {scoreline(L.h2h.blowout.winnerCard, L.h2h.blowout.loserCard)} in Episode {L.h2h.blowout.episode}.</Tile>}
      {L.h2h.closest && <Tile label="Closest game">{L.h2h.closest.margin === 0
        ? <><b>{L.h2h.closest.winner}</b> and <b>{L.h2h.closest.loser}</b> drew {scoreline(L.h2h.closest.winnerCard, L.h2h.closest.loserCard)} in Episode {L.h2h.closest.episode}.</>
        : <><b>{L.h2h.closest.winner}</b> edged {L.h2h.closest.loser} {scoreline(L.h2h.closest.winnerCard, L.h2h.closest.loserCard)} in Episode {L.h2h.closest.episode}.</>}</Tile>}
      {L.h2h.lucky && <Tile label="Kindest schedule"><b>{L.h2h.lucky.name}</b> — {fmtSigned(L.h2h.lucky.luck)} wins more than the cards earned against everyone.</Tile>}
      {L.h2h.robbed && <Tile label="Cruellest schedule"><b>{L.h2h.robbed.name}</b> — {fmtSigned(L.h2h.robbed.luck)} wins versus what the cards earned.</Tile>}
    </div>
  </>) });

  // 7 — the crowd
  if (L.crowd.twins) slides.push({ key: 'l-crowd', bg: 'bg-wrap-1', body: (<>
    <Kicker>Great minds</Kicker>
    <Headline><span className="text-wrap-pop">{L.crowd.twins.a} &amp; {L.crowd.twins.b}</span> were the pick twins</Headline>
    <Body><Pop>{L.crowd.twins.same}</Pop> identical picks out of {L.crowd.twins.compared} — the closest pair in the league.</Body>
    <div className="space-y-2">
      {L.crowd.opposites && <Tile label="Polar opposites"><b>{L.crowd.opposites.a} &amp; {L.crowd.opposites.b}</b> — only {L.crowd.opposites.same} in common.</Tile>}
      {L.crowd.couple && <Tile label="Most in sync at home"><b>{L.crowd.couple.a} &amp; {L.crowd.couple.b}</b> agreed on {L.crowd.couple.same} picks.</Tile>}
      {L.crowd.maverick && L.crowd.maverick.solo > 0 && <Tile label="Went their own way"><b>{L.crowd.maverick.name}</b> made {plural(L.crowd.maverick.solo, 'pick')} nobody else did.</Tile>}
      {L.crowd.chalk && <Tile label="Stuck with the crowd"><b>{L.crowd.chalk.name}</b> — {Math.round(L.crowd.chalk.rate * 100)}% of picks were the week&apos;s favourite.</Tile>}
    </div>
  </>) });

  // 8 — pool + quinfecta
  slides.push({ key: 'l-side', bg: 'bg-wrap-3', body: (<>
    <Kicker>The side games</Kicker>
    <Headline>🌊 <span className="text-wrap-pop">{joinNames(L.pool.winners)}</span> outlasted the Pool</Headline>
    <Body>{plural(L.pool.weeks, 'week')} survived. {L.pool.afloat} of {L.managers} were still afloat at the finale.{L.pool.firstOut ? <> {joinNames(L.pool.firstOut.names)} went under first, in Episode {L.pool.firstOut.episode}.</> : null}{L.pool.cameBack.length > 0 ? <> {L.pool.cameBack.length === L.managers ? 'Everybody' : plural(L.pool.cameBack.length, 'manager')} came back through the Backdoor at least once.</> : null}</Body>
    {L.quinfecta && (<>
      <Headline className="!text-[22px]">🎯 Quinfecta: <span className="text-wrap-pop">{plural(L.quinfecta.score, 'point')}</span> was the top score</Headline>
      <Body>{joinNames(L.quinfecta.winners)}{L.quinfecta.winners.length > 1 ? ' shared it' : ' took it'}. {L.quinfecta.perfect > 0 ? `${plural(L.quinfecta.perfect, 'manager')} called all five.` : 'Nobody called all five.'}</Body>
      {L.quinfecta.winner && <Tile label="The winner"><span className="flex items-center gap-2"><Face s={L.quinfecta.winner} size={30} /><span><b>{L.quinfecta.calledWinner} of {L.quinfecta.entries}</b> had {L.quinfecta.winner.name} winning it all{L.quinfecta.favourite && L.quinfecta.favourite.survivor.id !== L.quinfecta.winner.id && L.quinfecta.favourite.count > L.quinfecta.calledWinner ? <>; the league&apos;s favourite was {L.quinfecta.favourite.survivor.name} ({L.quinfecta.favourite.count})</> : null}.</span></span></Tile>}
    </>)}
  </>) });

  // 9 — couples
  if (L.couples.length > 0) slides.push({ key: 'l-couples', bg: 'bg-wrap-2', body: (<>
    <Kicker>Couples</Kicker>
    <div className="text-5xl">💞</div>
    <Headline><span className="text-wrap-pop">{L.couples[0].label}</span> are the top couple</Headline>
    <Body><Pop>{fmtPts(Math.round(L.couples[0].points * 100) / 100)}</Pop> championship points between them.</Body>
    <div className="space-y-1.5">
      {L.couples.slice(1).map((c, i) => (
        <div key={c.label} className="flex items-baseline justify-between gap-3 rounded-xl bg-wrap-on/10 px-3 py-1.5 text-sm">
          <span><span className="text-wrap-on/80 text-xs num mr-2">{formatRank(i + 2)}</span>{c.label}</span>
          <span className="num font-semibold">{fmtPts(Math.round(c.points * 100) / 100)}</span>
        </div>
      ))}
    </div>
  </>) });

  // 10+ — an honour for everybody, four to a slide, in finishing order
  const HONOURS_PER_SLIDE = 4;
  const honourPages = Math.ceil(L.honours.length / HONOURS_PER_SLIDE);
  for (let p = 0; p < honourPages; p++) {
    slides.push({ key: `l-honours-${p}`, bg: p % 2 === 0 ? 'bg-wrap-5' : 'bg-wrap-1', body: (<>
      <Kicker>League honours · {p + 1} of {honourPages}</Kicker>
      {p === 0 && <Headline>One for <span className="text-wrap-pop">everybody</span></Headline>}
      <div className="space-y-2">
        {L.honours.slice(p * HONOURS_PER_SLIDE, (p + 1) * HONOURS_PER_SLIDE).map(h => (
          <div key={h.managerId} className="rounded-2xl bg-wrap-on/10 px-3.5 py-2.5 flex items-start gap-3">
            <span className="text-3xl leading-none mt-0.5" aria-hidden>{h.emoji}</span>
            <span className="min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-wrap-on/80">{h.title}</span>
              <span className="block text-base font-bold leading-tight text-wrap-pop">{you(h.managerId, h.name)}</span>
              <span className="block text-[13px] leading-snug text-wrap-on/85 mt-0.5">{h.line}</span>
            </span>
          </div>
        ))}
      </div>
    </>) });
  }

  // last — the final table
  if (champion) slides.push({ key: 'l-final', bg: 'bg-wrap-6', body: (<>
    <Kicker>{data.seasonName} · Final</Kicker>
    <div className="text-5xl">🏆</div>
    <Headline><span className="text-wrap-pop">{champion.name}</span> is the champion</Headline>
    <Body>{fmtPts(champion.points)} championship points{L.table[1] ? <> — {fmtPts(Math.round((champion.points - L.table[1].points) * 100) / 100)} clear of {L.table[1].name}</> : null}.</Body>
    <div className="grid grid-cols-2 gap-x-3 gap-y-1">
      {L.table.map(t => (
        <div key={t.managerId} className={cn('flex items-baseline gap-2 rounded-lg px-2 py-1 text-sm', t.managerId === meId ? 'bg-wrap-on/20' : 'bg-wrap-on/10')}>
          <span className="text-wrap-on/80 text-xs num w-7 shrink-0">{t.rank ? formatRank(t.rank) : '—'}</span>
          <span className="flex-1 truncate font-semibold">{t.name}</span>
          <span className="num text-wrap-on/85">{fmtPts(t.points)}</span>
        </div>
      ))}
    </div>
    <Body className="!text-wrap-on/80">See you next season.</Body>
  </>) });

  return slides;
}

function Story({ slides }: { slides: Slide[] }) {
  const [i, setI] = useState(0);
  const last = slides.length - 1;
  const go = useCallback((d: number) => setI(v => Math.min(last, Math.max(0, v + d))), [last]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'SELECT') return;
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  const slide = slides[i];
  return (
    <div className="mx-auto w-full max-w-[420px]">
      <div role="group" aria-roledescription="slide" aria-label={`Slide ${i + 1} of ${slides.length}`}
        onClick={e => { const box = e.currentTarget.getBoundingClientRect(); go(e.clientX - box.left < box.width / 3 ? -1 : 1); }}
        className={cn('relative rounded-[28px] overflow-hidden text-wrap-on select-none cursor-pointer shadow-pop transition-colors duration-500', slide.bg)}
        style={{ height: 'min(660px, calc(100dvh - 208px - var(--tabbar-h)))', minHeight: 540 }}>
        {/* progress */}
        <div className="absolute top-0 inset-x-0 z-10 flex gap-1 px-4 pt-3">
          {slides.map((s, n) => <span key={s.key} className={cn('h-1 flex-1 rounded-full', n <= i ? 'bg-wrap-on' : 'bg-wrap-on/30')} />)}
        </div>
        <div key={slide.key} className="wrap-slide h-full overflow-y-auto px-6 pt-[26px] pb-[10px] flex flex-col gap-3.5 before:content-[''] before:flex-1 after:content-[''] after:flex-1">
          {slide.body}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 mt-3">
        <Button variant="secondary" size="sm" onClick={() => go(-1)} disabled={i === 0}><IconChevronLeft size={16} />Back</Button>
        <span className="text-xs text-muted num">{i + 1} / {slides.length}</span>
        {i < last
          ? <Button size="sm" onClick={() => go(1)}>Next<IconChevronRight size={16} /></Button>
          : <Button variant="secondary" size="sm" onClick={() => setI(0)}>Replay ↺</Button>}
      </div>
    </div>
  );
}

function WrappedContent() {
  const { manager } = useAuth();
  const { seasonOver, season, loading: seasonLoading } = useSeasonContext();
  const router = useRouter();
  const params = useSearchParams();
  const [league, setLeague] = useState<WrappedLeague | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (seasonOver) loadWrapped().then(setLeague).catch(e => setError(e?.message || 'Could not load')); }, [seasonOver]);

  const who = params.get('m') || manager?.id || '';
  const showLeague = who === LEAGUE;
  const w = showLeague ? undefined : league?.byManager[who] ?? (manager ? league?.byManager[manager.id] : undefined);
  const isMe = !!w && w.managerId === manager?.id;
  const slides = useMemo(() => !league ? null : showLeague ? buildLeagueSlides(league, manager?.id) : w ? buildSlides(w, isMe, league) : null, [league, showLeague, w, isMe, manager?.id]);

  return (
    <Page width="md">
      <div className="flex items-end justify-between gap-3 flex-wrap mb-4 mx-auto max-w-[420px]">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Season Wrapped</h1>
          <p className="text-sm text-muted mt-0.5">{season?.name ?? ''}{showLeague ? ' · the league' : w ? ` · ${isMe ? 'yours' : `${w.name}'s`}` : ''}</p>
        </div>
        {league && (
          <label className="text-xs text-muted flex items-center gap-2">
            <span className="sr-only sm:not-sr-only">Whose</span>
            <select value={showLeague ? LEAGUE : w?.managerId ?? ''} onChange={e => router.replace(e.target.value === manager?.id ? '/wrapped' : `/wrapped?m=${e.target.value}`)}
              className="h-9 rounded-lg bg-raised border border-line px-2 text-sm font-semibold text-ink" aria-label="Whose Wrapped to show">
              <option value={LEAGUE}>🏝️ The League</option>
              {league.managers.map(m => <option key={m.id} value={m.id}>{m.id === manager?.id ? `${m.name} (you)` : m.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {seasonLoading ? <Skeleton className="h-[520px] w-full max-w-[420px] mx-auto rounded-[28px]" />
        : !seasonOver ? <EmptyState icon="🎁" title="Still wrapping…">Your Season Wrapped unwraps as soon as the finale is scored.</EmptyState>
        : error ? <EmptyState icon="⚠️" title="Couldn't load your Wrapped">{error}</EmptyState>
        : !slides ? <Skeleton className="h-[520px] w-full max-w-[420px] mx-auto rounded-[28px]" />
        : (<>
          <Story key={showLeague ? LEAGUE : w!.managerId} slides={slides} />
          <div className="mx-auto max-w-[420px] mt-5 flex items-center justify-center gap-2 flex-wrap">
            <Button href="/survey" variant="secondary" size="sm">📝 Exit survey</Button>
            <Button href="/leaderboard" variant="ghost" size="sm">Final standings</Button>
            {showLeague
              ? <Button href="/wrapped" variant="ghost" size="sm">Your Wrapped</Button>
              : <><Button href={`/wrapped?m=${LEAGUE}`} variant="ghost" size="sm">League Wrapped</Button><Button href={`/managers/${w!.managerId}`} variant="ghost" size="sm">{isMe ? 'My season in detail' : `${w!.name}'s season`}</Button></>}
          </div>
        </>)}
    </Page>
  );
}

export default function WrappedPage() {
  return <AuthGuard><Suspense fallback={null}><WrappedContent /></Suspense></AuthGuard>;
}
