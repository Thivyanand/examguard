export type StudentAccountActionState = { error: string | null; success: string | null };

export const emptyStudentAccountActionState: StudentAccountActionState = { error: null, success: null };

export function isDuplicateAuthEmailError(error: { code?: string; message?: string }): boolean {
  const code = error.code?.toLowerCase() ?? "";
  const message = error.message?.toLowerCase() ?? "";
  return code === "email_exists" || code === "user_already_exists" ||
    message.includes("already been registered") || message.includes("already registered") ||
    message.includes("already exists");
}
