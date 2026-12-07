import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile } = await requireUser();
  if (profile.role !== "student") return NextResponse.json({ error: "Student account required." }, { status: 403 });
  const { data, error } = await supabase.rpc("start_exam_attempt", { p_exam_id: id });
  if (error || !data) return NextResponse.json({ error: error?.message ?? "Could not start exam." }, { status: 409 });
  return NextResponse.json({ started: true });
}
