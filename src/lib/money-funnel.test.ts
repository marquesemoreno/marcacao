import { describe, it, expect } from "vitest";
import { buildMoneyFunnel, type MoneyFunnelInput } from "./money-funnel";

const full: MoneyFunnelInput = {
  ticketCentavos: 25_000,
  marketing: { leads: 100, investimentoCentavos: 200_000 },
  atendimento: { conversas: 200, atendidas: 180, comDesfecho: 120, agendaram: 60, perdidos: 40, semDesfecho: 80 },
  agenda: { agendados: 150, confirmados: 120, presentes: 110, faltas: 12 },
  consultorio: { consultas: 80, retornos: 20, exames: 10 },
  financeiro: { faturadoCentavos: 5_000_000, notasCentavos: 4_500_000, recebidoCentavos: 4_000_000 },
  resultado: { receitaCentavos: 4_000_000, custosCentavos: 1_500_000, despesasCentavos: 1_000_000 },
};

const stage = (f: ReturnType<typeof buildMoneyFunnel>, key: string) => f.etapas.find((e) => e.key === key)!;

describe("buildMoneyFunnel", () => {
  it("tem as 6 etapas na ordem do cano", () => {
    expect(buildMoneyFunnel(full).etapas.map((e) => e.key)).toEqual([
      "marketing",
      "atendimento",
      "agenda",
      "consultorio",
      "financeiro",
      "resultado",
    ]);
  });

  it("atendimento: passos com taxa sobre o passo anterior e goteira = (perdidos + sem desfecho) × ticket", () => {
    const e = stage(buildMoneyFunnel(full), "atendimento");
    expect(e.estado).toBe("ok");
    expect(e.passos.map((p) => [p.label, p.valor, p.taxa])).toEqual([
      ["Conversas", 200, null],
      ["Atendidas", 180, 90],
      ["Com desfecho", 120, 66.7],
      ["Agendaram", 60, 50],
    ]);
    expect(e.goteiras).toEqual([
      expect.objectContaining({ key: "conversa_sem_agenda", quantidade: 120, valorCentavos: 3_000_000, estimativa: true }),
    ]);
    expect(e.goteiras[0].conta).toBe("120 × R$ 250,00");
  });

  it("agenda: faltas × ticket", () => {
    const e = stage(buildMoneyFunnel(full), "agenda");
    expect(e.passos.map((p) => p.valor)).toEqual([150, 120, 110]);
    expect(e.goteiras[0]).toMatchObject({ key: "faltas", quantidade: 12, valorCentavos: 300_000, estimativa: true });
  });

  it("financeiro: faturado − recebido, em R$ real (não é estimativa)", () => {
    const e = stage(buildMoneyFunnel(full), "financeiro");
    expect(e.passos.map((p) => p.valor)).toEqual([5_000_000, 4_500_000, 4_000_000]);
    expect(e.goteiras[0]).toMatchObject({ key: "nao_recebido", quantidade: null, valorCentavos: 1_000_000, estimativa: false });
  });

  it("marketing: custo por lead e CTR como ainda não medido", () => {
    const e = stage(buildMoneyFunnel(full), "marketing");
    expect(e.indicadores).toContainEqual({ label: "Custo por lead", valorCentavos: 2_000 });
    expect(e.naoMedido).toContain("Impressões, cliques e CTR dos anúncios");
  });

  it("consultório e glosa aparecem como ainda não medido", () => {
    const f = buildMoneyFunnel(full);
    expect(stage(f, "consultorio").naoMedido.length).toBeGreaterThan(0);
    expect(stage(f, "financeiro").naoMedido).toContain("Glosa dos convênios");
  });

  it("resultado = receita − custos − despesas", () => {
    const e = stage(buildMoneyFunnel(full), "resultado");
    expect(e.indicadores).toContainEqual({ label: "Resultado", valorCentavos: 1_500_000 });
  });

  it("onde agir primeiro: até 3 goteiras com R$, da maior para a menor", () => {
    expect(buildMoneyFunnel(full).ondeAgir.map((g) => [g.key, g.valorCentavos])).toEqual([
      ["conversa_sem_agenda", 3_000_000],
      ["nao_recebido", 1_000_000],
      ["faltas", 300_000],
    ]);
  });

  it("sem ticket: goteira só com contagem, sem R$, e fora do onde agir", () => {
    const f = buildMoneyFunnel({ ...full, ticketCentavos: null });
    expect(stage(f, "agenda").goteiras[0]).toMatchObject({ quantidade: 12, valorCentavos: null, conta: null });
    expect(f.ondeAgir.map((g) => g.key)).toEqual(["nao_recebido"]);
    expect(f.semTicket).toBe(true);
  });

  it("fonte indisponível (null) vira sem_dado sem quebrar as outras etapas", () => {
    const f = buildMoneyFunnel({ ...full, agenda: null, financeiro: null, resultado: null });
    expect(stage(f, "agenda").estado).toBe("sem_dado");
    expect(stage(f, "financeiro").estado).toBe("sem_dado");
    expect(stage(f, "resultado").estado).toBe("sem_dado");
    expect(stage(f, "atendimento").estado).toBe("ok");
    expect(f.ondeAgir.map((g) => g.key)).toEqual(["conversa_sem_agenda"]);
  });

  it("divisão por zero vira null, nunca NaN", () => {
    const f = buildMoneyFunnel({
      ...full,
      marketing: { leads: 0, investimentoCentavos: 0 },
      atendimento: { conversas: 0, atendidas: 0, comDesfecho: 0, agendaram: 0, perdidos: 0, semDesfecho: 0 },
    });
    expect(stage(f, "atendimento").passos.map((p) => p.taxa)).toEqual([null, null, null, null]);
    expect(stage(f, "marketing").indicadores).toContainEqual({ label: "Custo por lead", valorCentavos: null });
    expect(stage(f, "atendimento").goteiras).toEqual([]);
  });

  it("sem investimento lançado: custo por lead fica null", () => {
    const f = buildMoneyFunnel({ ...full, marketing: { leads: 50, investimentoCentavos: null } });
    expect(stage(f, "marketing").indicadores).toContainEqual({ label: "Custo por lead", valorCentavos: null });
  });

  it("recebido maior que faturado não gera goteira negativa", () => {
    const f = buildMoneyFunnel({ ...full, financeiro: { faturadoCentavos: 100, notasCentavos: 100, recebidoCentavos: 500 } });
    expect(stage(f, "financeiro").goteiras).toEqual([]);
  });
});
