"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { validateAndTotalGrades } from "@/lib/exam/grading";
import { isDuplicateAuthEmailError, type StudentAccountActionState } from "@/lib/student-account";

const examSchema = z.object({
  title: z.string().min(3).max(120),
  duration: z.coerce.number().int().min(1).max(240),
  opensAt: z.string().optional(),
  closesAt: z.string().optional()
});

export async function createStudent(_previousState: StudentAccountActionState, formData: FormData): Promise<StudentAccountActionState> {
  // Keep this check before constructing or invoking the privileged Auth admin client.
  await requireAdmin();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const fullName = String(formData.get("fullName") ?? "").trim();
  if (!email || password.length < 10 || fullName.length < 2) return { error: "Enter a name, valid email, and password of at least 10 characters.", success: null };
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
  if (error) {
    if (isDuplicateAuthEmailError(error)) return { error: "An account with this email already exists. Use a different email address.", success: null };
    return { error: "The student account could not be created. Please try again or contact support.", success: null };
  }
  if (!data.user) return { error: "The student account could not be created. Please try again.", success: null };
  // handle_new_user() in the schema creates the student profile as SECURITY DEFINER.
  // Do not issue a second service-role write to profiles: it is redundant and can fail
  // when service_role has no table grant, despite bypassing RLS.
  revalidatePath("/admin");
  return { error: null, success: `Student account created for ${email}.` };
}

export async function createExam(formData: FormData) {
  const { user, supabase } = await requireAdmin();
  const parsed = examSchema.safeParse({
    title: formData.get("title"),
    duration: formData.get("duration"),
    opensAt: formData.get("opensAt") || undefined,
    closesAt: formData.get("closesAt") || undefined
  });
  if (!parsed.success) throw new Error("Check the exam title and duration.");
  const { error } = await supabase.from("exams").insert({
    title: parsed.data.title,
    duration_minutes: parsed.data.duration,
    opens_at: parsed.data.opensAt || null,
    closes_at: parsed.data.closesAt || null,
    created_by: user.id
  });
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function updateExam(formData: FormData) {
  const { supabase } = await requireAdmin();
  const examId = String(formData.get("examId") ?? "");
  const parsed = examSchema.safeParse({
    title: formData.get("title"), duration: formData.get("duration"),
    opensAt: formData.get("opensAt") || undefined, closesAt: formData.get("closesAt") || undefined
  });
  if (!examId || !parsed.success) throw new Error("Check the exam title, duration, and schedule.");
  const openDate = parsed.data.opensAt ? new Date(parsed.data.opensAt) : null;
  const closeDate = parsed.data.closesAt ? new Date(parsed.data.closesAt) : null;
  if ((openDate && !Number.isFinite(openDate.getTime())) || (closeDate && !Number.isFinite(closeDate.getTime()))) throw new Error("Enter valid schedule dates.");
  const opensAt = openDate?.toISOString() ?? null;
  const closesAt = closeDate?.toISOString() ?? null;
  if (opensAt && closesAt && new Date(closesAt) <= new Date(opensAt)) throw new Error("The closing time must be after the opening time.");
  const { error } = await supabase.from("exams").update({ title: parsed.data.title, duration_minutes: parsed.data.duration, opens_at: opensAt, closes_at: closesAt }).eq("id", examId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin"); revalidatePath("/student");
}

export async function createQuestion(formData: FormData) {
  const { supabase } = await requireAdmin();
  const examId = String(formData.get("examId") ?? "");
  const prompt = String(formData.get("prompt") ?? "").trim();
  const type = String(formData.get("type") ?? "");
  const points = Number(formData.get("points") ?? 1);
  const optionsRaw = String(formData.get("options") ?? "");
  const answerKey = String(formData.get("answerKey") ?? "").trim();
  if (!examId || prompt.length < 5 || !["mcq", "true_false", "short_answer"].includes(type) || !Number.isInteger(points) || points < 1 || points > 20) throw new Error("Invalid question details.");
  const options = type === "mcq" ? optionsRaw.split("\n").map(x => x.trim()).filter(Boolean) : type === "true_false" ? ["True", "False"] : [];
  if (type === "mcq" && options.length < 2) throw new Error("MCQ needs at least two options.");
  if (type !== "short_answer" && (!answerKey || (type === "mcq" && !options.includes(answerKey)) || (type === "true_false" && !["True", "False"].includes(answerKey)))) throw new Error("Provide a valid correct answer.");
  const { data: exam } = await supabase.from("exams").select("status").eq("id", examId).single();
  if (!exam || exam.status !== "draft") throw new Error("Questions can only be changed while the exam is a draft.");
  const { data: last } = await supabase.from("questions").select("position").eq("exam_id", examId).order("position", { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from("questions").insert({
    exam_id: examId, prompt, question_type: type, options, answer_key: type === "short_answer" ? null : answerKey,
    points, position: (last?.position ?? 0) + 1
  });
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function updateQuestion(formData: FormData) {
  const { supabase } = await requireAdmin();
  const questionId = String(formData.get("questionId") ?? "");
  const prompt = String(formData.get("prompt") ?? "").trim();
  const points = Number(formData.get("points"));
  const type = String(formData.get("type") ?? "");
  const optionsRaw = String(formData.get("options") ?? "");
  const answerKey = String(formData.get("answerKey") ?? "").trim();
  if (!questionId || prompt.length < 5 || !Number.isInteger(points) || points < 1 || points > 20 || !["mcq", "true_false", "short_answer"].includes(type)) throw new Error("Invalid question details.");
  const options = type === "mcq" ? optionsRaw.split("\n").map(x => x.trim()).filter(Boolean) : type === "true_false" ? ["True", "False"] : [];
  if (type === "mcq" && (options.length < 2 || !options.includes(answerKey))) throw new Error("Choose at least two options and a correct option.");
  if (type === "true_false" && !["True", "False"].includes(answerKey)) throw new Error("Choose True or False as the correct answer.");
  const { data: question } = await supabase.from("questions").select("exam_id").eq("id", questionId).single();
  if (!question) throw new Error("Question not found.");
  const { data: exam } = await supabase.from("exams").select("status").eq("id", question.exam_id).single();
  const { count } = await supabase.from("attempts").select("id", { count: "exact", head: true }).eq("exam_id", question.exam_id);
  if (exam?.status !== "draft" || (count ?? 0) > 0) throw new Error("Questions cannot be edited after publishing or an attempt.");
  const { error } = await supabase.from("questions").update({ prompt, points, question_type: type, options, answer_key: type === "short_answer" ? null : answerKey }).eq("id", questionId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function deleteQuestion(formData: FormData) {
  const { supabase } = await requireAdmin();
  const questionId = String(formData.get("questionId") ?? "");
  const { data: question } = await supabase.from("questions").select("exam_id").eq("id", questionId).single();
  if (!question) throw new Error("Question not found.");
  const [{ data: exam }, { count }] = await Promise.all([
    supabase.from("exams").select("status").eq("id", question.exam_id).single(),
    supabase.from("attempts").select("id", { count: "exact", head: true }).eq("exam_id", question.exam_id)
  ]);
  if (exam?.status !== "draft" || (count ?? 0) > 0) throw new Error("Questions cannot be removed after publishing or an attempt.");
  const { error } = await supabase.from("questions").delete().eq("id", questionId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function moveQuestion(formData: FormData) {
  const { supabase } = await requireAdmin();
  const questionId = String(formData.get("questionId") ?? "");
  const direction = String(formData.get("direction") ?? "");
  if (!questionId || !["up", "down"].includes(direction)) throw new Error("Invalid move.");
  const { error } = await supabase.rpc("move_exam_question", { p_question_id: questionId, p_direction: direction });
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function releaseResults(formData: FormData) {
  const { supabase } = await requireAdmin();
  const examId = String(formData.get("examId") ?? "");
  const { error } = await supabase.from("exams").update({ results_released: true }).eq("id", examId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
  revalidatePath("/student");
}

export async function setExamStatus(formData: FormData) {
  const { supabase } = await requireAdmin();
  const examId = String(formData.get("examId") ?? "");
  const action = String(formData.get("status") ?? "");
  if (action === "published") {
    const { error } = await supabase.rpc("publish_exam", { p_exam_id: examId });
    if (error) throw new Error(error.message);
  } else if (["closed", "archived", "draft"].includes(action)) {
    const { error } = await supabase.from("exams").update({ status: action }).eq("id", examId);
    if (error) throw new Error(error.message);
  } else throw new Error("Invalid exam status.");
  revalidatePath("/admin"); revalidatePath("/student");
}

export async function assignStudents(formData: FormData) {
  const { supabase } = await requireAdmin();
  const examId = String(formData.get("examId") ?? "");
  const studentIds = formData.getAll("studentIds").map(String);
  if (!examId || studentIds.some(id => !/^[0-9a-f-]{36}$/i.test(id))) throw new Error("Invalid assignment selection.");
  const { error } = await supabase.rpc("set_exam_assignments", { p_exam_id: examId, p_student_ids: studentIds });
  if (error) throw new Error(error.message);
  revalidatePath("/admin"); revalidatePath("/student");
}

export async function setStudentActive(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("studentId") ?? "");
  const active = String(formData.get("active")) === "true";
  const { error } = await supabase.from("profiles").update({ active }).eq("id", id).eq("role", "student");
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function updateStudent(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("studentId") ?? "");
  const fullName = String(formData.get("fullName") ?? "").trim();
  if (!id || fullName.length < 2 || fullName.length > 120) throw new Error("Enter a valid student name.");
  const { error } = await supabase.from("profiles").update({ full_name: fullName }).eq("id", id).eq("role", "student");
  if (error) throw new Error(error.message);
  revalidatePath("/admin"); revalidatePath("/student");
}

export async function gradeAttempt(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const attemptId = String(formData.get("attemptId") ?? "");
  const feedback = String(formData.get("feedback") ?? "").slice(0, 3000);
  const answerIds = formData.getAll("answerId").map(String);
  const scores = formData.getAll("points").map(Number);
  const gradeFeedback = formData.getAll("answerFeedback").map(String);
  const { data: attempt } = await supabase.from("attempts").select("exam_id,status").eq("id", attemptId).single();
  if (!attempt || attempt.status !== "submitted") throw new Error("Only submitted attempts can be graded.");
  const { data: questions } = await supabase.from("questions").select("id,points,question_type").eq("exam_id", attempt.exam_id);
  const maxById = new Map((questions ?? []).filter(q => q.question_type === "short_answer").map(q => [q.id, q.points]));
  const { data: answers } = await supabase.from("answers").select("id,question_id").eq("attempt_id", attemptId);
  const expected = new Map((answers ?? []).filter(a => maxById.has(a.question_id)).map(a => [a.id, maxById.get(a.question_id)!]));
  const manualScore = validateAndTotalGrades(expected, answerIds.map((answerId, i) => ({ answerId, points: scores[i] })));
  const gradeRows = answerIds.map((answer_id, i) => ({ answer_id, awarded_points: scores[i], feedback: gradeFeedback[i] ?? "", graded_by: user.id, graded_at: new Date().toISOString() }));
  if (gradeRows.length) {
    const { error } = await supabase.from("answer_grades").upsert(gradeRows);
    if (error) throw new Error(error.message);
  }
  const { error } = await supabase.from("attempts").update({ manual_score: manualScore, graded_by: user.id, graded_at: new Date().toISOString(), grading_feedback: feedback }).eq("id", attemptId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin"); revalidatePath(`/admin/attempt/${attemptId}`); revalidatePath("/student");
}

export async function signOut() {
  const supabase = await import("@/lib/supabase/server").then(m => m.createClient());
  await supabase.auth.signOut();
  redirect("/");
}
