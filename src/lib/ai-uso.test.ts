import { describe, expect, it } from "vitest";
import { resumoUsoMes, type LinhaUso } from "./ai-uso";

const l = (dia: string, feature: string, tokensEntrada: number, tokensSaida: number, chamadas = 1): LinhaUso => ({ dia, feature, tokensEntrada, tokensSaida, chamadas });

const linhas = [
  l("2026-12-01", "atendente", 10_000, 2_000, 10),
  l("2026-12-01", "copiloto", 3_000, 1_000, 4),
  l("2026-12-03", "atendente", 20_000, 4_000, 20),
  l("2026-12-03", "transcricao", 0, 0, 5),
];

describe("resumoUsoMes", () => {
  it("soma tokens e chamadas; por função, a que mais gasta primeiro, com rótulo e %", () => {
    const r = resumoUsoMes(linhas, { mes: "2026-12", hoje: "2026-12-10", limiteTokens: null });
    expect(r.tokens).toBe(40_000);
    expect(r.chamadas).toBe(39);
    expect(r.porFuncao.map((f) => f.feature)).toEqual(["atendente", "copiloto", "transcricao"]);
    expect(r.porFuncao[0]).toMatchObject({ rotulo: "Atendente virtual", tokens: 36_000, chamadas: 30, pctBp: 9_000 });
    expect(r.porFuncao[2]).toMatchObject({ rotulo: "Transcrição de áudio", tokens: 0, chamadas: 5 });
  });

  it("um ponto por dia até hoje no mês corrente, zerado onde não houve uso", () => {
    const r = resumoUsoMes(linhas, { mes: "2026-12", hoje: "2026-12-04", limiteTokens: null });
    expect(r.porDia).toEqual([
      { dia: "2026-12-01", tokens: 16_000 },
      { dia: "2026-12-02", tokens: 0 },
      { dia: "2026-12-03", tokens: 24_000 },
      { dia: "2026-12-04", tokens: 0 },
    ]);
  });

  it("mês fechado: todos os dias do mês", () => {
    expect(resumoUsoMes([], { mes: "2026-11", hoje: "2026-12-04", limiteTokens: null }).porDia).toHaveLength(30);
  });

  it("limite: ok, perto (80%) e passou; projeção só a partir do dia 7", () => {
    expect(resumoUsoMes(linhas, { mes: "2026-12", hoje: "2026-12-10", limiteTokens: 100_000 }).limite).toEqual({ limiteTokens: 100_000, pctBp: 4_000, situacao: "OK", projecaoTokens: 124_000 });
    expect(resumoUsoMes(linhas, { mes: "2026-12", hoje: "2026-12-10", limiteTokens: 50_000 }).limite).toMatchObject({ pctBp: 8_000, situacao: "PERTO" });
    expect(resumoUsoMes(linhas, { mes: "2026-12", hoje: "2026-12-10", limiteTokens: 30_000 }).limite).toMatchObject({ situacao: "PASSOU" });
    expect(resumoUsoMes(linhas, { mes: "2026-12", hoje: "2026-12-03", limiteTokens: 100_000 }).limite?.projecaoTokens).toBeNull();
    expect(resumoUsoMes(linhas, { mes: "2026-12", hoje: "2026-12-10", limiteTokens: null }).limite).toBeNull();
  });

  it("função desconhecida aparece com o próprio nome", () => {
    expect(resumoUsoMes([l("2026-12-01", "nova-coisa", 1, 1)], { mes: "2026-12", hoje: "2026-12-02", limiteTokens: null }).porFuncao[0].rotulo).toBe("nova-coisa");
  });
});
