import { describe, expect, it } from "vitest";
import { ROTEIRO_FECHAMENTO, ordenarTarefas, resumoTarefas, roteiroFaltante, situacaoTarefa, type TarefaBase } from "./tarefas";

const t = (p: Partial<TarefaBase> & { id: string }): TarefaBase => ({ titulo: p.id, prazo: "2026-12-10", concluidaEm: null, ...p });

describe("situacaoTarefa", () => {
  const hoje = "2026-12-09"; // quarta
  it("feita vence tudo; sem feita: atrasada, hoje, nos próximos 7 dias, depois", () => {
    expect(situacaoTarefa(t({ id: "a", prazo: "2026-12-01", concluidaEm: "2026-12-02" }), hoje)).toBe("FEITA");
    expect(situacaoTarefa(t({ id: "a", prazo: "2026-12-08" }), hoje)).toBe("ATRASADA");
    expect(situacaoTarefa(t({ id: "a", prazo: "2026-12-09" }), hoje)).toBe("HOJE");
    expect(situacaoTarefa(t({ id: "a", prazo: "2026-12-16" }), hoje)).toBe("SEMANA");
    expect(situacaoTarefa(t({ id: "a", prazo: "2026-12-17" }), hoje)).toBe("DEPOIS");
  });
  it("sem prazo nunca atrasa", () => {
    expect(situacaoTarefa(t({ id: "a", prazo: null }), hoje)).toBe("DEPOIS");
  });
});

describe("ordenarTarefas", () => {
  it("abertas por prazo (sem prazo no fim), feitas por último, mais recente primeiro", () => {
    const r = ordenarTarefas([
      t({ id: "feita-velha", concluidaEm: "2026-12-01" }),
      t({ id: "sem-prazo", prazo: null }),
      t({ id: "dia-12", prazo: "2026-12-12" }),
      t({ id: "feita-nova", concluidaEm: "2026-12-05" }),
      t({ id: "dia-03", prazo: "2026-12-03" }),
    ]);
    expect(r.map((x) => x.id)).toEqual(["dia-03", "dia-12", "sem-prazo", "feita-nova", "feita-velha"]);
  });
});

describe("resumoTarefas", () => {
  it("conta abertas, atrasadas e de hoje (a carteira mostra)", () => {
    const r = resumoTarefas([t({ id: "a", prazo: "2026-12-01" }), t({ id: "b", prazo: "2026-12-09" }), t({ id: "c", prazo: "2026-12-20" }), t({ id: "d", concluidaEm: "2026-12-02" })], "2026-12-09");
    expect(r).toEqual({ abertas: 3, atrasadas: 1, hoje: 1 });
  });
});

describe("roteiro do fechamento", () => {
  it("cada passo tem chave única, aba e prazo no mês seguinte ao fechado", () => {
    const chaves = ROTEIRO_FECHAMENTO.map((p) => p.chave);
    expect(new Set(chaves).size).toBe(chaves.length);
    const r = roteiroFaltante("2026-12", []);
    expect(r.length).toBe(ROTEIRO_FECHAMENTO.length);
    expect(r.every((p) => p.prazo.startsWith("2027-01-"))).toBe(true);
    expect(r[0]).toMatchObject({ mesRef: "2026-12", chave: ROTEIRO_FECHAMENTO[0].chave });
    expect(r.every((p) => p.titulo.includes("dez/26"))).toBe(true);
  });
  it("não repete o que já foi gerado para o mês", () => {
    const r = roteiroFaltante("2026-11", ["conciliar", "dre"]);
    expect(r.map((p) => p.chave)).not.toContain("conciliar");
    expect(r.map((p) => p.chave)).not.toContain("dre");
    expect(r.length).toBe(ROTEIRO_FECHAMENTO.length - 2);
  });
});
