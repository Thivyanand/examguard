import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import ExamRunner from "@/components/ExamRunner";
import { createAdminClient } from "@/lib/supabase/admin";
import ExamStart from "@/components/ExamStart";

export default async function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile } = await requireUser();
  const { data: exam } = await supabase.from("exams").select("id,title,duration_minutes,opens_at,closes_at,status").eq("id", id).single();
  if (!exam) notFound();
  const now = Date.now();
  if (exam.status !== "published" || (exam.opens_at && new Date(exam.opens_at).getTime() > now) || (exam.closes_at && new Date(exam.closes_at).getTime() < now)) redirect("/student");
  const { data: attempt } = await supabase.from("attempts").select("id,started_at,deadline_at,status,violation_count").eq("exam_id", id).eq("student_id", profile.id).maybeSingle();
  if (!attempt) return <ExamStart exam={exam} />;
  if (attempt.status === "submitted") redirect("/student");
  // Fetch through the server-only service client, selecting only student-safe fields.
  // The service-role key is never sent to the browser.
  const admin = createAdminClient();
  const { data: sourceQuestions } = await admin.from("questions")
    .select("id,prompt,question_type,options,points,position")
    .eq("exam_id", id).order("position");
  const { data: answers } = await supabase.from("answers").select("question_id,response_text").eq("attempt_id", attempt.id);
  // Stable per-attempt ordering, so refresh/reconnect preserves the displayed order.
  const orderKey = (value: string) => [...value].reduce((n, c) => ((n * 33) ^ c.charCodeAt(0)) >>> 0, 5381);
  const questions = (sourceQuestions ?? []).map(q => ({ ...q, options: [...(q.options ?? [])].sort((a, b) => orderKey(`${attempt!.id}:${q.id}:${a}`) - orderKey(`${attempt!.id}:${q.id}:${b}`)) })).sort((a, b) => orderKey(`${attempt!.id}:${a.id}`) - orderKey(`${attempt!.id}:${b.id}`));
  return <ExamRunner exam={exam} attempt={attempt} questions={questions ?? []} initialAnswers={answers ?? []} />;
}
