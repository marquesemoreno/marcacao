import { describe, expect, it } from "vitest";
import { caixaDiario } from "./caixa-diario";

describe("caixaDiario", () => {
  // dez/2026: dia 1 é terça
  const movs = [
    { data: "2026-12-01", tipo: "BAIXA", valorCentavos: 10_000 },
    { data: "2026-12-01", tipo: "BAIXA", valorCentavos: -4_000 },
    { data: "2026-12-01", tipo: "TRANSFERENCIA", valorCentavos: -50_000 },
    { data: "2026-12-03", tipo: "TARIFA", valorCentavos: -500 },
    { data: "2026-12-08", tipo: "BAIXA", valorCentavos: 6_000 },
  ];

  it("soma entrou, saiu e acumulado por dia, sem transferência", () => {
    const r = caixaDiario(movs, "2026-12-01", "2026-12-08");
    expect(r.dias).toEqual([
      { data: "2026-12-01", diaSemana: 2, entrouCentavos: 10_000, saiuCentavos: 4_000, saldoCentavos: 6_000, acumuladoCentavos: 6_000 },
      { data: "2026-12-03", diaSemana: 4, entrouCentavos: 0, saiuCentavos: 500, saldoCentavos: -500, acumuladoCentavos: 5_500 },
      { data: "2026-12-08", diaSemana: 2, entrouCentavos: 6_000, saiuCentavos: 0, saldoCentavos: 6_000, acumuladoCentavos: 11_500 },
    ]);
  });

  it("média por dia da semana conta todos os dias do calendário, com ou sem movimento", () => {
    const r = caixaDiario(movs, "2026-12-01", "2026-12-08");
    const terca = r.porDiaSemana.find((d) => d.diaSemana === 2)!;
    expect(terca).toEqual({ diaSemana: 2, dias: 2, entrouMedioCentavos: 8_000, saiuMedioCentavos: 2_000 });
    const quinta = r.porDiaSemana.find((d) => d.diaSemana === 4)!;
    expect(quinta).toEqual({ diaSemana: 4, dias: 1, entrouMedioCentavos: 0, saiuMedioCentavos: 500 });
    expect(r.porDiaSemana).toHaveLength(7);
  });

  it("sem movimento fica vazio", () => {
    const r = caixaDiario([{ data: "2026-12-01", tipo: "TRANSFERENCIA", valorCentavos: 1 }], "2026-12-01", "2026-12-31");
    expect(r.dias).toEqual([]);
  });
});
