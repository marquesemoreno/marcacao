import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  db: { message: { findMany: vi.fn() }, aiAttendantConfig: { findUnique: vi.fn() } },
  aiChat: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: m.db }));
vi.mock("@/lib/ai-gateway", () => ({ aiChat: m.aiChat, isAiConfigured: () => true }));
vi.mock("@/lib/ai-privacy-context", () => ({ privacyForConversation: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/clinic-knowledge", () => ({ buildClinicKnowledgeContext: vi.fn().mockResolvedValue("") }));

import { generateReplySuggestions } from "./ai-copilot";

const TEXTOS = ["Nosso valor é barato.", "Posso ver um horário para você.", "Você tem cistite."];
beforeEach(() => {
  vi.clearAllMocks();
  m.db.message.findMany.mockResolvedValue([{ direction: "INBOUND", content: "oi" }]);
  m.aiChat.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ suggestions: TEXTOS }) } }] });
});

describe("sugestões do copiloto", () => {
  it("não sugere texto com termo que a clínica não usa, e avisa a IA quais são", async () => {
    m.db.aiAttendantConfig.findUnique.mockResolvedValue({ instructions: "", bannedTerms: ["barato"] });
    expect(await generateReplySuggestions("c1", "clinic-a", "Vida")).toEqual([TEXTOS[1]]);
    expect(m.aiChat.mock.calls[0][1].messages[0].content).toContain("Nunca use estas palavras, que a clínica não usa: barato.");
  });

  it("sem lista, só a trava clínica filtra", async () => {
    m.db.aiAttendantConfig.findUnique.mockResolvedValue(null);
    expect(await generateReplySuggestions("c1", "clinic-a", "Vida")).toEqual(TEXTOS.slice(0, 2));
    expect(m.aiChat.mock.calls[0][1].messages[0].content).not.toContain("Nunca use estas palavras");
  });
});
