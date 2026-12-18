import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { auditLog: { create } } }));

import { recordAudit } from "./audit-server";

const base = { clinicId: "c1", userId: "u1", action: "fin.bem.remover", entity: "FinBem", entityId: "b1" };

beforeEach(() => vi.clearAllMocks());

describe("recordAudit", () => {
  it("evento sem antes nem depois (remoção, desfazer) fica registrado", async () => {
    await recordAudit({ ...base, before: null, after: null });
    expect(create).toHaveBeenCalledWith({ data: { ...base, changes: {} } });
  });

  it("alteração que não mudou nada não grava", async () => {
    await recordAudit({ ...base, before: { ativo: true }, after: { ativo: true } });
    expect(create).not.toHaveBeenCalled();
  });

  it("alteração grava só o que mudou", async () => {
    await recordAudit({ ...base, before: { ativo: true, nome: "a" }, after: { ativo: false, nome: "a" } });
    expect(create.mock.calls[0][0].data.changes).toEqual({ ativo: { from: true, to: false } });
  });
});
