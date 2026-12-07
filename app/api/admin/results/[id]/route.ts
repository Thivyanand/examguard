import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function csv(value: unknown) {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin();
  const supabase = createAdminClient();
  const [{ data: exam }, { data: attempts }] = await Promise.all([
    supabase.from("exams").select("id,title,results_released").eq("id", id).single(),
    supabase.from("attempts").select("student_id,status,score,manual_score,submitted_at,profiles(full_name)").eq("exam_id", id).eq("status", "submitted")
  ]);
  if (!exam) return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  if (!exam.results_released) return NextResponse.json({ error: "Release results before exporting." }, { status: 409 });
  const rows = [["Student", "Student ID", "Status", "Objective marks", "Manual marks", "Total", "Submitted at"], ...(attempts ?? []).map(a => {
    const student = Array.isArray(a.profiles) ? a.profiles[0] : a.profiles;
    return [student?.full_name ?? "", a.student_id, a.status, a.score ?? 0, a.manual_score ?? "Pending", a.manual_score == null ? "Pending" : Number(a.score ?? 0) + Number(a.manual_score), a.submitted_at];
  })];
  const content = rows.map(row => row.map(csv).join(",")).join("\r\n");
  return new NextResponse(content, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="examguard-${exam.id}-results.csv"` } });
}
