import { requireAdmin } from "@/lib/auth";
import { createStudent, createExam, createQuestion, releaseResults, signOut, setExamStatus, assignStudents, setStudentActive, updateStudent, updateExam, updateQuestion, deleteQuestion, moveQuestion } from "@/app/actions";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function AdminPage() {
  const { supabase, profile } = await requireAdmin();
  const admin = createAdminClient();
  const [{ data: exams }, { data: students }, { data: attempts }, { data: questions }, { data: assignments }] = await Promise.all([
    supabase.from("exams").select("id,title,duration_minutes,opens_at,closes_at,results_released,status,created_at").order("created_at", { ascending: false }),
    supabase.from("profiles").select("id,full_name,role,active").eq("role", "student").order("full_name"),
    admin.from("attempts").select("id,exam_id,student_id,status,timed_out,violation_count,submitted_at,score,manual_score").order("created_at", { ascending: false }).limit(100),
    supabase.from("questions").select("id,exam_id,prompt,points,position,question_type,options,answer_key").order("position"),
    supabase.from("exam_assignments").select("exam_id,student_id")
  ]);
  const examList = exams ?? [];
  return <main className="page">
    <header className="topbar"><div><p className="eyebrow">ADMIN CONSOLE</p><h1>Good day, {profile.full_name}</h1></div><form action={signOut}><button className="secondary">Sign out</button></form></header>
    <section className="stats">
      <div className="stat"><span>Exams</span><strong>{examList.length}</strong></div>
      <div className="stat"><span>Student accounts</span><strong>{students?.length ?? 0}</strong></div>
      <div className="stat"><span>Recent attempts</span><strong>{attempts?.length ?? 0}</strong></div>
      <div className="stat"><span>Flagged for review</span><strong>{attempts?.filter(a => a.violation_count >= 3).length ?? 0}</strong></div>
    </section>
    <div className="two-col">
      <section className="panel"><h2>Create student account</h2><p className="muted">Only administrators can create student logins.</p>
        <form action={createStudent} className="stack">
          <label>Student full name<input name="fullName" required minLength={2} /></label>
          <label>Email<input name="email" type="email" required /></label>
          <label>Temporary password<input name="password" type="password" minLength={10} required /></label>
          <button>Create student</button>
        </form>
      </section>
      <section className="panel"><h2>Create exam</h2><form action={createExam} className="stack">
        <label>Exam title<input name="title" required minLength={3} /></label>
        <label>Duration (minutes)<input name="duration" type="number" min="1" max="240" defaultValue="30" required /></label>
        <label>Opens at (optional)<input name="opensAt" type="datetime-local" /></label>
        <label>Closes at (optional)<input name="closesAt" type="datetime-local" /></label>
        <button>Create exam</button>
      </form></section>
    </div>
    <section className="panel"><h2>Manage exams and questions</h2>
      {examList.length === 0 ? <p className="muted">No exams created yet.</p> : examList.map(exam => <div className="exam-row" key={exam.id}>
        <div><strong>{exam.title}</strong><p className="tiny muted">{exam.duration_minutes} minutes · {(questions ?? []).filter(q => q.exam_id === exam.id).length}/20 questions · {exam.status} · {exam.results_released ? "Results released" : "Results hidden"}</p><a href={`/api/admin/results/${exam.id}`} className="tiny">Download results CSV</a></div>
        <div className="row-actions"><form action={setExamStatus}><input type="hidden" name="examId" value={exam.id} /><input type="hidden" name="status" value={exam.status === "published" ? "closed" : "published"} /><button className="secondary" disabled={exam.status === "archived"}>{exam.status === "published" ? "Close exam" : "Publish exam"}</button></form><form action={setExamStatus}><input type="hidden" name="examId" value={exam.id}/><input type="hidden" name="status" value="archived"/><button className="secondary" disabled={exam.status === "archived"}>Archive</button></form><form action={releaseResults}><input type="hidden" name="examId" value={exam.id} /><button className="secondary" disabled={exam.results_released}>Release results</button></form></div>
        <details className="question-details"><summary>Assign students</summary><form action={assignStudents} className="stack"><input type="hidden" name="examId" value={exam.id}/>{(students ?? []).map(student => <label key={student.id} className="option"><input type="checkbox" name="studentIds" value={student.id} defaultChecked={assignments?.some(a => a.exam_id === exam.id && a.student_id === student.id)} disabled={!student.active}/><span>{student.full_name} {student.active ? "" : "(inactive)"}</span></label>)}<button>Save assignments</button></form></details>
        <details className="question-details"><summary>Edit exam settings</summary><form action={updateExam} className="stack"><input type="hidden" name="examId" value={exam.id}/><label>Title<input name="title" defaultValue={exam.title} required minLength={3}/></label><label>Duration (minutes)<input name="duration" type="number" min="1" max="240" defaultValue={exam.duration_minutes} required/></label><label>Opens at<input name="opensAt" type="datetime-local" defaultValue={exam.opens_at ? new Date(exam.opens_at).toISOString().slice(0,16) : ""}/></label><label>Closes at<input name="closesAt" type="datetime-local" defaultValue={exam.closes_at ? new Date(exam.closes_at).toISOString().slice(0,16) : ""}/></label><button>Save settings</button></form></details>
        <details className="question-details"><summary>Add question</summary>
          <form action={createQuestion} className="stack question-form">
            <input type="hidden" name="examId" value={exam.id} />
            <label>Question<input name="prompt" required minLength={5} /></label>
            <label>Type<select name="type"><option value="mcq">Multiple choice</option><option value="true_false">True / False</option><option value="short_answer">Short answer (manual grading)</option></select></label>
            <label>MCQ options (one per line)<textarea name="options" rows={3} placeholder={"Option A\nOption B\nOption C"} /></label>
            <label>Correct answer (not needed for short answer)<input name="answerKey" /></label>
            <label>Points<input name="points" type="number" min="1" max="20" defaultValue="1" /></label>
            <button>Add question</button>
          </form>
        </details>
        <details className="question-details"><summary>Review and reorder questions</summary>{(questions ?? []).filter(q => q.exam_id === exam.id).map((question, index, list) => <div className="exam-row" key={question.id}><span>{question.position}. {question.prompt} <small>({question.points} marks)</small></span><div className="row-actions"><form action={moveQuestion}><input type="hidden" name="questionId" value={question.id}/><input type="hidden" name="direction" value="up"/><button className="secondary" disabled={index===0 || exam.status!=="draft"}>↑</button></form><form action={moveQuestion}><input type="hidden" name="questionId" value={question.id}/><input type="hidden" name="direction" value="down"/><button className="secondary" disabled={index===list.length-1 || exam.status!=="draft"}>↓</button></form><details><summary>Edit</summary><form action={updateQuestion} className="stack"><input type="hidden" name="questionId" value={question.id}/><label>Prompt<input name="prompt" defaultValue={question.prompt} minLength={5} required/></label><label>Type<select name="type" defaultValue={question.question_type}><option value="mcq">Multiple choice</option><option value="true_false">True / False</option><option value="short_answer">Short answer</option></select></label><label>Options, one per line<textarea name="options" rows={3} defaultValue={(question.options ?? []).join("\n")}/></label><label>Correct answer<input name="answerKey" defaultValue={question.answer_key ?? ""}/></label><label>Points<input name="points" type="number" min="1" max="20" defaultValue={question.points}/></label><button className="secondary" disabled={exam.status!=="draft"}>Save question</button></form></details><form action={deleteQuestion}><input type="hidden" name="questionId" value={question.id}/><button className="secondary" disabled={exam.status!=="draft"}>Delete</button></form></div></div>)}</details>
      </div>)}
    </section>
    <section className="panel"><h2>Recent attempts</h2>
      <div className="table-wrap"><table><thead><tr><th>Student</th><th>Exam</th><th>Status</th><th>Violations</th><th>Score</th><th>Submitted</th></tr></thead><tbody>
      {(attempts ?? []).map(a => <tr key={a.id}><td>{students?.find(s => s.id === a.student_id)?.full_name ?? "Student"}</td><td>{examList.find(e => e.id === a.exam_id)?.title ?? "Exam"}</td><td><a href={`/admin/attempt/${a.id}`}>{a.timed_out ? "Timed out" : a.status} · Review</a></td><td><span className={a.violation_count >= 3 ? "flag" : ""}>{a.violation_count}{a.violation_count >= 3 ? " · Flagged" : ""}</span></td><td>{a.manual_score === null ? (a.score ?? "Pending") : Number(a.score ?? 0) + Number(a.manual_score)}</td><td>{a.submitted_at ? new Date(a.submitted_at).toLocaleString() : "—"}</td></tr>)}
      </tbody></table></div>
      <p className="tiny muted">Browser events are indicators for review, not proof of misconduct.</p>
    </section>
    <section className="panel"><h2>Student accounts</h2><div className="table-wrap"><table><thead><tr><th>Name</th><th>Account</th><th>Access</th></tr></thead><tbody>{(students ?? []).map(s => <tr key={s.id}><td><form action={updateStudent} className="row-actions"><input type="hidden" name="studentId" value={s.id}/><input name="fullName" defaultValue={s.full_name}/><button className="secondary">Save name</button></form></td><td>{s.active ? "Active" : "Inactive"}</td><td><form action={setStudentActive}><input type="hidden" name="studentId" value={s.id}/><input type="hidden" name="active" value={String(!s.active)}/><button className="secondary">{s.active ? "Deactivate" : "Activate"}</button></form></td></tr>)}</tbody></table></div></section>
  </main>;
}
