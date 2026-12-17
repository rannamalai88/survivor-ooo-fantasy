'use client';

// ============================================================
// Admin → Survey: the exit-survey answers, for the commissioner.
// Asks for the commissioner PIN (the answers are only served by
// /api/survey/results, which checks it), then shows who has answered,
// a per-question summary, each person's full response, and a CSV download.
// ============================================================

import { useMemo, useState } from 'react';
import { SURVEY_SECTIONS, SURVEY_QUESTIONS, type SurveyQuestion } from '@/lib/survey';
import { Card, Button, Badge, Segmented, cn } from '@/components/ui';

interface Response { managerId: string; name: string; answers: Record<string, string | number>; submittedAt: string; updatedAt: string }
interface Results { managers: string[]; responses: Response[] }

const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fmtWhen = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function QuestionSummary({ q, responses }: { q: SurveyQuestion; responses: Response[] }) {
  const given = responses.filter(r => r.answers[q.id] !== undefined && r.answers[q.id] !== '');
  return (
    <div className="py-3 border-t border-line first:border-t-0 first:pt-0">
      <div className="flex items-start justify-between gap-3 mb-1.5">
        <div className="text-sm font-semibold text-ink">{q.label}</div>
        <span className="text-[11px] text-faint whitespace-nowrap num">{given.length} answer{given.length === 1 ? '' : 's'}</span>
      </div>
      {given.length === 0 ? <div className="text-xs text-faint">No answers yet.</div> : q.type === 'scale' ? (() => {
        const vals = given.map(r => Number(r.answers[q.id]));
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        return (
          <div>
            <div className="text-sm text-ink mb-1.5"><b className="text-xl num">{avg.toFixed(1)}</b> <span className="text-muted">average out of {q.max}</span></div>
            <div className="flex flex-wrap gap-1.5">
              {[...given].sort((a, b) => Number(b.answers[q.id]) - Number(a.answers[q.id])).map(r => <Badge key={r.managerId}>{r.name} · <span className="text-ink num">{r.answers[q.id]}</span></Badge>)}
            </div>
          </div>
        );
      })() : q.type === 'choice' || q.type === 'manager' ? (() => {
        const tally = new Map<string, string[]>();
        given.forEach(r => { const k = String(r.answers[q.id]); tally.set(k, [...(tally.get(k) || []), r.name]); });
        return (
          <ul className="space-y-1">
            {[...tally.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([k, who]) => (
              <li key={k} className="text-sm flex gap-2"><span className="num font-bold text-ink w-5 text-right shrink-0">{who.length}</span><span className="text-ink font-medium">{k}</span><span className="text-muted">— {who.join(', ')}</span></li>
            ))}
          </ul>
        );
      })() : (
        <ul className="space-y-1.5">
          {given.map(r => <li key={r.managerId} className="text-sm"><span className="font-semibold text-ink">{r.name}:</span> <span className="text-muted whitespace-pre-wrap">{String(r.answers[q.id])}</span></li>)}
        </ul>
      )}
    </div>
  );
}

export default function SurveyResults() {
  const [pin, setPin] = useState('');
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'question' | 'person'>('question');

  const load = async () => {
    if (!pin || busy) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch('/api/survey/results', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(res.status === 401 ? 'Incorrect PIN.' : data.error || 'Could not load the answers.'); return; }
      setResults(data as Results);
    } catch { setError('Could not reach the server.'); }
    finally { setBusy(false); }
  };

  const missing = useMemo(() => results ? results.managers.filter(n => !results.responses.some(r => r.name === n)) : [], [results]);

  const downloadCsv = () => {
    if (!results) return;
    const header = ['Name', 'Submitted', ...SURVEY_QUESTIONS.map(q => q.label)];
    const lines = [header, ...results.responses.map(r => [r.name, r.updatedAt, ...SURVEY_QUESTIONS.map(q => r.answers[q.id] ?? '')])];
    // BOM so Excel opens it as UTF-8
    const blob = new Blob(['﻿' + lines.map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'exit-survey-responses.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  if (!results) {
    return (
      <Card className="mb-4">
        <h2 className="text-[15px] font-semibold text-ink mb-1">📝 Exit survey answers</h2>
        <p className="text-xs text-muted mb-4">Managers fill it in at <b className="text-ink">/survey</b>. Their answers are private to you, so enter your commissioner PIN to read them.</p>
        <form onSubmit={e => { e.preventDefault(); load(); }} className="flex gap-2 max-w-xs">
          <input type="password" inputMode="numeric" autoComplete="current-password" aria-label="Commissioner PIN" placeholder="PIN" value={pin} onChange={e => { setPin(e.target.value); setError(null); }}
            className="flex-1 min-w-0 rounded-xl bg-canvas border border-line px-3 h-10 text-sm text-ink focus:outline-none focus:border-accent" />
          <Button type="submit" disabled={!pin || busy}>{busy ? 'Checking…' : 'Show answers'}</Button>
        </form>
        {error && <div className="text-xs text-negative mt-2">{error}</div>}
      </Card>
    );
  }

  return (
    <>
      <Card className="mb-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-[15px] font-semibold text-ink">📝 Exit survey — {results.responses.length} of {results.managers.length} in</h2>
            <p className="text-xs text-muted mt-1">{missing.length === 0 ? 'Everyone has answered.' : <>Still waiting on: <b className="text-ink">{missing.join(', ')}</b></>}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={load} disabled={busy}>{busy ? 'Refreshing…' : 'Refresh'}</Button>
            <Button size="sm" onClick={downloadCsv} disabled={results.responses.length === 0}>Download CSV</Button>
          </div>
        </div>
      </Card>

      {results.responses.length > 0 && (<>
        <Segmented className="mb-4" value={view} onChange={setView} options={[{ value: 'question', label: 'By question' }, { value: 'person', label: 'By person' }]} />
        {view === 'question' ? SURVEY_SECTIONS.map(s => (
          <Card key={s.id} className="mb-4">
            <h3 className="text-[13px] font-bold uppercase tracking-wide text-faint mb-3">{s.title}</h3>
            {s.questions.map(q => <QuestionSummary key={q.id} q={q} responses={results.responses} />)}
          </Card>
        )) : results.responses.map(r => (
          <Card key={r.managerId} className="mb-4">
            <div className="flex items-baseline justify-between gap-3 mb-3"><h3 className="text-[15px] font-semibold text-ink">{r.name}</h3><span className="text-[11px] text-faint">{fmtWhen(r.updatedAt)}</span></div>
            <dl className="space-y-2.5">
              {SURVEY_QUESTIONS.map(q => (
                <div key={q.id}>
                  <dt className="text-xs text-muted">{q.label}</dt>
                  <dd className={cn('text-sm whitespace-pre-wrap', r.answers[q.id] === undefined ? 'text-faint' : 'text-ink')}>{r.answers[q.id] === undefined ? '—' : `${r.answers[q.id]}${q.type === 'scale' ? ` / ${q.max}` : ''}`}</dd>
                </div>
              ))}
            </dl>
          </Card>
        ))}
      </>)}
    </>
  );
}
