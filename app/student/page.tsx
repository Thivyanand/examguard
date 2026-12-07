import { requireUser } from "@/lib/auth";
import { signOut } from "@/app/actions";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function StudentPage() {
  const { supabase, profile } = await requireUser();
  const { data: exams } = await supabase.from("exams").select("id,title,duration_minutes,opens_at,closes_at,results_released").order("created_at", { ascending: false });
  // Read private scores on the server only; render them only after exam-level release.
  const admin = createAdminClient();
  const [{ data: attempts }, { data: questionPoints }] = await Promise.all([
    admin.from("attempts").select("id,exam_id,status,timed_out,score,manual_score").eq("student_id", profile.id),
    admin.from("questions").select("exam_id,points")
  ]);
  const now = Date.now();
  return <main className="page">
    <header className="topbar"><div><p className="eyebrow">STUDENT PORTAL</p><h1>Welcome, {profile.full_name}</h1></div><form action={signOut}><button className="secondary">Sign out</button></form></header>
    <section className="panel"><h2>Available exams</h2><p className="muted">Read the instructions before starting. Your exam timer begins when you start an attempt.</p>
      {(exams ?? []).length === 0 ? <p className="muted">No exams are available yet.</p> : (exams ?? []).map(exam => {
        const attempt = attempts?.find(a => a.exam_id === exam.id);
        const before = exam.opens_at && new Date(exam.opens_at).getTime() > now;
        const after = exam.closes_at && new Date(exam.closes_at).getTime() < now;
        const totalMarks = (questionPoints ?? []).filter(q => q.exam_id === exam.id).reduce((sum, q) => sum + Number(q.points), 0);
        const awarded = Number(attempt?.score ?? 0) + Number(attempt?.manual_score ?? 0);
        const percent = totalMarks ? Math.round((awarded / totalMarks) * 100) : 0;
        return <div className="exam-row" key={exam.id}><div><strong>{exam.title}</strong><p className="tiny muted">{exam.duration_minutes} minutes · 20 questions</p></div>
          {attempt?.status === "submitted" ? <span className="pill">{attempt.timed_out ? "Timed out · " : "Submitted · "}{!exam.results_released ? "result pending release" : attempt.manual_score === null ? "manual grading pending" : `Result: ${awarded}/${totalMarks} · ${percent}%`}</span> :
           before || after ? <span className="muted tiny">{before ? "Not open yet" : "Closed"}</span> :
           <Link className="button-link" href={`/student/exam/${exam.id}`}>{attempt ? "Resume exam" : "Start exam"}</Link>}
        </div>;
      })}
    </section>
    <section className="notice"><strong>Exam integrity notice</strong><p>ExamGuard records focus loss, tab visibility changes, fullscreen exits, and copy/paste attempts. These events can have legitimate causes. Three recorded events flag an attempt for administrator review; they do not automatically prove cheating.</p></section>
  </main>;
}
