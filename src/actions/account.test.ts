import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), update: vi.fn() },
  passwordResetToken: { findUnique: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resend", () => ({ sendEmailViaResend: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => ({ user: { id: "u1", sessionVersion: 0 } })) }));

import { changeMyPassword, resetPasswordWithToken } from "./account";

beforeEach(() => {
  vi.clearAllMocks();
  db.user.findUnique.mockResolvedValue({ id: "u1", active: true, sessionVersion: 0, passwordHash: bcrypt.hashSync("Atual1234", 4) });
});

describe("avisos de senha voltam como valor (o Next esconde o texto da exceção)", () => {
  it("senha atual errada não grava nada", async () => {
    expect(await changeMyPassword("errada", "Nova12345")).toEqual({ success: false, error: "Senha atual incorreta." });
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it("senha nova fraca", async () => {
    expect(await changeMyPassword("Atual1234", "abcdefgh")).toMatchObject({ success: false, error: expect.stringMatching(/número/) });
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it("troca com a senha certa", async () => {
    expect(await changeMyPassword("Atual1234", "Nova12345")).toEqual({ success: true });
    expect(db.user.update).toHaveBeenCalledTimes(1);
  });
  it("link de redefinição inválido", async () => {
    db.passwordResetToken.findUnique.mockResolvedValue(null);
    expect(await resetPasswordWithToken("x", "Nova12345")).toEqual({ success: false, error: "Link inválido ou já usado. Peça outro." });
  });
});
