"use client";

import { useActionState } from "react";
import { createStudent } from "@/app/actions";
import { emptyStudentAccountActionState } from "@/lib/student-account";

export default function StudentCreateForm() {
  const [state, action, pending] = useActionState(createStudent, emptyStudentAccountActionState);

  return <form action={action} className="stack">
    <label>Student full name<input name="fullName" required minLength={2} maxLength={120} /></label>
    <label>Email<input name="email" type="email" autoComplete="email" required /></label>
    <label>Temporary password<input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
    {state.error && <p className="error" role="alert">{state.error}</p>}
    {state.success && <p className="success" role="status">{state.success}</p>}
    <button disabled={pending}>{pending ? "Creating account…" : "Create student"}</button>
  </form>;
}
