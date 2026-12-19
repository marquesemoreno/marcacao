import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: {
    conversation: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    user: { findUnique: vi.fn() },
    message: { create: vi.fn(), groupBy: vi.fn() },
  },
  toChatContact: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/session", () => ({ requireClinicSession: vi.fn(async () => ({ clinicId: "c1", userId: "u1" })) }));
vi.mock("@/lib/chat-crm-adapters", () => ({ toChatContact: m.toChatContact }));
vi.mock("@/lib/supabase-server", () => ({ notifyInboxRealtime: vi.fn(async () => {}) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { claimConversation, claimNextUnassigned } from "./inbox";

const conv = (id: string, over: object = {}) => ({ id, clinicId: "c1", assignedUserId: null, assignedUser: null, ...over });
const waiting = (id: string, min: number, queueState = "SEM_DONO") => ({ id, queueState, pinned: false, sla: { shouldDisplay: true, realWaitingMinutes: min } });
/** Fila sem dono, na ordem em que o banco devolve. */
function queue(rows: ReturnType<typeof waiting>[]) {
  m.prisma.conversation.findMany.mockResolvedValue(rows.map((r) => conv(r.id)));
  m.toChatContact.mockImplementation((c: { id: string }) => rows.find((r) => r.id === c.id));
}

beforeEach(() => {
  vi.resetAllMocks();
  m.prisma.conversation.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => conv(where.id));
  m.prisma.conversation.updateMany.mockResolvedValue({ count: 1 });
  m.prisma.conversation.count.mockResolvedValue(0);
  m.prisma.user.findUnique.mockResolvedValue({ name: "Ana", role: "CLINIC", maxConcurrentChats: 5 });
  m.prisma.message.groupBy.mockResolvedValue([]);
});

describe("claimConversation", () => {
  it("só grava se o dono ainda for o que foi lido", async () => {
    expect(await claimConversation("a")).toEqual({ success: true });
    expect(m.prisma.conversation.updateMany.mock.calls[0][0].where).toEqual({ id: "a", clinicId: "c1", assignedUserId: null });
  });

  it("perdeu a corrida: avisa e não registra a nota de atendimento assumido", async () => {
    m.prisma.conversation.updateMany.mockResolvedValue({ count: 0 });
    expect(await claimConversation("a")).toMatchObject({ success: false, taken: true });
    expect(m.prisma.message.create).not.toHaveBeenCalled();
  });

  it("recusa conversa de outra clínica", async () => {
    m.prisma.conversation.findUnique.mockResolvedValue(conv("a", { clinicId: "c2" }));
    expect((await claimConversation("a")).success).toBe(false);
    expect(m.prisma.conversation.updateMany).not.toHaveBeenCalled();
  });
});

describe("claimNextUnassigned", () => {
  it("pega quem espera há mais tempo, só da clínica do login", async () => {
    queue([waiting("nova", 5), waiting("antiga", 90)]);
    expect(await claimNextUnassigned()).toEqual({ success: true, conversationId: "antiga" });
    expect(m.prisma.conversation.findMany.mock.calls[0][0].where).toMatchObject({ clinicId: "c1", assignedUserId: null, archivedAt: null });
  });

  it("colega pegou antes: passa para a seguinte", async () => {
    queue([waiting("a", 90), waiting("b", 5)]);
    m.prisma.conversation.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await claimNextUnassigned()).toEqual({ success: true, conversationId: "b" });
  });

  it("pula conversa com a IA ou que já foi respondida", async () => {
    queue([waiting("ia", 90, "IA_ATENDENDO"), waiting("respondida", 80, "AGUARDANDO_PACIENTE")]);
    expect((await claimNextUnassigned()).success).toBe(false);
    expect(m.prisma.conversation.updateMany).not.toHaveBeenCalled();
  });
});
