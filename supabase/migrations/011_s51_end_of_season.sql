-- S51 STEP 11 — END OF SEASON
--
-- Three things, each with a look-before and a check-after:
--   A. exit_survey_responses — where the in-site exit survey (/survey) is stored
--   B. dynasty — add the S51 final ranks so the Dynasty page shows the new season
--   C. seasons — mark S51 completed (S50 already is)
--
-- Run in the Supabase SQL editor, ONE STATEMENT AT A TIME, and read the output
-- between each. Run A before deploying the code that uses it.


-- ── A. EXIT SURVEY TABLE ─────────────────────────────────────────────────────

-- A1. VERIFY BEFORE: expect 0 rows (the table doesn't exist yet)
select table_name from information_schema.tables
where table_schema = 'public' and table_name = 'exit_survey_responses';

-- A2. Create it. One row per manager per season; answers keyed by question id
--     (see src/lib/survey.ts).
create table if not exists exit_survey_responses (
  season_id    uuid        not null references seasons(id),
  manager_id   uuid        not null references managers(id),
  answers      jsonb       not null default '{}'::jsonb,
  submitted_at timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (season_id, manager_id)
);

-- A3. Row level security ON with no policies: the browser (anon key) cannot
--     read or write this table at all. Only the API routes (service role) can,
--     and reading everyone's answers also needs the commissioner PIN.
alter table exit_survey_responses enable row level security;

-- A4. VERIFY AFTER: expect one row, rls_enabled = true, policies = 0
select c.relname as table_name, c.relrowsecurity as rls_enabled,
       (select count(*) from pg_policies p where p.tablename = c.relname) as policies
from pg_class c where c.relname = 'exit_survey_responses';


-- ── B. DYNASTY: S51 FINAL RANKS ──────────────────────────────────────────────

-- B1. VERIFY BEFORE: expect seasons 44–50 with 12 rows each (40 total rows if
--     early seasons had fewer managers) and NO row for 51
select season_number, count(*) as managers from dynasty group by season_number order by season_number;

-- B2. Insert the 12 final ranks (manager_totals.rank after the finale was
--     calculated; Alli is ahead of Cassie on the card-points tiebreak).
--     The NOT EXISTS guard makes a second run insert nothing.
insert into dynasty (id, manager_name, season_number, final_rank)
select gen_random_uuid(), v.manager_name, 51, v.final_rank
from (values
  ('Alan', 1), ('Stephanie', 2), ('Veena', 3), ('Michael', 4), ('Gisele', 5), ('Ramu', 6),
  ('Samin', 7), ('Alli', 8), ('Cassie', 9), ('Hari', 10), ('Alec', 11), ('Amy', 12)
) as v(manager_name, final_rank)
where not exists (select 1 from dynasty where season_number = 51);

-- B3. VERIFY AFTER: expect 12 rows, Alan 1 … Amy 12
select manager_name, final_rank from dynasty where season_number = 51 order by final_rank;

-- B4. And they match the live standings: expect 0 rows (no mismatches)
select m.name, t.rank as standings_rank, d.final_rank as dynasty_rank
from manager_totals t
join managers m on m.id = t.manager_id
left join dynasty d on d.manager_name = m.name and d.season_number = 51
where t.season_id = '550e8400-e29b-41d4-a716-446655440051'
  and d.final_rank is distinct from t.rank;


-- ── C. MARK THE SEASON COMPLETED ─────────────────────────────────────────────

-- C1. VERIFY BEFORE: expect S50 = completed, S51 = active
select number, name, status from seasons order by number;

-- C2. Only touches S51, and only if it is still active
update seasons set status = 'completed'
where id = '550e8400-e29b-41d4-a716-446655440051' and status = 'active';

-- C3. VERIFY AFTER: expect both completed
select number, name, status from seasons order by number;
