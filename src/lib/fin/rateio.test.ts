import { describe, it, expect } from "vitest";
import { dividir, ratear, apropriar, grade, previaRateio, mesMais, validarRateioPadrao, rateioPadraoQuebrado } from "./rateio";

describe("dividir pelo maior resto", () => {
  it("a soma bate sempre", () => {
    expect(dividir(100001, [1, 1, 1])).toEqual([33334, 33334, 33333]); // empate: os primeiros levam o centavo
    expect(dividir(100000, Array(12).fill(1)).reduce((s, v) => s + v, 0)).toBe(100000);
  });
  it("recusa pesos zerados", () => {
    expect(() => dividir(100, [0, 0])).toThrow();
  });
});

describe("rateio por % ou valor", () => {
  it("energia R$ 1.000,00 em 70/30", () => {
    const r = ratear(100000, [
      { conta: "4.2", centro: "prod", bp: 7000 },
      { conta: "4.2", centro: "adm", bp: 3000 },
    ]);
    expect(r.map((l) => l.valorFinal)).toEqual([70000, 30000]);
  });

  it("R$ 1.000,01 em três partes de 33,33% fecha no centavo", () => {
    const r = ratear(100001, [
      { conta: "a", centro: null, bp: 3333 },
      { conta: "b", centro: null, bp: 3333 },
      { conta: "c", centro: null, bp: 3334 },
    ]);
    expect(r.reduce((s, l) => s + l.valorFinal, 0)).toBe(100001);
  });

  it("valor fixo e percentual do resto", () => {
    const r = ratear(100000, [
      { conta: "4.2", centro: "filial", valor: 20000 },
      { conta: "4.2", centro: "prod", bp: 6000 },
      { conta: "4.2", centro: "loja", bp: 4000 },
    ]);
    expect(r.map((l) => l.valorFinal)).toEqual([20000, 48000, 32000]);
  });

  it("só valores fixos precisam fechar o total", () => {
    expect(ratear(1000, [{ conta: "a", centro: null, valor: 600 }, { conta: "b", centro: null, valor: 400 }]).map((l) => l.valorFinal)).toEqual([600, 400]);
    expect(() => ratear(1000, [{ conta: "a", centro: null, valor: 600 }])).toThrow(/Faltam/);
  });

  it("recusa o que não fecha", () => {
    expect(() => ratear(1000, [{ conta: "a", centro: null, bp: 9000 }])).toThrow(/90%/);
    expect(() => ratear(1000, [{ conta: "a", centro: null, bp: 6000 }, { conta: "b", centro: null, bp: 5000 }])).toThrow(/110%/);
    expect(() => ratear(1000, [{ conta: "a", centro: null, valor: 1200 }, { conta: "b", centro: null, bp: 10000 }])).toThrow(/passam do total/);
    expect(() => ratear(1000, [])).toThrow();
  });

  it("prévia da tela diz o que falta, em reais", () => {
    expect(previaRateio(100000, [{ conta: "a", centro: null, bp: 9000 }])).toMatchObject({ ok: false, erro: expect.stringMatching(/90%/) });
    expect(previaRateio(100000, [{ conta: "a", centro: null, valor: 60000 }])).toMatchObject({ ok: false, erro: expect.stringMatching(/R\$\s?400,00/) });
    const ok = previaRateio(100000, [{ conta: "a", centro: null, bp: 7000 }, { conta: "a", centro: "x", bp: 3000 }]);
    expect(ok.ok && ok.linhas.map((l) => l.valorFinal)).toEqual([70000, 30000]);
  });
});

describe("competência dividida em meses", () => {
  it("vira o ano", () => {
    expect(mesMais("2026-11", 3)).toBe("2027-02");
  });

  it("IPTU R$ 1.200,00 ÷ 12 = R$ 100,00 por mês", () => {
    const a = apropriar(120000, 12, "2027-01");
    expect(a).toHaveLength(12);
    expect(a.every((l) => l.valor === 10000)).toBe(true);
    expect(a[0].competencia).toBe("2027-01");
    expect(a[11].competencia).toBe("2027-12");
  });

  it("R$ 1.000,00 ÷ 12 com centavos exatos", () => {
    const a = apropriar(100000, 12, "2027-01");
    expect(a.reduce((s, l) => s + l.valor, 0)).toBe(100000);
    expect(new Set(a.map((l) => l.valor))).toEqual(new Set([8333, 8334]));
  });

  it("lançado em março com janeiro e fevereiro fechados: a parte deles entra em março", () => {
    const a = apropriar(120000, 12, "2027-01", "2027-03");
    expect(a).toHaveLength(10);
    expect(a[0]).toEqual({ competencia: "2027-03", valor: 30000, ajuste: true });
    expect(a.reduce((s, l) => s + l.valor, 0)).toBe(120000);
  });

  it("todos os meses fechados: tudo num ajuste no primeiro mês aberto", () => {
    expect(apropriar(1200, 3, "2027-01", "2027-06")).toEqual([{ competencia: "2027-06", valor: 1200, ajuste: true }]);
  });

  it("recusa meses fora de 1 a 60", () => {
    expect(() => apropriar(100, 0, "2027-01")).toThrow();
    expect(() => apropriar(100, 61, "2027-01")).toThrow();
  });

  it("grade de 2 filiais × 12 meses: IPTU R$ 1.200,00 50/50 dá R$ 50,00 por filial por mês", () => {
    const g = grade(120000, [{ conta: "4.2", centro: "f1", bp: 5000 }, { conta: "4.2", centro: "f2", bp: 5000 }], 12, "2027-01");
    expect(g).toHaveLength(24);
    expect(g.every((l) => l.valor === 5000)).toBe(true);
    expect(g.filter((l) => l.centro === "f1")).toHaveLength(12);
    expect(g.reduce((s, l) => s + l.valor, 0)).toBe(120000);
  });
});

describe("validarRateioPadrao (Cadastros › rateio padrão por conta)", () => {
  const centros = [
    { id: "c1", ativo: true },
    { id: "c2", ativo: true },
    { id: "c3", ativo: true },
    { id: "off", ativo: false },
  ];
  const l = (centroCustoId: string, bp: number) => ({ centroCustoId, bp });

  it("fecha em exatamente 100,00%: 33,34 + 33,33 + 33,33 passa; 33,33 × 3 não", () => {
    expect(validarRateioPadrao([l("c1", 3334), l("c2", 3333), l("c3", 3333)], centros)).toBeNull();
    expect(validarRateioPadrao([l("c1", 3333), l("c2", 3333), l("c3", 3333)], centros)).toMatch(/99,99%.*100%/);
  });

  it("de 1 a 10 linhas, cada uma com percentual inteiro acima de zero", () => {
    expect(validarRateioPadrao([], centros)).toMatch(/linha/);
    expect(validarRateioPadrao([l("c1", 10000)], centros)).toBeNull();
    expect(validarRateioPadrao(Array.from({ length: 11 }, () => l("c1", 1)), centros)).toMatch(/10 linhas/);
    expect(validarRateioPadrao([l("c1", 0), l("c2", 10000)], centros)).toMatch(/inválido/);
    expect(validarRateioPadrao([l("c1", 50.5), l("c2", 9949.5)], centros)).toMatch(/inválido/);
  });

  it("centro obrigatório, da empresa, ativo e sem repetir", () => {
    expect(validarRateioPadrao([l("", 10000)], centros)).toMatch(/centro de custo/);
    expect(validarRateioPadrao([l("de-outra", 10000)], centros)).toMatch(/não encontrado/);
    expect(validarRateioPadrao([l("off", 10000)], centros)).toMatch(/desativado/);
    expect(validarRateioPadrao([l("c1", 5000), l("c1", 5000)], centros)).toMatch(/repetido/);
  });
});

describe("rateioPadraoQuebrado", () => {
  const contas = new Set(["energia", "agua"]);
  const centros = new Set(["c1", "c2"]);
  const linha = (contaId: string, centroCustoId: string | null) => ({ contaId, centroCustoId, bp: 5000, valor: null });

  it("bom: contas e centros ativos (linha sem centro também vale, como na conta a pagar)", () => {
    expect(rateioPadraoQuebrado([linha("energia", "c1"), linha("agua", null)], contas, centros)).toBe(false);
  });

  it("quebrado: centro desativado ou apagado, conta desativada, ou nenhuma linha", () => {
    expect(rateioPadraoQuebrado([linha("energia", "c1"), linha("energia", "sumiu")], contas, centros)).toBe(true);
    expect(rateioPadraoQuebrado([linha("desativada", "c1")], contas, centros)).toBe(true);
    expect(rateioPadraoQuebrado([], contas, centros)).toBe(true);
  });
});
