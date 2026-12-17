# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Overview

A private fantasy league app for a 12-manager "Survivor OOO" group (6 couples), running alongside CBS's Survivor. Next.js 14 App Router + TypeScript + Tailwind, with Supabase (Postgres + realtime) as the only backend. Deployed on Vercel via `git push` to `main` (production: https://survivor-ooo-fantasy.vercel.app).

**Season 51 is complete** (finale scored 2026-12-17; Alan champion, Stephanie 2nd, Veena 3rd). The site is in end-of-season mode — see "Season over" below. `S51_TECHNICAL_SPEC_v3.md` is the implementation contract; read it before changing scoring, the parser, or the pick card. S50 rows stay in the database and must remain readable, but nothing S50-specific is written any more.

## Commands

```bash
npm run dev     # local dev server (http://localhost:3000)
npm run build   # production build — also the ONLY type check
npm run lint    # next lint (not configured; prompts interactively)
```

There is no test suite. `npm run build` is the type check. **Don't run `npm run build` while `npm run dev` is running** — both write `.next/` and the dev server breaks. `npx tsc --noEmit -p .` type-checks without touching `.next/`.

The parser and scoring rules have a regression self-test: `GET /api/scoring/preview-fsg?selftest=1` (also a button on the admin Tools tab). It re-reads FSG live and asserts the spec §8 Episode 1 results plus unit checks on the rules. Run it after touching `fsg-parser.ts` or `scoring.ts`.

Required env vars (`.env.local`): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SEASON_ID`, `SUPABASE_SERVICE_ROLE_KEY`, `COMMISSIONER_PIN`.

Optional: `CRON_SECRET` — if set in Vercel, the daily title cron (`vercel.json` → `GET /api/scoring/fetch-titles`) must carry it as a Bearer token.

`COMMISSIONER_PIN` is server-only (no `NEXT_PUBLIC_` prefix) and is checked by `POST /api/auth/commissioner`; never inline it in client code. `NEXT_PUBLIC_*` values are baked in at build time, so changing one in Vercel needs a redeploy.

## Working conventions

These are not optional; they exist because violating them has cost real debugging time.

1. **Schema before code.** Always write and run the migration SQL in the Supabase SQL editor *before* pushing the TypeScript that depends on it. Pushing first means a live 500 on Vercel.
2. **Verify-before / verify-after on every destructive or mutating SQL.** Emit a `SELECT` that shows current state, then the mutation, then a `SELECT` that confirms it. Run them as separate statements so the user can read the output between each.
3. **Never commit secrets.** No API keys, service-role keys, or commissioner PINs in tracked files. If a credential appears in conversation, tell the user to rotate it immediately and do not use it.
4. **The live database is the source of truth.** `supabase/migrations/001_initial_schema.sql` is stale. Read the live schema before assuming a column exists.
5. **Full file replacements over patches** when the change is substantial. The user reviews whole files.
6. **Re-running an episode is the normal fix.** `scrape-fsg` and `calculate` are idempotent by design. When a score looks wrong, fix the input (FSG pull, manual adjustment, title answer) and re-run the episode rather than hand-editing derived rows.

## Architecture

**Two Supabase access paths.**
- Pages are all client components (`'use client'`), querying Supabase directly through the anon-key client in `src/lib/supabase/client.ts`.
- API routes under `src/app/api/scoring/*` use the service-role client from `src/lib/supabase/server.ts`. All scoring writes go through these routes, called only from the commissioner page (`src/app/admin/page.tsx`).

**Auth is name-only, not real auth.** `AuthContext` loads the `managers` rows for `NEXT_PUBLIC_SEASON_ID` (managers are season-scoped and names repeat across seasons — never load them unfiltered); "login" picks a name and saves it to localStorage (`survivor-ooo-manager`). `AuthGuard requireAdmin` gates on `managers.is_commissioner`. RLS is fully permissive, so the anon client can write anything. This is a deliberate tradeoff for a 12-person private league — do not spend effort hardening it unless asked.

**The game.** No draft, rosters, keepers or captains. Every episode each manager fills a 5-slot card (`/picks`): Reward, Immunity, Going Home, Most Other Points, Title. The card total decides a Head-to-Head fixture (`fixtures`, keyed by round; `episodes.h2h_round` maps episode → round). The Pool runs alongside, unchanged from S50. Picks lock at `episodes.lock_at` — always read it from the table, never compute it from a weekday. **Head-to-head fantasy ends after E12:** the finale (E13) has no card — the pick card shows only Pool + Quinfecta, and `calculate` scores no cards at the finale (it resolves the Pool and the Quinfecta).

**Weekly commissioner flow** (`/admin`):

1. **Pull from FSG** → `scrape-fsg { episode, seasonId }`: parses the recap by FSG id, writes `episode_events`, `episode_outcomes`, `survivor_scores` (continuity, manual adjustments preserved), survivor eliminations (the Pool walk reads `is_active`/`eliminated_episode`), tribe changes, `episodes.status = aired`. Refuses to write on parser errors or unmapped FSG ids; returns warnings for unknown actions and cross-check mismatches.
2. **Title answer** → `override { action: 'set_net_answer' }` writes `net_answers` (Jeff selectable).
3. **Adjustments** → `survivor_scores.manual_adjustment` (never multiplied).
4. **Preview / Calculate** → `calculate { episode, seasonId, dryRun? }`: scores every card into `score_lines` (plain-English `reason` per line), `manager_scores`, fixtures into `h2h_results`, rebuilds `pool_status`, recomputes `manager_totals` (standings + championship points), `episodes.status = scored`. `dryRun` writes nothing. Rejects episodes with no H2H round that aren't the finale (E1 is parsed, never scored).
**Episode titles** (needed before lock, so not from FSG): `fetch-titles` (daily Vercel cron + admin "Fetch titles" button) parses CBS listings mirrored at thefutoncritic.com (`lib/title-parser.ts`) and writes `episodes.title` matched on **air date**, only where the title is empty or `title_source = 'thefutoncritic'` — a commissioner title (`title_source = 'commissioner'`, set in the admin Episodes table) is never overwritten. Parse failure writes nothing.

5. **Advance** → bumps `seasons.current_episode`. Auto-drowns Pool managers who were Active *going into* the episode just finished and made no pool pick (only from E2 on, only once that episode has locked), after a confirm dialog listing them. It decides with `walkPool` + `missedPoolPick` (`lib/pool.ts`), never from `pool_status` alone — a manager whose backdoor hit that same episode is Active but could only make a backdoor pick, and must not be drowned (this bit Hari on E3→E4; fixed). If a manager is wrongly drowned, re-run Calculate for the episode; the walk restores them.

**Pages:** `/` home (matchday hub), `/picks`, `/matchups?ep=N` (cards appear after lock; replaces `/reveals`), `/leaderboard` (Standings tabs: championship, H2H with luck/all-play, weekly cards, Pool, Quinfecta, couples), `/breakdown/[managerId]/[episode]` (linked from every score), `/managers/[id]` (`/managers/me` = you; replaces `/my-team`), `/survivors` + `/survivors/[id]` (replaces `/scoreboard`), `/recap/[episode]`, `/pool`, `/quinfecta` (everyone's final five, revealed when the finale locks; points once the final places are pulled), `/chips`, `/rules`, `/dynasty`, `/wrapped` (Season Wrapped — a per-manager story of the season, `?m=<managerId>` for someone else's, `?m=league` for the League Wrapped: the season as a whole plus one honour per manager; unwraps when the season is over), `/survey` (exit survey), `/admin`. `/reveals`, `/my-team`, `/scoreboard` redirect; `/draft` and `/net` are retired notice pages.

**Season over.** `useSeasonContext().seasonOver` is true once the finale episode's `status` is `scored` — derived, no flag to flip. It switches Home to the champion hero + season honours + league honours (`components/season/SeasonFinale.tsx`; the league honours are one per manager — each manager's Wrapped persona from `lib/wrapped.ts`, so Home, the League Wrapped and their own persona slide always agree), the nav pill to "Final" (→ `/wrapped`), `/matchups` and `/recap` to the last week that had cards, and Pool / Standings / pick card wording to final. Next season: point `NEXT_PUBLIC_SEASON_ID` at the new season and all of it turns off by itself.

**Exit survey.** Questions live in `lib/survey.ts` (edit there; the form, validation and results view all read it). Answers are in `exit_survey_responses` (migration 011), which has RLS **on with no policies** — unlike every other table the anon client cannot read it. All access goes through `api/survey` (service role): `GET` returns only who has submitted, `POST` upserts one manager's answers, and `api/survey/results` returns everyone's answers only with the commissioner PIN in the request body (Admin → Survey tab; by question / by person / CSV). A manager's own answers are never sent back by the server — their draft is kept in localStorage for editing.

**Privacy rule for pages:** another manager's picks for an episode that hasn't locked must never be *fetched* (not just hidden) — filter queries to locked episodes (`episodes.lock_at <= now`).

**Shared client data:** `lib/season-context.ts` (season + episodes, 60s cache), `lib/standings.ts` (standings, results, luck, rank history; 30s cache), `lib/recap.ts` (weekly superlatives), `lib/pool.ts` (the Pool walk). `lib/title-odds.ts` simulates the rest of the season in the browser (seeded Monte Carlo, scored with the real `rankAndShare` / `resolveFixture` / `scoreQuinfecta`) for the "To win" odds on Home and Standings; it only reads picks for locked episodes, so Quinfecta predictions are random guesses until the finale locks.

## Design system

- Tokens (spec §7) live in `src/styles/globals.css` as RGB channels, light + dark (`prefers-color-scheme`, overridable via `data-theme` on `<html>`, applied pre-paint in `app/layout.tsx`, stored under `survivor-ooo-theme`). Tailwind maps them: `bg-canvas`, `bg-surface`, `bg-raised`, `text-ink`, `text-muted`, `text-faint`, `border-line`, `text-accent`, `bg-accent/10`, `text-positive`, `text-negative`, `text-warn`, `bg-savu`/`bg-toka`/`bg-dina`/`bg-tovuto`. **Never hardcode hex or `white/…` classes in pages** — every page must work in both themes.
- Tribe colours are identity only (`tribeColor()` in `components/ui`); blue is the only interactive colour; yellow is never a warning.
- Components: `components/ui` (Page, PageHeader, Card, Badge, Button, Segmented, SurvivorAvatar, ManagerAvatar, TribeTag, StatTile, ResultPill, Skeleton, EmptyState, Callout), `components/ui/icons`, `components/charts` (EpisodeBars, RankLines, Sparkline — plain SVG; highlight/context colours `--c-chart-hi`/`--c-chart-ctx` were validated with the dataviz palette checker).
- Season Wrapped slides sit on a fixed "stage" (`--c-wrap-1…6`, `--c-wrap-on`, `--c-wrap-pop`; Tailwind `bg-wrap-N`, `text-wrap-on`, `text-wrap-pop`) that is the same in light and dark, like a video player. Those tokens are for `/wrapped` only; secondary text on a stage must stay at `text-wrap-on/80` or stronger (contrast).
- Shell: `components/layout/Nav.tsx` (top bar + phone bottom tab bar; nav items in `nav-config.tsx`). Sticky page footers must sit at `bottom: var(--tabbar-h)`.

## Scoring invariants

`src/lib/scoring.ts` holds the rules as pure functions; its doc comments are the spec (mirrors spec §4). All numbers live in `src/lib/constants.ts` — `CAST_SIZE`, `PENALTY`, `PLACEMENT_CURVE`, etc. Reference them; never inline `21`, `51`, or point values. The rules page reads the same constants.

- **Rules versions — permanent invariant.** Every episode is scored under `episodes.rules_version` (`RULES_VERSIONS` in `constants.ts`; spec §4.5). A rule change adds a **new** version and sets it on the episode rows it applies to; an existing version's logic and reason wording are **never edited**, so re-running any past episode reproduces its original result. Never branch on episode number or date, never hardcode the episode a version starts at. `calculate` refuses (writes nothing) if `rules_version` is missing or unknown.
- **Slot:** `base × (hit ? 2 : 1) + bonus + penalty`. Going Home hit +5. Card totals may be negative.
- **Going Home by version:** v1 (E1–E2) a miss scores base. v2 (E3 on) it's all-or-nothing — a miss, or nobody leaving, scores 0 (stored as `multiplier = 0`); the post-merge immunity penalty still applies (0 − 5 = −5). Triple Down hit = base × 3 + 5 and Hedge (better of the two) are unchanged.
- **Penalties (spec v3), keyed on `episodes.is_post_merge`:** Immunity pick leaves the game −5 (both rulesets); post-merge only, Going Home pick wins immunity −5. **Reward and MOP are never penalised.** Uncapped on multi-boot weeks.
- **Merge:** the FSG pull sets `merge_aired` on the episode whose recap has the `Merge` action and `is_post_merge` on every LATER episode — never the merge episode itself (picks locked before anyone knew). It only sets flags; commissioner overrides in the admin Episodes table stick. The pick card always states the live ruleset.
- **No-event rule:** no reward challenge → Reward slot scores base only, no double. Same for Immunity (no immunity challenge — and then no Immunity penalty either) and MOP (nobody scored Other points). Nobody left → Going Home scores base under v1, 0 under v2.
- **`manual_adjustment` is never multiplied** — it is its own `adjustment` score line.
- **MOP ties pay everyone.** Going Home pays on any departure (voted out, quit/evac, out of game).
- **Chip order:** Hedge → slot scoring → Triple Down → fixture → Double Fixture / Point Shield. E2–E12 only, one per episode, one use each per season (DB unique index + checked again at scoring time).
- **H2H:** 3/1/0. Double Fixture doubles only the player's own points; Point Shield turns that player's loss into a draw. Standings tiebreak = cumulative raw card points.
- **Championship:** rank each game (Fantasy = H2H points then card points; Pool = weeks survived; Quinfecta = finale only), map to `PLACEMENT_CURVE`, × `WEIGHTS`; ties split pooled curve points.
- **Quinfecta:** per place exact +5, one off +2, all five exact +10. Uses FSG place numbering (1 = winner). It is always scored under the **finale episode's** `rules_version` — `calculate` reads the finale row for it, whichever episode is being re-run, and the pages do the same. **Ties by version:** v1/v2 a finisher counts only at the place number FSG lists; v3 finishers FSG lists at the same place share that place and the empty one(s) after it (two tied 2nd cover 2nd and 3rd), so either is exact anywhere in that span and one off just outside it.
- **`elimination_order` is inverted relative to FSG `Place`:** `elimination_order = CAST_SIZE + 1 − place` (`eliminationOrderFromPlace`). Getting this backwards silently inverts the quinfecta.
- **Pool recomputation is idempotent.** One walk in `src/lib/pool.ts` (`walkPool`) is used by both `calculate` and the Pool page. It starts at E2 every time and replays the full picks history; `weeks_survived` caps at `episode − 1`. A missed pool pick while active drowns (matches the rule; S50's walk skipped it). Backdoor reactivation does not increment. **Dynasty Idol:** the `has_immunity_idol` holder's first eliminated pick while active doesn't drown them — the week counts, `idol_used` becomes true; it doesn't cover a missed pick. **Burnt:** an Active manager with no pool pick whose every survivor still in the game (playable — Jeff never counts, so pass `is_playable`) is already used is Burnt, not drowned — final, weeks stop, not a missed pick for Advance. The walk derives it; the pick card shows it and stops demanding a pool pick (Samin and Cassie, finale).

## FSG parser

Source: `https://www.fantasysurvivorgame.com`, public server-rendered HTML (no login, no FSG group). `src/lib/fsg-parser.ts` is pure (HTML in, data out); `src/lib/fsg-load.ts` fetches both pages and maps FSG ids to `survivors.fsg_id`; `src/lib/fsg-checks.ts` cross-checks.

- Recap: `/episode-recap/season/{N}` — episodes are `<h5 id="episodeN">`; summary boxes `<h6 class="mb-0">Immunity</h6><div>Savu</div>`; actions are `<dt>` with `<span class="points">(N)</span>` and a `<dd>` of survivor links; departures are `<dt>` `Voted out` / `Quit/Evac` / `Out of game` with a place `(21st place)`; finale has `Sole survivor`.
- Stats: `/survivors/season/{N}` — last 7 cells: Surv Pts (cumulative), Out Pts (**ignored**), Total, Rew Wins, Imm Wins, Voted Out, Place.

Rules:
- **Identify survivors by the numeric id in `href="/survivors/536-Aaliyah"`. Never match on names.**
- **Only four strings are challenge wins** (`CHALLENGE_WHITELIST`). Never substring-match "immunity"/"reward" — "Gain an Immunity Idol" is Other.
- Point values are read from the page, never assumed (FSG re-tunes them between seasons).
- Unknown actions are scored as Other and surfaced as warnings in the admin panel. Unparseable lines and unmapped ids **block** the write.
- Cross-checks: summary headers vs itemized list, and each survivor's summed recap points vs cumulative Surv Pts.

## Database

Run migrations by hand in the Supabase SQL editor. There is no migration tooling. The checked-in `001` schema is stale; S51 tables and columns are in `002`–`005`; `007` adds titles and merge flags; `008` adds `episodes.rules_version` (E1–E2 = 1, E3–E12 = 2; E13 = 3 after `013`, which also makes 3 the column default); `011` adds `exit_survey_responses`, the S51 rows in `dynasty`, and marks the season `completed`; `012` adds a public read policy on `quinfecta_predictions` (after `011` the anon client saw 0 rows there — that table's RLS is not like the others, check `pg_policies` before assuming). S51 derived tables: `episode_events`, `episode_outcomes`, `score_lines`, `h2h_results`; scoring columns on `manager_scores` / `manager_totals`. Retired S50 columns (captain, swaps, `chip_played`, `net_pick_id`, `grand_total`, …) are kept for history and not written, except `fantasy_points`, `grand_total` and `pool_score`, which `calculate` still fills for continuity.

`survivors.tribe` has a CHECK constraint (`Vatu, Kalo, Cila, Savu, Toka, Dina, Tovuto, Merge, Host`; Dina added for the E4 three-tribe swap, migration 009; Tovuto, the E7 merged tribe, migration 010) mirrored by `ALLOWED_TRIBES` in `scrape-fsg` — change both together. If FSG names the merged tribe something else, scrape warns; extend the constraint, then re-pull.

When changing the schema, write the SQL for the user to run **and** add it as a new numbered migration file so the repo catches up over time.

**Dynasty**: `dynasty_rankings` is a *view* backed by a `dynasty` table with columns `manager_name`, `season_number`, `final_rank`. The view aliases these to `manager_id`, `season_label` (e.g. `'S50'`), and `rank`.

Next.js `images.remotePatterns` allows survivor photos from `www.fantasysurvivorgame.com/images/**`.

## S51 facts

Season 51 — "The Open Era." `seasons.id` `550e8400-e29b-41d4-a716-446655440051`. 13 episodes (dates in `episodes`; correct the table, not the code, if CBS shifts the schedule). 21 castaways, FSG ids 536–556, plus Jeff (`cast_id` 99, `is_playable = false`, Title slot only). Tribes Savu / Toka; E4 swap added a third tribe, Dina (`#e94677`, tokens `--c-dina` / `--c-dina-on`; dark ink on the fill — white is only 3.7:1); E7 merge tribe Tovuto (`#4169e2`, `--c-tovuto` / `--c-tovuto-on`; white on the fill, 4.8:1 — a royal blue, distinct from the sky-blue interactive accent). E7 = Couples Week (round 6), E12 = Rivalry Week (round 11). Alli holds the Dynasty Idol. Final: Sharonda won; FSG lists Eric and Devin **both at 2nd place** (nobody 3rd), so `/quinfecta` labels them "Tied 2nd". Commissioner ruling 2026-12-17: either counts as exact at 2nd or 3rd — that is rules v3, set on E13 by migration `013`.

## Open items

- **`dynasty_rankings` view duplicates rows** now that S51 managers share S50 names (24 rows per season). Pages de-duplicate; the view itself should join to one season's managers.

The Pool game received uniformly positive feedback, including the backdoor mechanic. **Do not change the Pool.**
