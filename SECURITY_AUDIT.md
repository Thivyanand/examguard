# ExamGuard security and workflow audit

**Audit date:** 2026-12-07  
**Scope:** Current Next.js application, server actions and routes, Supabase client setup, fresh schema, forward migration, and locally runnable tests.  
**Important boundary:** No Supabase credentials or live database were available. SQL behavior, deployed RLS, `pg_cron`, Auth settings, and full browser workflows were reviewed from source but not exercised against PostgreSQL. This report is not a production certification.

## Findings and fixes

| Severity | Finding | Fix / current control |
|---|---|---|
| High | Broad attempt row reads could expose unreleased `score` and `manual_score` through PostgREST even when the UI hid them. | Authenticated attempt `SELECT` is restricted to safe columns; private result fields are read with the server-only service client and rendered after release. |
| High | Direct answer writes could bypass attempt ownership/question-to-exam checks if only enforced in the route. | Authenticated `INSERT`/`UPDATE` on answers is revoked. `save_attempt_answer` checks ownership, active state, DB deadline, response size, and question membership atomically. |
| High | Direct violation inserts could bypass event debouncing and count logic. | Authenticated violation inserts are revoked. `record_attempt_violation` validates attempt ownership/state, serializes updates, debounces same-type events for two seconds, and the trigger counts events/flags at three. |
| High | Security-definer RPCs can inherit PostgreSQL's default `PUBLIC` execute privilege. | `PUBLIC` and `anon` execute are explicitly revoked for attempt-write, publish, assignment, and question-reorder RPCs; intended authenticated/service roles are granted explicitly. Functions use `search_path = public` and qualify `auth.uid()`. |
| High | Student RPC response and attempt reads could disclose grade columns. | `start_exam_attempt` returns a safe table summary instead of the complete attempt row; student reads cannot select score, manual score, grader, or feedback fields. |
| High | Result-release UI alone is insufficient to protect marks. | Score fields are unavailable through authenticated attempt table reads; released grade rows have a separate RLS condition. CSV export checks administrator role and release state server-side. |
| High | Answer writes could target a question from a different exam or a submitted/expired attempt. | Database RPC validates the attempt, deadline, and question/exam relationship; direct table write privileges are revoked. Submitted attempts are idempotent and cannot be re-scored by repeat submit calls. |
| High | Question edits after attempts could change grading meaning; admin table RLS previously allowed broad question management. | Question mutations are limited to draft exams with no attempts. The app also checks these conditions. Publish requires exactly 20 questions. |
| High | Browser-side time alone cannot enforce expiry, especially after disconnect. | Attempt deadlines use database time; answer writes reject at expiry; `expire_exam_attempts()` submits expired attempts and scores objective answers. SQL attempts to schedule this once per minute with Supabase `pg_cron`. |
| Medium | Assignment and start checks could be UI-only. | `start_exam_attempt` checks active student, published exam, assignment, question count, and opening/closing times. Assignment changes use an admin-checked transactional RPC. |
| Medium | Admin-only pages/buttons alone do not protect mutations. | Server actions call `requireAdmin`; review/export routes do too. Admin RPCs independently check `is_admin`; RLS policies restrict table operations. |
| Medium | CSV formula injection could execute when opened in a spreadsheet. | CSV cells beginning with formula-significant characters are prefixed before quoting. |
| Informational | Three browser events could be mistaken for proof or automatic disqualification. | Three events set a human-review flag only. No violation path submits or disqualifies an attempt. Product text describes the browser limitations. |

## Workflow review

- **Creation and editing:** Exam title, duration, schedule, and question content/marks/type/options/key are validated server-side. Question edits, deletion, and reorder are constrained to draft exams with no attempts.
- **Assignments and publish:** Assignment RPC validates active student accounts and replaces the exam's assignment set atomically. Publish RPC requires 20 questions. Start RPC repeats server-side access and schedule validation.
- **Autosave/resume:** Start creates blank answer rows for all questions; the runner loads saved answers by attempt and uses an attempt-stable randomized order. Save RPC upserts only for that active attempt.
- **Timer/expiry:** UI countdown is a display and submit trigger only. Database time governs saves, submit timeout marking, and expiry worker scoring.
- **Scoring/grading:** Objective score is computed in database submit/expiry functions from answer keys. Short-answer marks are bounded by per-question maxima; all short answers, including blank responses, must be graded before saving the manual total.
- **Release/export:** Student page obtains marks server-side and renders them only after exam release and manual grading. CSV endpoint requires admin and released results.
- **Violations:** Same event type is debounced client-side and at the database RPC. Database trigger flags at three; no disqualification or submission is triggered.

## Tests actually performed

- `npm run typecheck` — passed.
- `npm test` — passed, 8 unit cases covering complete/partial grades, zero marks, out-of-range/non-finite values, missing/duplicate grades, and foreign answer IDs.
- `npm run lint` — passed.
- `npm run build` — passed.
- Source review of API authorization, server-only service-key usage, RLS/policy declarations, function grants, and SQL workflow logic — performed; this is not a live database test.

No live Auth, RLS, RPC, migration, cron, browser, or end-to-end test was performed. No `.env.local` was created and no database was modified.

## Remaining risks and manual checks before deployment

1. Apply the appropriate SQL file in a staging Supabase project and inspect every policy and function grant in `pg_policies` and `information_schema.routine_privileges`.
2. Confirm `pg_cron` is available and that `examguard-expire-attempts` appears in `cron.job`; otherwise arrange an authenticated trusted scheduler for `public.expire_exam_attempts()` every minute. The SQL catches scheduler setup failure and emits a notice, so check it explicitly.
3. Exercise student A/B isolation, direct REST attempts to read private columns/answer keys and write answers/events, cross-exam question IDs, submitted-attempt edits, duplicate submits, and result access before/after release.
4. Run a full staging exam with 20 questions and test opening/closing boundaries, reconnect/resume, timeout while disconnected, objective scoring, blank and partial short-answer grades, result release, and CSV output.
5. Inspect migration execution on a copy of the original schema before applying to production. The migration is intended for that starter schema; it is not a universal migration for arbitrary schema drift.
6. Add CSV question import, real-time dashboard refresh, automated database integration/E2E coverage, and broader accessibility/load/browser tests before treating this as a high-stakes exam system.

The website cannot block Windows Alt+Tab, Task Manager, other applications, a second device, or external AI use. Monitoring events are review indicators, not proof of misconduct.
