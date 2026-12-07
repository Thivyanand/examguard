import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireUser();
  const body = await request.json().catch(() => null);
  if (!body || typeof body.questionId !== "string" || typeof body.response !== "string") return NextResponse.json({ error: "Invalid answer." }, { status: 400 });
  const { data, error } = await supabase.rpc("save_attempt_answer", { p_attempt_id: id, p_question_id: body.questionId, p_response: body.response });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  if (data === false) return NextResponse.json({ saved: false, submitted: true });
  return NextResponse.json({ saved: true });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireUser();
  const body = await request.json().catch(() => ({}));
  const kind = String(body.kind ?? "");
  const allowed = ["tab_hidden", "window_blur", "fullscreen_exit", "copy_attempt", "paste_attempt", "context_menu"];
  if (!allowed.includes(kind)) return NextResponse.json({ error: "Unknown event." }, { status: 400 });
  const { data, error } = await supabase.rpc("record_attempt_violation", { p_attempt_id: id, p_event: kind });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  const result = Array.isArray(data) ? data[0] : data;
  return NextResponse.json({ recorded: true, count: result?.event_count ?? 0, flagged: result?.flagged ?? false });
}
