# ExamGuard

ExamGuard is a browser-based assessment platform using Next.js, TypeScript, and Supabase. Admins provision student accounts, create assigned exams, monitor attempts, grade short answers, and release results. Three recorded browser integrity events flag an attempt for human review; they do not disqualify or submit a student.

A website cannot reliably block Windows Alt+Tab, Task Manager, other apps, another device, or external AI use. Monitoring data is not proof of misconduct.

## Requirements and installation

- Node.js 20.9 or later
- npm
- A Supabase project

```bash
npm install
cp .env.example .env.local
```

In Supabase Dashboard, open **Project Settings → API** and set the project URL, anon/publishable key, and service-role key in `.env.local`:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_ANON_OR_PUBLISHABLE_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
```

The service-role key is server-only. Never use a `NEXT_PUBLIC_` prefix for it or commit `.env.local`.

## Database setup

Choose exactly one SQL path:

- **New Supabase database:** run the complete [`supabase/schema.sql`](supabase/schema.sql) once in **SQL Editor**.
- **Existing database created from the ExamGuard starter schema:** first back up the database and inspect its schema, then run [`supabase/migrations/202612070001_examguard_hardening.sql`](supabase/migrations/202612070001_examguard_hardening.sql) once in **SQL Editor**. Do not also run `schema.sql`.

The migration targets the original starter schema, not arbitrary schema variations. Existing exams are put in draft and have no student assignments after upgrade; an administrator must review/publish them and assign students.

In **Authentication → Providers / Sign In**, disable public email sign-up. Create the first trusted account in **Authentication → Users**, copy its UUID, then promote it in SQL Editor:

```sql
update public.profiles
set role = 'admin', full_name = 'Exam Administrator'
where id = 'YOUR_AUTH_USER_UUID';
```

The user-created trigger creates a student profile by default. Promote only trusted staff.

## Run and deploy

Start locally:

```bash
npm run dev
```

For deployment, push the project to a Node-compatible host (for example, Vercel), set all three environment variables in the host's server environment, apply the correct SQL once, and use HTTPS. Do not expose the service-role key to browser code. Before opening exams, verify Supabase Auth sign-up settings and RLS/function privileges in staging.

## Expiry scheduling

The SQL attempts to enable Supabase `pg_cron` and schedule `public.expire_exam_attempts()` every minute. Setup failure is caught and reported as a SQL notice, so verify the job exists in `cron.job`. If `pg_cron` is unavailable, configure a trusted server-side scheduler to invoke the function every minute. The function is not executable by anonymous/authenticated users; grant/call it only through the trusted scheduler/service role. Browser countdowns do not set the official deadline.

## Admin and student workflow

1. Create student accounts and assign active students to exams.
2. Create a draft exam, set duration/open/close times, and add exactly 20 questions.
3. Review questions and publish. Start operations recheck assignment, status, question count, and schedule in the database.
4. Monitor attempts and integrity flags. Review event timelines and grade every short answer, including blank responses.
5. Release exam results. Students see marks only after release and required manual grading; admins can then export CSV.

## Validation commands

```bash
npm run typecheck
npm test
npm run lint
npm run build
```

These local checks do not validate Supabase RLS, SQL execution, cron, or the complete browser workflow. See [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md) for the review, test results, and pre-deployment manual checks. A configured staging Supabase project is required for those checks.
