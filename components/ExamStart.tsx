"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ExamStart({ exam }: { exam: { id: string; title: string; duration_minutes: number } }) {
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  async function start() {
    if (!confirmed) { setError("Confirm that you are ready before starting."); return; }
    setBusy(true); setError("");
    const response = await fetch(`/api/exam/${exam.id}/start`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { setError(data.error ?? "Could not start exam."); setBusy(false); return; }
    try { await document.documentElement.requestFullscreen(); } catch { /* Fullscreen is optional and browser-controlled. */ }
    router.refresh();
  }
  return <main className="page"><header className="topbar"><div><p className="eyebrow">EXAM INSTRUCTIONS</p><h1>{exam.title}</h1></div></header><section className="panel"><h2>Before you start</h2><ul><li>This exam has exactly 20 questions.</li><li>You have {exam.duration_minutes} minutes from the moment the server starts your attempt.</li><li>Your answers save automatically. If you reconnect, return to this exam to resume.</li><li>Submitting ends your attempt. When time expires, the server will close it automatically on the next submission or save request.</li><li>Browser integrity events may be recorded for human review. They do not automatically disqualify you.</li></ul><label className="option"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/><span>I have read the instructions and am ready to begin.</span></label>{error && <p className="error">{error}</p>}<button disabled={busy || !confirmed} onClick={start}>{busy ? "Starting…" : "Start exam"}</button></section></main>;
}
