import { describe, it, expect } from "vitest";
import { computeAiQuality, escalationReasonLabel, type AiQualityAction, type HumanTouch } from "./ai-quality";

const T0 = new Date("2026-11-10T12:00:00Z");
const h = (hours: number) => new Date(T0.getTime() + hours * 3_600_000);
const NOW = h(24 * 30);

let seq = 0;
const act = (over: Partial<AiQualityAction>): AiQualityAction => ({
  kind: "AI_REPLIED",
  summary: "qual o horário de vocês?",
  conversationId: `c${++seq}`,
  createdAt: T0,
  ...over,
});
const touch = (conversationId: string, at: Date): HumanTouch => ({ conversationId, createdAt: at });

describe("computeAiQuality — respostas da IA", () => {
  it("resposta sem a equipe entrar em 24 h conta como resolvida sozinha", () => {
    const q = computeAiQuality([act({ conversationId: "a" }), act({ conversationId: "b" })], [touch("b", h(3))], { now: NOW });
    expect(q.replies).toMatchObject({ total: 2, judged: 2, withoutTeam: 1, rate: 0.5 });
  });

  it("equipe que entra depois de 24 h não pesa contra a IA", () => {
    const q = computeAiQuality([act({ conversationId: "a" })], [touch("a", h(30))], { now: NOW });
    expect(q.replies.withoutTeam).toBe(1);
  });

  it("mensagem da equipe ANTES da ação não conta", () => {
    const q = computeAiQuality([act({ conversationId: "a", createdAt: h(5) })], [touch("a", h(1))], { now: NOW });
    expect(q.replies.withoutTeam).toBe(1);
  });

  it("toque humano de outra conversa não conta", () => {
    const q = computeAiQuality([act({ conversationId: "a" })], [touch("zzz", h(1))], { now: NOW });
    expect(q.replies.rate).toBe(1);
  });

  it("ação cujas 24 h ainda não fecharam fica fora da taxa (ainda não dá pra julgar)", () => {
    const now = h(10);
    const q = computeAiQuality([act({ conversationId: "a" }), act({ conversationId: "b", createdAt: h(-48) })], [], { now });
    expect(q.replies).toMatchObject({ total: 2, judged: 1, withoutTeam: 1, rate: 1 });
  });

  it("…mas se a equipe já entrou, já dá pra julgar mesmo antes das 24 h", () => {
    const q = computeAiQuality([act({ conversationId: "a" })], [touch("a", h(2))], { now: h(5) });
    expect(q.replies).toMatchObject({ judged: 1, withoutTeam: 0, rate: 0 });
  });

  it("conta respostas reescritas pela trava clínica", () => {
    const q = computeAiQuality(
      [act({ summary: "tomo qual remédio? (reescrita: a 1ª resposta tinha indicação de remédio)" }), act({})],
      [],
      { now: NOW }
    );
    expect(q.replies.rewritten).toBe(1);
  });

  it("sem nenhuma resposta, a taxa é null (não 0%)", () => {
    expect(computeAiQuality([], [], { now: NOW }).replies.rate).toBeNull();
  });
});

describe("computeAiQuality — decisões sobre consultas", () => {
  it("confirmação sem a equipe entrar conta como certa; remarcação só é contada (a recepção sempre entra)", () => {
    const q = computeAiQuality(
      [
        act({ kind: "APPT_CONFIRMED", conversationId: "a" }),
        act({ kind: "APPT_CONFIRMED", conversationId: "b" }),
        act({ kind: "APPT_RESCHEDULE", conversationId: "c" }),
        act({ kind: "APPT_CANCELLED", conversationId: "d" }),
      ],
      [touch("b", h(1)), touch("c", h(1))],
      { now: NOW }
    );
    expect(q.confirmations).toMatchObject({ total: 2, judged: 2, withoutTeam: 1, rate: 0.5 });
    expect(q.reschedules).toBe(1);
    expect(q.cancellations).toBe(1);
  });
});

describe("computeAiQuality — passagens para a equipe", () => {
  it("taxa = passagens ÷ (respostas + passagens) e motivos agrupados, mais frequente primeiro", () => {
    const q = computeAiQuality(
      [
        act({}),
        act({}),
        act({ kind: "AI_ESCALATED", summary: "Pedido explícito de atendente humano" }),
        act({ kind: "AI_ESCALATED", summary: "Resposta da IA barrada: diagnóstico" }),
        act({ kind: "AI_ESCALATED", summary: "Resposta da IA barrada: remédio" }),
        act({ kind: "AI_ESCALATED", summary: "Cancelamento para revisão da recepção: não vou" }),
      ],
      [],
      { now: NOW }
    );
    expect(q.escalations.total).toBe(4);
    // 3 passagens do atendimento ÷ (2 respostas + 3); o cancelamento para revisão fica fora da taxa
    expect(q.escalations.rate).toBeCloseTo(3 / 5);
    expect(q.escalations.reasons[0]).toEqual({ label: "Trava clínica barrou a resposta", count: 2 });
    expect(q.escalations.reasons).toHaveLength(3);
  });

  it("taxa de passagem não conta cancelamento para revisão (não é atendimento da IA)", () => {
    const q = computeAiQuality(
      [act({}), act({ kind: "AI_ESCALATED", summary: "Cancelamento para revisão da recepção: não vou" })],
      [],
      { now: NOW }
    );
    expect(q.escalations.rate).toBe(0);
  });

  it("mostra no máximo 5 motivos", () => {
    const reasons = ["a", "b", "c", "d", "e", "f"].map((r) => act({ kind: "AI_ESCALATED", summary: `Motivo ${r}` }));
    expect(computeAiQuality(reasons, [], { now: NOW }).escalations.reasons).toHaveLength(5);
  });
});

describe("escalationReasonLabel", () => {
  it("agrupa os textos variáveis em rótulos fixos", () => {
    expect(escalationReasonLabel("Resposta da IA barrada: diagnóstico")).toBe("Trava clínica barrou a resposta");
    expect(escalationReasonLabel("Cancelamento para revisão da recepção: não posso ir")).toBe("Pedido de cancelamento");
    expect(escalationReasonLabel("Lara (campanha “Novembro Azul”) passou para a recepção: INTERESSE")).toBe("Lara (campanhas)");
    expect(escalationReasonLabel("Falha ao gerar resposta da IA")).toBe("Falha ao gerar resposta da IA");
    expect(escalationReasonLabel("Sinal de urgência/emergência")).toBe("Sinal de urgência/emergência");
  });

  it("nunca devolve a mensagem do paciente (corta o que vem depois de ':')", () => {
    expect(escalationReasonLabel("Algo novo: texto do paciente com dado pessoal")).toBe("Algo novo");
  });
});

describe("computeAiQuality — semana a semana", () => {
  it("agrupa por semana (segunda-feira, fuso da Bahia), da mais antiga para a mais recente", () => {
    const mon = new Date("2026-11-09T15:00:00Z"); // segunda
    const nextMon = new Date("2026-11-16T15:00:00Z");
    const q = computeAiQuality(
      [
        act({ conversationId: "a", createdAt: nextMon }),
        act({ conversationId: "b", createdAt: mon }),
        act({ conversationId: "c", createdAt: new Date("2026-11-15T20:00:00Z") }), // domingo, mesma semana de "b"
      ],
      [touch("c", new Date("2026-11-15T21:00:00Z"))],
      { now: NOW }
    );
    expect(q.weekly).toEqual([
      { weekStart: "2026-11-09", actions: 2, rate: 0.5 },
      { weekStart: "2026-11-16", actions: 1, rate: 1 },
    ]);
  });

  it("domingo à noite no Brasil (já segunda em UTC) fica na semana do domingo", () => {
    const q = computeAiQuality([act({ createdAt: new Date("2026-11-16T01:30:00Z") })], [], { now: NOW });
    expect(q.weekly[0].weekStart).toBe("2026-11-09");
  });
});
