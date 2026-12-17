import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { cleanSurveyAnswers } from '@/lib/survey';

// Exit survey storage. The table (exit_survey_responses, migration 011) has row
// level security on and no policies, so the browser's anon key can't read it —
// answers only travel through these routes:
//   GET  /api/survey           → who has submitted (ids + time). Never the answers.
//   POST /api/survey           → save one manager's answers (replaces their last).
//   POST /api/survey/results   → every answer, commissioner PIN required.
export const dynamic = 'force-dynamic';

const SEASON_ID = process.env.NEXT_PUBLIC_SEASON_ID!;
const TABLE = 'exit_survey_responses';
const missingTable = (message: string | undefined) => !!message && /exit_survey_responses|schema cache|does not exist/i.test(message);

export async function GET() {
  const supabase = createServiceClient();
  const { data, error } = await supabase.from(TABLE).select('manager_id, updated_at').eq('season_id', SEASON_ID);
  if (error) {
    // Before the migration is run the table doesn't exist: report "nobody yet" rather than a 500.
    if (missingTable(error.message)) return NextResponse.json({ submitted: [], submittedAt: {}, unavailable: true });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({
    submitted: (data || []).map(r => r.manager_id),
    submittedAt: Object.fromEntries((data || []).map(r => [r.manager_id, r.updated_at])),
  });
}

export async function POST(request: Request) {
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }
  const managerId = typeof body?.managerId === 'string' ? body.managerId : '';
  if (!managerId) return NextResponse.json({ error: 'managerId is required' }, { status: 400 });

  const supabase = createServiceClient();
  const { data: managers, error: mErr } = await supabase.from('managers').select('id, name').eq('season_id', SEASON_ID);
  if (mErr) return NextResponse.json({ error: mErr.message }, { status: 500 });
  const me = (managers || []).find(m => m.id === managerId);
  if (!me) return NextResponse.json({ error: 'Unknown manager for this season' }, { status: 400 });

  const answers = cleanSurveyAnswers(body.answers, (managers || []).filter(m => m.id !== managerId).map(m => m.name));
  if (Object.keys(answers).length === 0) return NextResponse.json({ error: 'Answer at least one question before submitting.' }, { status: 400 });

  const now = new Date().toISOString();
  const { data: existing } = await supabase.from(TABLE).select('submitted_at').eq('season_id', SEASON_ID).eq('manager_id', managerId).maybeSingle();
  const { error } = await supabase.from(TABLE).upsert(
    { season_id: SEASON_ID, manager_id: managerId, answers, submitted_at: existing?.submitted_at ?? now, updated_at: now },
    { onConflict: 'season_id,manager_id' },
  );
  if (error) {
    if (missingTable(error.message)) return NextResponse.json({ error: 'The survey isn’t open yet — the commissioner needs to run the survey migration.' }, { status: 503 });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, updatedAt: now, answered: Object.keys(answers).length });
}
