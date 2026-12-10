import { describe, it, expect } from "vitest";
import { buildMoneyFunnel, countAgendaForFunnel, funnelMonthRange, type MoneyFunnelInput } from "./money-funnel";

const full: MoneyFunnelInput = {
  ticketCentavos: 25_000,
  marketing: { leads: 100, investimentoCentavos: 200_000 },
  atendimento: { conversas: 200, atendidas: 180, comDesfecho: 120, agendaram: 60, perdidos: 40, semDesfecho: 80 },
  agenda: { agendados: 150, confirmados: 120, presentes: 110, faltas: 12 },
  consultorio: { consultas: 80, comIndicacao: 20, comRealizada: 12, abertas30: { quantidade: 5, valorCentavos: 300_000, comValor: 3 } },
  financeiro: { faturadoCentavos: 5_000_000, notasCentavos: 4_500_000, recebidoCentavos: 4_000_000 },
  resultado: { receitaCentavos: 4_000_000, resultadoCentavos: 1_500_000 },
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

  it("marketing: com conta de anúncio, impressões → cliques (CTR) dos últimos 30 dias e o gasto", () => {
    const e = stage(
      buildMoneyFunnel({ ...full, marketing: { ...full.marketing!, anuncios: { impressoes: 20_000, cliques: 500, gastoCentavos: 150_000 } } }),
      "marketing",
    );
    expect(e.passos.map((p) => [p.label, p.valor, p.taxa])).toEqual([
      ["Impressões (últimos 30 dias)", 20_000, null],
      ["Cliques (últimos 30 dias)", 500, 2.5],
      // Leads é do mês, cliques de 30 dias: taxa entre janelas diferentes enganaria.
      ["Leads", 100, null],
    ]);
    expect(e.indicadores).toContainEqual({ label: "Gasto nos anúncios (últimos 30 dias)", valorCentavos: 150_000 });
    expect(e.indicadores).toContainEqual({ label: "Custo por clique", valorCentavos: 300 });
    expect(e.naoMedido).toEqual([]);
  });

  it("glosa aparece como ainda não medido", () => {
    expect(stage(buildMoneyFunnel(full), "financeiro").naoMedido).toContain("Glosa dos convênios");
  });

  it("consultório: consultas atendidas → com indicação → fizeram o indicado", () => {
    const e = stage(buildMoneyFunnel(full), "consultorio");
    expect(e.passos.map((p) => [p.label, p.valor, p.taxa])).toEqual([
      ["Consultas atendidas", 80, null],
      ["Saíram com indicação", 20, 25],
      ["Fizeram o indicado", 12, 60],
    ]);
    expect(e.naoMedido).toEqual([]);
  });

  it("consultório: goteira das abertas há 30+ dias usa só o valor informado (não o ticket de consulta)", () => {
    const g = stage(buildMoneyFunnel(full), "consultorio").goteiras[0];
    expect(g).toMatchObject({ key: "indicacao_aberta", quantidade: 5, valorCentavos: 300_000, estimativa: false, acaoHref: "/clinic/indicacoes" });
    expect(g.conta).toBe("5 indicações · valor informado em 3");
  });

  it("consultório: sem valor informado a goteira fica só na quantidade e fora do Onde agir", () => {
    const f = buildMoneyFunnel({ ...full, consultorio: { ...full.consultorio!, abertas30: { quantidade: 4, valorCentavos: null, comValor: 0 } } });
    expect(stage(f, "consultorio").goteiras[0]).toMatchObject({ quantidade: 4, valorCentavos: null, conta: "Sem valor informado" });
    expect(f.ondeAgir.some((g) => g.key === "indicacao_aberta")).toBe(false);
  });

  it("consultório: nenhuma aberta há 30 dias = sem goteira", () => {
    const f = buildMoneyFunnel({ ...full, consultorio: { ...full.consultorio!, abertas30: { quantidade: 0, valorCentavos: null, comValor: 0 } } });
    expect(stage(f, "consultorio").goteiras).toEqual([]);
  });

  it("consultório: Atendido não marcado (menos consultas que indicações) vira ainda não medido, sem passar de 100%", () => {
    const e = stage(buildMoneyFunnel({ ...full, consultorio: { ...full.consultorio!, consultas: 3 } }), "consultorio");
    expect(e.passos.map((p) => p.label)).toEqual(["Saíram com indicação", "Fizeram o indicado"]);
    expect(e.naoMedido).toContain("Consultas atendidas: a recepção não marcou Atendido na Agenda em todas");
  });

  it("consultório sem nenhuma indicação anotada: ainda não medido, nunca zero", () => {
    const e = stage(buildMoneyFunnel({ ...full, consultorio: null }), "consultorio");
    expect(e.estado).toBe("sem_dado");
    expect(e.naoMedido[0]).toMatch(/Indicações/);
  });

  it("resultado: receita, gastos (receita − resultado) e resultado da DRE", () => {
    const e = stage(buildMoneyFunnel(full), "resultado");
    expect(e.indicadores).toEqual([
      { label: "Receita", valorCentavos: 4_000_000 },
      { label: "Custos e despesas", valorCentavos: 2_500_000 },
      { label: "Resultado", valorCentavos: 1_500_000 },
    ]);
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
    // indicação aberta usa o valor informado pela recepção, não o ticket
    expect(f.ondeAgir.map((g) => g.key)).toEqual(["nao_recebido", "indicacao_aberta"]);
    expect(f.semTicket).toBe(true);
  });

  it("fonte indisponível (null) vira sem_dado sem quebrar as outras etapas", () => {
    const f = buildMoneyFunnel({ ...full, agenda: null, financeiro: null, resultado: null });
    expect(stage(f, "agenda").estado).toBe("sem_dado");
    expect(stage(f, "financeiro").estado).toBe("sem_dado");
    expect(stage(f, "resultado").estado).toBe("sem_dado");
    expect(stage(f, "atendimento").estado).toBe("ok");
    expect(f.ondeAgir.map((g) => g.key)).toEqual(["conversa_sem_agenda", "indicacao_aberta"]);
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

describe("countAgendaForFunnel", () => {
  it("presentes = chegou/em sala/atendido; confirmados inclui quem veio; faltas = NO_SHOW", () => {
    const st = ["PENDING", "SENT", "CONFIRMED", "IN_SERVICE", "IN_ROOM", "COMPLETED", "COMPLETED", "NO_SHOW", "CANCELLED", "RESCHEDULE"];
    expect(countAgendaForFunnel(st.map((status) => ({ status })))).toEqual({ agendados: 10, confirmados: 5, presentes: 4, faltas: 1 });
  });
});

describe("funnelMonthRange", () => {
  it("este mês: do dia 1 até hoje", () => {
    expect(funnelMonthRange("mes", "2026-12-09")).toEqual({ month: "2026-12", from: "2026-12-01", to: "2026-12-09" });
  });
  it("mês passado: o mês inteiro, inclusive na virada do ano", () => {
    expect(funnelMonthRange("mes-anterior", "2026-01-15")).toEqual({ month: "2025-12", from: "2025-12-01", to: "2025-12-31" });
    expect(funnelMonthRange("mes-anterior", "2026-03-31")).toEqual({ month: "2026-02", from: "2026-02-01", to: "2026-02-28" });
  });
});

describe("presença não marcada", () => {
  it("presentes = 0 não vira 0%: some do funil e vai para ainda não medido", () => {
    const f = buildMoneyFunnel({ ...full, agenda: { agendados: 266, confirmados: 246, presentes: 0, faltas: 4 } });
    const e = f.etapas.find((x) => x.key === "agenda")!;
    expect(e.passos.map((p) => p.label)).toEqual(["Agendados", "Confirmados"]);
    expect(e.naoMedido).toEqual(["Presença: a recepção não marcou chegada na Agenda neste período"]);
    expect(e.goteiras[0]).toMatchObject({ key: "faltas", quantidade: 4 });
  });
});

describe("financeiro com dado faltando", () => {
  it("sem extrato importado: não mostra 'entrou no banco' nem goteira, e diz o que falta", () => {
    const f = buildMoneyFunnel({ ...full, financeiro: { faturadoCentavos: 5_000_000, notasCentavos: 4_500_000, recebidoCentavos: null } });
    const e = f.etapas.find((x) => x.key === "financeiro")!;
    expect(e.passos.map((p) => p.label)).toEqual(["Faturado", "Com nota"]);
    expect(e.goteiras).toEqual([]);
    expect(e.naoMedido).toContain("Entrada no banco: extrato do mês não importado");
  });
  it("sem notas lançadas: pula o passo 'Com nota' e a taxa do banco é sobre o faturado", () => {
    const f = buildMoneyFunnel({ ...full, financeiro: { faturadoCentavos: 5_000_000, notasCentavos: null, recebidoCentavos: 4_000_000 } });
    const e = f.etapas.find((x) => x.key === "financeiro")!;
    expect(e.passos.map((p) => [p.label, p.taxa])).toEqual([["Faturado", null], ["Entrou no banco", 80]]);
    expect(e.naoMedido).toContain("Notas fiscais do mês não lançadas");
  });
});

describe("financeiro: convênios pela ponte", () => {
  const convenios = { atrasado30Centavos: 800_000, naoEnviadas: 7, naoEnviadasCentavos: 210_000, perdaNoMesCentavos: 45_000 };
  it("três goteiras em R$ real e glosa deixa de ser 'não medido'", () => {
    const e = stage(buildMoneyFunnel({ ...full, convenios }), "financeiro");
    expect(e.goteiras.map((g) => [g.key, g.valorCentavos, g.estimativa, g.quantidade])).toEqual([
      ["nao_recebido", 1_000_000, false, null],
      ["convenio_atrasado", 800_000, false, null],
      ["guia_nao_enviada", 210_000, false, 7],
      ["glosa_mes", 45_000, false, null],
    ]);
    expect(e.goteiras.find((g) => g.key === "guia_nao_enviada")!.acaoHref).toBe("/clinic/financeiro?aba=convenios");
    expect(e.naoMedido).not.toContain("Glosa dos convênios");
  });
  it("sem o resto do Financeiro, a etapa aparece só com as goteiras dos convênios", () => {
    const e = stage(buildMoneyFunnel({ ...full, financeiro: null, convenios }), "financeiro");
    expect(e.estado).toBe("ok");
    expect(e.passos).toEqual([]);
    expect(e.goteiras.map((g) => g.key)).toEqual(["convenio_atrasado", "guia_nao_enviada", "glosa_mes"]);
  });
  it("valor zero não vira goteira", () => {
    const e = stage(buildMoneyFunnel({ ...full, financeiro: null, convenios: { atrasado30Centavos: 0, naoEnviadas: 0, naoEnviadasCentavos: 0, perdaNoMesCentavos: 0 } }), "financeiro");
    expect(e.goteiras).toEqual([]);
  });
});
