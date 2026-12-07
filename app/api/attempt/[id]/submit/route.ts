import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("submit_exam_attempt", { p_attempt_id: id });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (!data) return NextResponse.json({ error: "Unable to submit attempt." }, { status: 400 });
  return NextResponse.json({ submitted: true });
}
