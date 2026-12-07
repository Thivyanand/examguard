import { beforeEach, describe, expect, it, vi } from "vitest";
import { isDuplicateAuthEmailError } from "@/lib/student-account";

const { requireAdminMock, createAdminClientMock, createUserMock, fromMock } = vi.hoisted(() => ({
  requireAdminMock: vi.fn(),
  createAdminClientMock: vi.fn(),
  createUserMock: vi.fn(),
  fromMock: vi.fn()
}));

vi.mock("@/lib/auth", () => ({ requireAdmin: requireAdminMock }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: createAdminClientMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe("student account creation", () => {
  const formData = () => {
    const form = new FormData();
    form.set("fullName", "Taylor Student");
    form.set("email", "taylor@example.com");
    form.set("password", "a-secure-passphrase");
    return form;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminMock.mockResolvedValue({});
    createAdminClientMock.mockReturnValue({
      auth: { admin: { createUser: createUserMock } },
      from: fromMock
    });
  });

  it("returns a clear validation message for an existing email without changing any profile", async () => {
    createUserMock.mockResolvedValue({ data: { user: null }, error: { code: "email_exists", message: "A user with this email address has already been registered" } });
    const { createStudent } = await import("@/app/actions");
    const result = await createStudent({ error: null, success: null }, formData());
    expect(result).toEqual({ error: "An account with this email already exists. Use a different email address.", success: null });
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("requires admin authorization before initializing privileged account creation", async () => {
    requireAdminMock.mockRejectedValue(new Error("unauthorized"));
    const { createStudent } = await import("@/app/actions");
    await expect(createStudent({ error: null, success: null }, formData())).rejects.toThrow("unauthorized");
    expect(createAdminClientMock).not.toHaveBeenCalled();
    expect(createUserMock).not.toHaveBeenCalled();
  });

  it("uses the auth trigger and does not issue a privileged profiles upsert", async () => {
    createUserMock.mockResolvedValue({ data: { user: { id: "student-id", email: "new@example.com" } }, error: null });
    const { createStudent } = await import("@/app/actions");
    const result = await createStudent({ error: null, success: null }, (() => { const form = formData(); form.set("email", "new@example.com"); return form; })());
    expect(result.success).toContain("new@example.com");
    expect(fromMock).not.toHaveBeenCalled();
  });
});

describe("duplicate Auth email detection", () => {
  it("recognizes Auth error codes and message variants", () => {
    expect(isDuplicateAuthEmailError({ code: "email_exists" })).toBe(true);
    expect(isDuplicateAuthEmailError({ message: "A user with this email address has already been registered" })).toBe(true);
    expect(isDuplicateAuthEmailError({ code: "unexpected_failure", message: "service unavailable" })).toBe(false);
  });
});
