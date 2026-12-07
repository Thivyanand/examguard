# ExamGuard implementation plan

## Audit findings

- Existing Next.js 15 / React 19 / TypeScript / Supabase architecture is suitable and retained.
- The app has basic password login, admin-created accounts, exam/question creation, an attempt RPC, autosave, objective scoring, and browser event logging.
- Exams have no publication state or student assignment relation; the student query currently exposes all exams allowed by a time-window RLS policy.
- The schema does not enforce exactly 20 questions, question editing/reordering, account activation, exam lifecycle, or manual grading/release-safe results.
- Answer saving checks question membership in application code but uses separate requests and client-side time checks; event inserts have no debounce/rate control. Critical deadline/ownership checks need database enforcement.
- No attempt timeline/review, manual grading, individual export, CSV export, or student result review is implemented.
- The runner starts an attempt just by loading the page, lacks a pre-exam confirmation, and has no client-side event debounce. It does not randomize order.
- No installed dependencies are present in the workspace; Supabase credentials are not supplied, so live integration checks will not be possible.

## Planned implementation

1. Add a forward-compatible SQL migration for exam lifecycle, active profiles, student assignments, manual grading, event controls, secure RPCs, exact-20 publishing validation, and tightened RLS.
2. Harden server actions and attempt APIs; add administration actions for exam lifecycle, questions, student activation/assignment, grading, and CSV export.
3. Improve the admin dashboard with lifecycle controls, assignment, detailed review/timeline, and grading.
4. Restrict student exam visibility to published assignments; add result release display and start instructions/confirmation.
5. Improve runner debounce, confirmation, navigation and server-driven timeout submission.
6. Install dependencies and run TypeScript, ESLint, and production build. Report any checks blocked by missing Supabase configuration.

## Implemented in this pass

- Added a forward migration and updated fresh-install schema with published lifecycle, active accounts, exact-20 publish validation, student assignments, manual grades, result release, timeout marker, RLS hardening, and protected RPCs.
- Added server-side attempt start/save/submit/violation handling, DB-clock scoring, per-event debounce, and optional pg_cron expiry with scheduler fallback.
- Added student assignment and account activation/name editing, exam settings/lifecycle, question add/edit/delete/reorder, attempt timeline/review, short-answer grading, and released-results CSV export.
- Added an instruction/confirmation start screen, fullscreen request, stable per-attempt question and option randomization, and result marks/percentage visibility after release and grading.
- Tightened direct Supabase column/write privileges so students cannot fetch private marks or bypass answer/event RPC checks.

## Remaining validation and product gaps

- Supabase SQL and RLS behavior must be applied and exercised in a configured project; credentials were not provided.
- CSV question import, an independently accessible student result detail page, automated end-to-end coverage, and accessibility/browser/load testing remain future work.
- Confirm that the pg_cron extension is enabled and that the scheduled expiry job exists after applying the SQL; otherwise configure the documented trusted scheduler.
