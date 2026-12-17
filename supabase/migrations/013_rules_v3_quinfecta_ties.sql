-- S51 STEP 13 — RULES v3: TIED FINISHERS SHARE THEIR PLACES (QUINFECTA)
--
-- Commissioner ruling, 2026-12-17. FSG lists Eric and Devin BOTH at 2nd place
-- (nobody 3rd). Under rules v2 a 3rd-place pick of either scored as one place
-- off (+2). Under rules v3 finishers listed at the same place share that place
-- and the empty one(s) after it, so either counts as exact (+5) at 2nd or 3rd.
-- Cards are scored exactly as under v2; only the Quinfecta tie handling differs.
--
-- The Quinfecta is always scored under the FINALE episode's rules_version, so
-- this only has to change on Episode 13. E1–E12 keep their versions.
--
-- ORDER: deploy the code that knows v3 first (calculate refuses an unknown
-- version and writes nothing), then run this, then re-run Calculate for
-- Episode 13 in Admin.
--
-- Run in the Supabase SQL editor, ONE STATEMENT AT A TIME.


-- ── A. PUT THE FINALE ON RULES v3 ────────────────────────────────────────────

-- A1. VERIFY BEFORE: expect E1–E2 = 1, E3–E13 = 2
select number, is_finale, rules_version from episodes
where season_id = '550e8400-e29b-41d4-a716-446655440051' order by number;

-- A2. Only the finale, and only if it is still on v2
update episodes set rules_version = 3
where season_id = '550e8400-e29b-41d4-a716-446655440051' and is_finale = true and rules_version = 2;

-- A3. VERIFY AFTER: expect E13 = 3, everything else unchanged
select number, is_finale, rules_version from episodes
where season_id = '550e8400-e29b-41d4-a716-446655440051' order by number;


-- ── B. NEXT SEASON'S EPISODES START ON v3 ────────────────────────────────────
-- Not needed for S51 — run it any time before next season's episodes are added.

-- B1. VERIFY BEFORE: expect column_default = 2
select column_default from information_schema.columns
where table_schema = 'public' and table_name = 'episodes' and column_name = 'rules_version';

-- B2. New episode rows default to the current rules
alter table episodes alter column rules_version set default 3;

-- B3. VERIFY AFTER: expect column_default = 3
select column_default from information_schema.columns
where table_schema = 'public' and table_name = 'episodes' and column_name = 'rules_version';
