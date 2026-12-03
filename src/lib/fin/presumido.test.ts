import { describe, expect, it } from "vitest";
import { presumidoTrimestre } from "./presumido";

const mil = (reais: number) => Math.round(reais * 100_000); // R$ mil → centavos

describe("presumidoTrimestre (LC 224/2025: presunção 10% maior acima de R$ 1,25 mi no trimestre)", () => {
  it("comércio, 1º tri 2026: IRPJ já tem a faixa maior, CSLL ainda não (exemplo da RFB/OpenAccountants)", () => {
    const r = presumidoTrimestre({ ano: 2026, trimestre: 1, atividade: "COMERCIO", receitaCentavos: mil(1_500) });
    expect(r.baseIrpj).toBe(mil(122));
    expect(r.irpj).toBe(mil(24.5));
    expect(r.baseCsll).toBe(mil(180));
    expect(r.csll).toBe(mil(16.2));
    expect(r.total).toBe(mil(40.7));
    expect(r.excessoCentavos).toBe(mil(250));
    expect(r.acrescimoLc224).toBe(mil(0.5)); // 250 mil × 0,8% = 2 mil a mais de base → 15% + 10% de adicional
  });

  it("serviços, 2º tri 2026: as duas presunções sobem (32% → 35,2%) na parte acima do limite", () => {
    const r = presumidoTrimestre({ ano: 2026, trimestre: 2, atividade: "SERVICOS", receitaCentavos: mil(2_000) });
    expect(r.baseIrpj).toBe(mil(664)); // 1.250 × 32% + 750 × 35,2%
    expect(r.irpj).toBe(mil(160)); // 664 × 15% + (664 − 60) × 10%
    expect(r.baseCsll).toBe(mil(664));
    expect(r.csll).toBe(mil(59.76));
  });

  it("serviço hospitalar: IRPJ 8% e CSLL 12%, cada um com a sua faixa maior", () => {
    const r = presumidoTrimestre({ ano: 2026, trimestre: 2, atividade: "HOSPITALAR", receitaCentavos: mil(1_500) });
    expect(r.baseIrpj).toBe(mil(122));
    expect(r.baseCsll).toBe(mil(183)); // 1.250 × 12% + 250 × 13,2%
  });

  it("abaixo do limite não muda nada", () => {
    const r = presumidoTrimestre({ ano: 2026, trimestre: 3, atividade: "SERVICOS", receitaCentavos: mil(1_000) });
    expect(r.baseIrpj).toBe(mil(320));
    expect(r.irpj).toBe(mil(74));
    expect(r.csll).toBe(mil(28.8));
    expect(r.excessoCentavos).toBe(0);
    expect(r.acrescimoLc224).toBe(0);
  });

  it("antes de 2026 não há faixa maior", () => {
    const r = presumidoTrimestre({ ano: 2025, trimestre: 4, atividade: "SERVICOS", receitaCentavos: mil(2_000) });
    expect(r.baseIrpj).toBe(mil(640));
    expect(r.acrescimoLc224).toBe(0);
  });

  it("receita zero ou negativa não gera imposto", () => {
    const r = presumidoTrimestre({ ano: 2026, trimestre: 2, atividade: "SERVICOS", receitaCentavos: -500 });
    expect(r.total).toBe(0);
  });
});
