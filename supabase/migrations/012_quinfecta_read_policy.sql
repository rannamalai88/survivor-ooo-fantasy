-- S51 STEP 12 — LET THE SITE READ QUINFECTA PREDICTIONS AGAIN
--
-- After migration 011 the /quinfecta page showed "Nobody submitted a Quinfecta".
-- The 23 rows are all still there (12 for S51, 11 for S50) — the browser (anon
-- key) just can't see them: row level security on quinfecta_predictions is
-- filtering every row out. Every other table has an "allow public read" rule;
-- this adds the same one here. Scoring is unaffected (it uses the service role).
--
-- Also removes the one test survey response left by the pre-launch check.
--
-- Run in the Supabase SQL editor, ONE STATEMENT AT A TIME.


-- ── A. QUINFECTA READ RULE ───────────────────────────────────────────────────

-- A1. VERIFY BEFORE: shows whether RLS is on, and the rules that exist today.
--     (Please paste this output back — it tells us what hid the rows.)
select c.relrowsecurity as rls_enabled, p.policyname, p.cmd, p.qual, p.with_check
from pg_class c left join pg_policies p on p.tablename = c.relname
where c.relname = 'quinfecta_predictions';

-- A2. Add the read rule. Permissive rules are OR'd, so this cannot hide anything.
create policy "Allow public read (012)" on quinfecta_predictions for select using (true);

-- A3. VERIFY AFTER: the new rule is listed, cmd = SELECT, qual = true
select policyname, cmd, qual from pg_policies where tablename = 'quinfecta_predictions';


-- ── B. REMOVE THE TEST SURVEY RESPONSE ───────────────────────────────────────

-- B1. VERIFY BEFORE: expect exactly 1 row, Ramu, answers starting "TEST ROW"
select m.name, r.submitted_at, r.answers
from exit_survey_responses r join managers m on m.id = r.manager_id
where r.answers->>'fb_other' like 'TEST ROW%';

-- B2. Delete only that row (a real response can never match this text)
delete from exit_survey_responses where answers->>'fb_other' like 'TEST ROW%';

-- B3. VERIFY AFTER: expect 0 rows
select count(*) as test_rows_left from exit_survey_responses where answers->>'fb_other' like 'TEST ROW%';
