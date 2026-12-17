'use client';

// ============================================================
// Season Wrapped — /wrapped  (?m=<managerId> to see someone else's)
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
      {w.h2h.biggestWin && <Tile label="Biggest win">Beat <b>{w.h2h.biggestWin.opponentName}</b> {w.h2h.biggestWin.myCard}–{w.h2h.biggestWin.theirCard} in Episode {w.h2h.biggestWin.episode}.</Tile>}
      {w.h2h.worstLoss && <Tile label="Roughest night">Lost to <b>{w.h2h.worstLoss.opponentName}</b> {w.h2h.worstLoss.myCard}–{w.h2h.worstLoss.theirCard} in Episode {w.h2h.worstLoss.episode}.</Tile>}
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

function Story({ w, isMe, league }: { w: Wrapped; isMe: boolean; league: WrappedLeague }) {
  const slides = useMemo(() => buildSlides(w, isMe, league), [w, isMe, league]);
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
        style={{ height: 'min(660px, calc(100dvh - 208px - var(--tabbar-h)))', minHeight: 440 }}>
        {/* progress */}
        <div className="absolute top-0 inset-x-0 z-10 flex gap-1 px-4 pt-3">
          {slides.map((s, n) => <span key={s.key} className={cn('h-1 flex-1 rounded-full', n <= i ? 'bg-wrap-on' : 'bg-wrap-on/30')} />)}
        </div>
        <div key={slide.key} className="wrap-slide h-full overflow-y-auto px-6 pt-10 pb-6 flex flex-col justify-center gap-3.5">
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
  const w = league?.byManager[who] ?? (manager ? league?.byManager[manager.id] : undefined);
  const isMe = !!w && w.managerId === manager?.id;

  return (
    <Page width="md">
      <div className="flex items-end justify-between gap-3 flex-wrap mb-4 mx-auto max-w-[420px]">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Season Wrapped</h1>
          <p className="text-sm text-muted mt-0.5">{season?.name ?? ''}{w ? ` · ${isMe ? 'yours' : `${w.name}'s`}` : ''}</p>
        </div>
        {league && (
          <label className="text-xs text-muted flex items-center gap-2">
            <span className="sr-only sm:not-sr-only">Whose</span>
            <select value={w?.managerId ?? ''} onChange={e => router.replace(e.target.value === manager?.id ? '/wrapped' : `/wrapped?m=${e.target.value}`)}
              className="h-9 rounded-lg bg-raised border border-line px-2 text-sm font-semibold text-ink" aria-label="Whose Wrapped to show">
              {league.managers.map(m => <option key={m.id} value={m.id}>{m.id === manager?.id ? `${m.name} (you)` : m.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {seasonLoading ? <Skeleton className="h-[520px] w-full max-w-[420px] mx-auto rounded-[28px]" />
        : !seasonOver ? <EmptyState icon="🎁" title="Still wrapping…">Your Season Wrapped unwraps as soon as the finale is scored.</EmptyState>
        : error ? <EmptyState icon="⚠️" title="Couldn't load your Wrapped">{error}</EmptyState>
        : !w ? <Skeleton className="h-[520px] w-full max-w-[420px] mx-auto rounded-[28px]" />
        : (<>
          <Story key={w.managerId} w={w} isMe={isMe} league={league!} />
          <div className="mx-auto max-w-[420px] mt-5 flex items-center justify-center gap-2 flex-wrap">
            <Button href="/survey" variant="secondary" size="sm">📝 Exit survey</Button>
            <Button href="/leaderboard" variant="ghost" size="sm">Final standings</Button>
            <Button href={`/managers/${w.managerId}`} variant="ghost" size="sm">{isMe ? 'My season in detail' : `${w.name}'s season`}</Button>
          </div>
        </>)}
    </Page>
  );
}

export default function WrappedPage() {
  return <AuthGuard><Suspense fallback={null}><WrappedContent /></Suspense></AuthGuard>;
}
