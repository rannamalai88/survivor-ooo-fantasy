import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'crypto';
import { createServiceClient } from '@/lib/supabase/server';

// Every exit-survey answer, for the commissioner only. Unlike the scoring
// routes this one checks COMMISSIONER_PIN on each call: the answers are
// candid feedback about other managers and shouldn't be one URL away.
export const dynamic = 'force-dynamic';

const SEASON_ID = process.env.NEXT_PUBLIC_SEASON_ID!;

export async function POST(request: Request) {
  const expected = process.env.COMMISSIONER_PIN;
  if (!expected) return NextResponse.json({ error: 'COMMISSIONER_PIN is not configured' }, { status: 500 });

  let pin = '';
  try { const body = await request.json(); pin = typeof body?.pin === 'string' ? body.pin : ''; }
  catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }
  const digest = (s: string) => createHash('sha256').update(s).digest();
  if (!timingSafeEqual(digest(pin), digest(expected))) return NextResponse.json({ error: 'Incorrect PIN' }, { status: 401 });

  const supabase = createServiceClient();
  const [{ data: managers, error: mErr }, { data: rows, error }] = await Promise.all([
    supabase.from('managers').select('id, name').eq('season_id', SEASON_ID).order('name'),
    supabase.from('exit_survey_responses').select('manager_id, answers, submitted_at, updated_at').eq('season_id', SEASON_ID),
  ]);
  if (mErr || error) return NextResponse.json({ error: (mErr || error)!.message }, { status: 500 });

  const nameOf = new Map((managers || []).map(m => [m.id, m.name]));
  return NextResponse.json({
    managers: (managers || []).map(m => m.name),
    responses: (rows || [])
      .map(r => ({ managerId: r.manager_id, name: nameOf.get(r.manager_id) ?? '?', answers: r.answers ?? {}, submittedAt: r.submitted_at, updatedAt: r.updated_at }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  });
}
