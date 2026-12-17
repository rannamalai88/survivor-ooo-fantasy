'use client';

// ============================================================
// Exit survey — /survey
// The end-of-season feedback form (questions in lib/survey.ts).
// Answers are saved through /api/survey and are never readable from the
// browser afterwards — only the commissioner sees them (Admin → Survey).
// A copy stays on this device so the manager can come back and edit.
// ============================================================

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import AuthGuard from '@/components/auth/AuthGuard';
import { useAuth } from '@/context/AuthContext';
import { useSeasonContext } from '@/lib/season-context';
import { SEASON_ID } from '@/lib/constants';
import { SURVEY_SECTIONS, SURVEY_QUESTIONS, SURVEY_INTRO, SURVEY_TEXT_LIMIT, type SurveyAnswers, type SurveyQuestion } from '@/lib/survey';
import { Page, PageHeader, Card, CardHeader, Badge, Button, Callout, cn } from '@/components/ui';
import { IconCheck } from '@/components/ui/icons';

const draftKey = (managerId: string) => `survivor-ooo-exit-survey:${SEASON_ID}:${managerId}`;
// What this device last sent, so we can tell a finished survey from one with edits still to send.
const sentKey = (managerId: string) => `${draftKey(managerId)}:sent`;
const INPUT = 'w-full rounded-xl bg-canvas border border-line px-3 py-2.5 text-[15px] text-ink placeholder:text-faint focus:outline-none focus:border-accent';

function Question({ q, value, onChange, others, n }: { q: SurveyQuestion; value: string | number | undefined; onChange: (v: string | number | undefined) => void; others: string[]; n: number }) {
  const id = `q-${q.id}`;
  return (
    <div className="py-4 border-t border-line first:border-t-0 first:pt-0 last:pb-0">
      <label htmlFor={id} className="block text-sm font-semibold text-ink mb-2"><span className="text-faint num mr-1.5">{n}.</span>{q.label}</label>
      {q.type === 'short' && <input id={id} type="text" value={(value as string) ?? ''} maxLength={SURVEY_TEXT_LIMIT} onChange={e => onChange(e.target.value)} className={INPUT} placeholder="Your answer" />}
      {q.type === 'long' && <textarea id={id} rows={3} value={(value as string) ?? ''} maxLength={SURVEY_TEXT_LIMIT} onChange={e => onChange(e.target.value)} className={cn(INPUT, 'resize-y min-h-[84px]')} placeholder="Your answer" />}
      {q.type === 'manager' && (
        <select id={id} value={(value as string) ?? ''} onChange={e => onChange(e.target.value || undefined)} className={cn(INPUT, 'appearance-auto')}>
          <option value="">— No answer —</option>
          {others.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      )}
      {q.type === 'choice' && (
        <div id={id} role="radiogroup" aria-label={q.label} className="grid grid-cols-2 gap-2">
          {q.options.map(o => (
            <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(value === o ? undefined : o)}
              className={cn('rounded-xl border px-3 py-2.5 text-sm font-semibold text-left transition-colors', value === o ? 'border-accent bg-accent/10 text-ink' : 'border-line bg-canvas text-muted hover:text-ink')}>
              {o}
            </button>
          ))}
        </div>
      )}
      {q.type === 'scale' && (
        <div>
          <div id={id} role="radiogroup" aria-label={q.label} className="flex gap-1">
            {Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i).map(v => (
              <button key={v} type="button" role="radio" aria-checked={value === v} aria-label={`${v} out of ${q.max}`} onClick={() => onChange(value === v ? undefined : v)}
                className={cn('flex-1 min-w-0 h-11 rounded-lg border text-sm font-bold num transition-colors', value === v ? 'border-accent bg-accent text-on-accent' : 'border-line bg-canvas text-muted hover:text-ink')}>
                {v}
              </button>
            ))}
          </div>
          <div className="flex justify-between text-[11px] text-faint mt-1"><span>{q.low}</span><span>{q.high}</span></div>
        </div>
      )}
    </div>
  );
}

function SurveyContent() {
  const { manager, managers } = useAuth();
  const { season } = useSeasonContext();
  const [answers, setAnswers] = useState<SurveyAnswers>({});
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<{ submittedAt: string | null; unavailable: boolean } | null>(null);
  const [mode, setMode] = useState<'form' | 'done'>('form');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hadDraft, setHadDraft] = useState(false);

  // Restore this device's copy, then ask the server whether a response is on file.
  // Keyed on the manager's id (not the object) so a re-render never re-runs it mid-edit.
  const managerId = manager?.id;
  useEffect(() => {
    if (!managerId) return;
    let local: SurveyAnswers = {};
    let sent: string | null = null;
    try { local = JSON.parse(localStorage.getItem(draftKey(managerId)) || '{}') || {}; sent = localStorage.getItem(sentKey(managerId)); } catch { /* ignore a corrupt draft */ }
    // Answers typed here that haven't been sent yet: keep the form open, whatever the server says.
    const unsent = Object.keys(local).length > 0 && JSON.stringify(local) !== sent;
    setAnswers(local);
    setHadDraft(Object.keys(local).length > 0);
    setLoaded(true);
    fetch('/api/survey').then(r => r.json()).then(d => {
      const at = d?.submittedAt?.[managerId] ?? null;
      setStatus({ submittedAt: at, unavailable: !!d?.unavailable });
      if (at && !unsent) setMode('done');
    }).catch(() => setStatus({ submittedAt: null, unavailable: false }));
  }, [managerId]);

  // Autosave the draft on this device
  useEffect(() => {
    if (!manager || !loaded) return;
    try { localStorage.setItem(draftKey(manager.id), JSON.stringify(answers)); } catch { /* storage full or blocked */ }
  }, [answers, manager, loaded]);

  const others = useMemo(() => managers.filter(m => m.id !== manager?.id).map(m => m.name).sort(), [managers, manager]);
  const answered = SURVEY_QUESTIONS.filter(q => { const v = answers[q.id]; return typeof v === 'number' || (typeof v === 'string' && v.trim() !== ''); }).length;
  const set = (id: string, v: string | number | undefined) => { setError(null); setAnswers(prev => { const next = { ...prev }; if (v === undefined || v === '') delete next[id]; else next[id] = v; return next; }); };

  const submit = async () => {
    if (!manager || saving) return;
    setSaving(true); setError(null);
    try {
      const res = await fetch('/api/survey', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ managerId: manager.id, answers }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) { setError(data.error || 'Could not save your answers. Try again.'); return; }
      setStatus({ submittedAt: data.updatedAt, unavailable: false });
      try { localStorage.setItem(sentKey(manager.id), JSON.stringify(answers)); } catch { /* storage full or blocked */ }
      setMode('done');
      window.scrollTo({ top: 0 });
    } catch { setError('Could not reach the server. Your answers are still saved on this device — try again.'); }
    finally { setSaving(false); }
  };

  const when = status?.submittedAt ? new Date(status.submittedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;
  let n = 0;

  return (
    <Page width="md" className="pb-28">
      <PageHeader eyebrow={season?.name} title="Exit survey" subtitle={SURVEY_INTRO} />

      {mode === 'done' ? (
        <Card className="text-center py-10">
          <div className="text-4xl mb-2">🙏</div>
          <h2 className="text-lg font-bold text-ink">Thanks, {manager?.name} — your answers are in.</h2>
          <p className="text-sm text-muted mt-1 max-w-sm mx-auto">Submitted {when}. Only the commissioner can read them.</p>
          <div className="flex items-center justify-center gap-2 flex-wrap mt-5">
            <Button variant="secondary" onClick={() => setMode('form')}>{hadDraft || answered > 0 ? 'Edit my answers' : 'Answer again'}</Button>
            <Button href="/wrapped">🎁 Your Season Wrapped</Button>
          </div>
        </Card>
      ) : (
        <>
          {status?.unavailable && <Callout tone="warn" className="mb-4">The survey isn&apos;t open for answers yet. You can fill it in — it saves on this device — and submit once it opens.</Callout>}
          {status?.submittedAt && (
            <Callout tone="accent" className="mb-4">
              You submitted on {when}. {answered === 0
                ? 'Your answers aren’t stored on this device, so the form is blank — submitting again from here replaces what you sent.'
                : 'You have changes here that haven’t been sent — press Resubmit to replace your earlier answers.'}
            </Callout>
          )}
          <div className="space-y-4">
            {SURVEY_SECTIONS.map(section => (
              <Card key={section.id}>
                <CardHeader title={section.title} subtitle={section.intro} />
                <div>{section.questions.map(q => <Question key={q.id} q={q} n={++n} value={answers[q.id]} onChange={v => set(q.id, v)} others={others} />)}</div>
              </Card>
            ))}
          </div>

          {/* Sticky submit bar — sits above the phone tab bar */}
          <div className="fixed inset-x-0 z-30 border-t border-line bg-canvas/95 backdrop-blur-md" style={{ bottom: 'var(--tabbar-h)' }}>
            <div className="mx-auto max-w-3xl px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0 text-sm">
                {error ? <span className="text-negative">{error}</span> : (
                  <span className="text-muted flex items-center gap-2 flex-wrap">
                    <Badge tone={answered > 0 ? 'positive' : 'neutral'}>{answered > 0 && <IconCheck size={12} />}{answered} of {SURVEY_QUESTIONS.length} answered</Badge>
                    <span className="hidden sm:inline">Nothing is required. Saved on this device as you type.</span>
                  </span>
                )}
              </div>
              <Button onClick={submit} disabled={saving || answered === 0} size="md" className="shrink-0">{saving ? 'Sending…' : status?.submittedAt ? 'Resubmit' : 'Submit'}</Button>
            </div>
          </div>
          <p className="text-xs text-faint mt-4 text-center">Only the commissioner sees your answers. <Link href="/" className="text-accent font-semibold">Back to Home</Link></p>
        </>
      )}
    </Page>
  );
}

export default function SurveyPage() {
  return <AuthGuard><SurveyContent /></AuthGuard>;
}
