import { notFound } from "next/navigation";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { gradeAttempt } from "@/app/actions";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function AttemptReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin();
  const admin = createAdminClient();
  const { data: attempt } = await admin.from("attempts").select("*,profiles(full_name),exams(title,results_released)").eq("id", id).single();
  if (!attempt) notFound();
  const [{ data: answers }, { data: events }] = await Promise.all([
    admin.from("answers").select("id,response_text,questions(prompt,question_type,points)").eq("attempt_id", id),
    admin.from("violations").select("event_type,occurred_at").eq("attempt_id", id).order("occurred_at")
  ]);
  const grades = answers?.length ? (await admin.from("answer_grades").select("answer_id,awarded_points,feedback").in("answer_id", answers.map(a => a.id))).data : [];
  const gradeMap = new Map((grades ?? []).map(g => [g.answer_id, g]));
  const questionOf = (answer: NonNullable<typeof answers>[number]) => Array.isArray(answer.questions) ? answer.questions[0] : answer.questions;
  return <main className="page"><header className="topbar"><div><p className="eyebrow">ATTEMPT REVIEW</p><h1>{attempt.profiles?.full_name ?? "Student"} · {attempt.exams?.title ?? "Exam"}</h1></div><Link href="/admin" className="button-link secondary">Back to dashboard</Link></header>
    <section className="stats"><div className="stat"><span>Status</span><strong>{attempt.status}</strong></div><div className="stat"><span>Objective marks</span><strong>{attempt.score ?? 0}</strong></div><div className="stat"><span>Violations</span><strong className={attempt.flagged_for_review ? "flag" : ""}>{attempt.violation_count}{attempt.flagged_for_review ? " · Flagged" : ""}</strong></div><div className="stat"><span>Submitted</span><strong>{attempt.submitted_at ? new Date(attempt.submitted_at).toLocaleString() : "In progress"}</strong></div></section>
    <section className="panel"><h2>Event timeline</h2>{events?.length ? events.map((e, i) => <div className="exam-row" key={`${e.occurred_at}-${i}`}><strong>{e.event_type.replaceAll("_", " ")}</strong><span className="muted">{new Date(e.occurred_at).toLocaleString()}</span></div>) : <p className="muted">No events recorded.</p>}</section>
    <form action={gradeAttempt}><input type="hidden" name="attemptId" value={id}/><section className="panel"><h2>Short-answer grading</h2>{(answers ?? []).filter(a => questionOf(a)?.question_type === "short_answer").map(a => { const q = questionOf(a); const old = gradeMap.get(a.id); return <article className="exam-row" key={a.id}><div><strong>{q?.prompt}</strong><p className="muted">Student response: {a.response_text || "(No response)"}</p><p className="tiny muted">Available: {q?.points} marks</p></div><input type="hidden" name="answerId" value={a.id}/><label>Marks awarded<input type="number" name="points" min="0" max={q?.points} step="0.5" defaultValue={old?.awarded_points ?? 0}/></label><label>Feedback<input name="answerFeedback" defaultValue={old?.feedback ?? ""}/></label></article>; })}
      {!(answers ?? []).some(a => questionOf(a)?.question_type === "short_answer") && <p className="muted">No short-answer responses are present.</p>}<label>Overall feedback<textarea name="feedback" rows={3} defaultValue={attempt.grading_feedback ?? ""}/></label><button disabled={attempt.status !== "submitted"}>Save grading</button></section></form>
  </main>;
}
