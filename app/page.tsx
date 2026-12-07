"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const supabase = createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) { setError(error?.message ?? "Unable to sign in."); setBusy(false); return; }
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).single();
    router.push(profile?.role === "admin" ? "/admin" : "/student");
    router.refresh();
  }

  return <main className="login-shell">
    <section className="login-card">
      <div className="brand-mark">EG</div>
      <p className="eyebrow">ONLINE ASSESSMENT PLATFORM</p>
      <h1>ExamGuard</h1>
      <p className="muted">Sign in with the account provided by your administrator.</p>
      <form onSubmit={signIn} className="stack">
        <label>Email address<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      <p className="tiny muted">Student accounts are created by an ExamGuard administrator. Public registration is disabled.</p>
    </section>
  </main>;
}
