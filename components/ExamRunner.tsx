"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Question = { id: string; prompt: string; question_type: "mcq" | "true_false" | "short_answer"; options: string[]; points: number; position: number };
type Props = { exam: { id: string; title: string; duration_minutes: number }; attempt: { id: string; deadline_at: string; violation_count: number }; questions: Question[]; initialAnswers: { question_id: string; response_text: string }[] };

export default function ExamRunner({ exam, attempt, questions, initialAnswers }: Props) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(initialAnswers.map(a => [a.question_id, a.response_text])));
  const [index, setIndex] = useState(0);
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.floor((new Date(attempt.deadline_at).getTime() - Date.now()) / 1000)));
  const [violations, setViolations] = useState(attempt.violation_count);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const lastEventAt = useRef<Record<string, number>>({});
  const current = questions[index];

  const submit = useCallback(async () => {
    if (submitting) return;
    if (seconds > 0 && !window.confirm("Submit your exam now? You cannot change answers after submission.")) return;
    setSubmitting(true);
    const response = await fetch(`/api/attempt/${attempt.id}/submit`, { method: "POST" });
    if (response.ok) router.push("/student");
    else { setMessage("Submission failed. Please retry; your saved answers remain on the server."); setSubmitting(false); }
  }, [attempt.id, router, seconds, submitting]);

  const record = useCallback(async (kind: string) => {
    const now = Date.now();
    if (now - (lastEventAt.current[kind] ?? 0) < 1500) return;
    lastEventAt.current[kind] = now;
    const response = await fetch(`/api/attempt/${attempt.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind }) });
    if (response.ok) {
      const data = await response.json();
      setViolations(data.count);
      setMessage(data.flagged ? "This attempt has been flagged for administrator review. You may continue." : `Integrity event recorded (${data.count}/3).`);
    }
  }, [attempt.id]);

  const saveAnswer = useCallback(async (questionId: string, response: string) => {
    setSaving(true);
    const result = await fetch(`/api/attempt/${attempt.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questionId, response }) });
    setSaving(false);
    if (!result.ok) setMessage("Answer could not be saved. Check your connection.");
    else if ((await result.json()).submitted) router.push("/student");
  }, [attempt.id, router]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.floor((new Date(attempt.deadline_at).getTime() - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining <= 0) void submit();
    }, 1000);
    const visibility = () => { if (document.hidden) void record("tab_hidden"); };
    const blur = () => void record("window_blur");
    const copy = () => void record("copy_attempt");
    const paste = () => void record("paste_attempt");
    const context = () => void record("context_menu");
    const fs = () => { if (!document.fullscreenElement) { setFullscreen(false); void record("fullscreen_exit"); } else setFullscreen(true); };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("blur", blur);
    document.addEventListener("copy", copy);
    document.addEventListener("paste", paste);
    document.addEventListener("contextmenu", context);
    document.addEventListener("fullscreenchange", fs);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("blur", blur);
      document.removeEventListener("copy", copy);
      document.removeEventListener("paste", paste);
      document.removeEventListener("contextmenu", context);
      document.removeEventListener("fullscreenchange", fs);
    };
  }, [attempt.deadline_at, record, submit]);

  async function enterFullscreen() {
    try { await document.documentElement.requestFullscreen(); setFullscreen(true); }
    catch { setMessage("Fullscreen could not be enabled. Please allow it in your browser."); }
  }

  function updateAnswer(value: string) {
    if (!current) return;
    setAnswers(prev => ({ ...prev, [current.id]: value }));
    void saveAnswer(current.id, value);
  }

  const timeLabel = useMemo(() => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`, [seconds]);
  if (!questions.length) return <main className="page"><section className="panel"><h1>{exam.title}</h1><p>No questions have been added. Contact your administrator.</p></section></main>;

  return <main className="exam-shell">
    <header className="exam-header"><div><p className="eyebrow">EXAM IN PROGRESS</p><h1>{exam.title}</h1></div><div className="timer"><span>TIME LEFT</span><strong>{timeLabel}</strong></div></header>
    {!fullscreen && <div className="notice"><strong>Before you begin</strong><p>Enter fullscreen for the best exam experience. Browser monitoring cannot block operating-system shortcuts or other devices.</p><button className="secondary" onClick={enterFullscreen}>Enter fullscreen</button></div>}
    <div className="exam-layout">
      <section className="panel question-panel"><div className="question-meta"><span>Question {index + 1} of {questions.length}</span><span>{current.points} point(s)</span></div><h2>{current.prompt}</h2>
        {current.question_type === "mcq" || current.question_type === "true_false" ? <div className="options">
          {(current.options ?? []).map(option => <label className={`option ${answers[current.id] === option ? "selected" : ""}`} key={option}><input type="radio" name={current.id} checked={answers[current.id] === option} onChange={() => updateAnswer(option)} /><span>{option}</span></label>)}
        </div> : <label className="short-answer">Your answer<textarea rows={5} maxLength={3000} value={answers[current.id] ?? ""} onChange={e => updateAnswer(e.target.value)} placeholder="Type your answer here…" /></label>}
        <div className="question-nav"><button className="secondary" disabled={index === 0} onClick={() => setIndex(i => i - 1)}>Previous</button><span className="tiny muted">{saving ? "Saving…" : "Autosaved"}</span>{index < questions.length - 1 ? <button onClick={() => setIndex(i => i + 1)}>Next</button> : <button onClick={() => void submit()} disabled={submitting}>{submitting ? "Submitting…" : "Submit exam"}</button>}</div>
      </section>
      <aside className="panel question-list"><h3>Questions</h3><div className="number-grid">{questions.map((q, i) => <button key={q.id} className={`number ${i === index ? "active" : ""} ${answers[q.id]?.trim() ? "answered" : ""}`} onClick={() => setIndex(i)}>{i + 1}</button>)}</div><p className="tiny muted">{Object.values(answers).filter(v => v.trim()).length} answered · {questions.length - Object.values(answers).filter(v => v.trim()).length} unanswered</p><div className="integrity"><strong>Integrity monitor</strong><p>{violations}/3 events recorded</p><p className="tiny muted">At 3 events your attempt is flagged for admin review. This is not automatic disqualification.</p></div></aside>
    </div>
    {message && <p className="toast">{message}</p>}
  </main>;
}
