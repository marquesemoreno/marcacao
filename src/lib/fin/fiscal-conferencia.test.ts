import { describe, it, expect } from "vitest";
import { conferirServico, sugerirFicha, type TabelasConferencia } from "./fiscal-conferencia";

/** Recorte real das tabelas carregadas (base V0074). */
const v = (inicio = "2026-01-01", fim: string | null = null) => ({ inicio, fim });
const tabelas: TabelasConferencia = {
  nbs: [
    { codigo: "123012100", descricao: "Serviços de clínica médica", ...v() },
    { codigo: "123012200", descricao: "Serviços médicos especializados", ...v() },
    { codigo: "123012300", descricao: "Serviços odontológicos", ...v() },
    { codigo: "123019300", descricao: "Serviços laboratoriais", ...v() },
    { codigo: "123019400", descricao: "Serviços de diagnóstico por imagem", ...v() },
    { codigo: "123019800", descricao: "Serviços de psicologia", ...v() },
    { codigo: "123019900", descricao: "Outros serviços de saúde humana", ...v() },
    { codigo: "111", descricao: "Serviços de consultoria", ...v() },
    { codigo: "222", descricao: "Código extinto", ...v("2026-01-01", "2026-06-30") },
  ],
  classif: [
    { nbs: "123012100", itemLc116: "4.03", cclasstrib: "200029", ...v("2026-01-01", "2026-12-06") },
    { nbs: "123012100", itemLc116: "4.03", cclasstrib: "200029", ...v("2026-12-07") },
    { nbs: "123012100", itemLc116: "4.18", cclasstrib: "200029", ...v("2026-12-07") },
    { nbs: "123012200", itemLc116: "4.01", cclasstrib: "200029", ...v("2026-12-07") },
    { nbs: "123012300", itemLc116: "4.12", cclasstrib: "200029", ...v("2026-12-07") },
    { nbs: "123019300", itemLc116: "4.03", cclasstrib: "200029", ...v("2026-12-07") },
    { nbs: "123019300", itemLc116: "4.02", cclasstrib: "200029", ...v("2026-12-07") },
    { nbs: "123019400", itemLc116: "4.02", cclasstrib: "200029", ...v("2026-12-07") },
    { nbs: "123019800", itemLc116: "4.16", cclasstrib: "200029", ...v("2026-12-07") },
    { nbs: "123019900", itemLc116: "4.08", cclasstrib: "200029", ...v("2026-12-07") },
    { nbs: "123019900", itemLc116: "4.10", cclasstrib: "200029", ...v("2026-12-07") },
    { nbs: "111", itemLc116: "17.01", cclasstrib: "000001", ...v("2026-12-07") },
  ],
  reducaoBp: { "200029": 6000, "200052": 3000, "000001": 0 },
  aliquotaRefBp: 100, // 2026: CBS 0,9% + IBS 0,1%
};
const D = "2026-12-10";

describe("conferirServico", () => {
  it("consulta bem cadastrada não tem achado", () => {
    expect(conferirServico({ nbs: "123012100", itemLc116: "4.03", cclasstrib: "200029" }, D, tabelas)).toEqual([]);
  });

  it("tributação integral (000001) numa consulta: pagando a maior, com o valor", () => {
    const [a] = conferirServico({ nbs: "123012100", itemLc116: "4.03", cclasstrib: "000001" }, D, tabelas, 10_000_000);
    expect(a.regra).toBe("PAGANDO_A_MAIOR");
    expect(a.nivel).toBe("ERRO");
    expect(a.impactoCentavos).toBe(60_000); // R$ 100 mil × 1% × 60%
    expect(a.texto).toMatch(/200029/);
  });

  it("redução de profissão intelectual (30%) em serviço de saúde também é a maior", () => {
    const [a] = conferirServico({ nbs: "123012100", itemLc116: "4.03", cclasstrib: "200052" }, D, tabelas, 10_000_000);
    expect(a.regra).toBe("PAGANDO_A_MAIOR");
    expect(a.impactoCentavos).toBe(30_000);
  });

  it("60% num serviço que não é de saúde: redução indevida (risco)", () => {
    const [a] = conferirServico({ nbs: "111", itemLc116: "17.01", cclasstrib: "200029" }, D, tabelas, 1_000_000);
    expect(a.regra).toBe("REDUCAO_INDEVIDA");
    expect(a.nivel).toBe("RISCO");
    expect(a.impactoCentavos).toBe(6_000);
  });

  it("item da lista do ISS que não combina com a NBS", () => {
    const [a] = conferirServico({ nbs: "123012100", itemLc116: "4.12", cclasstrib: "200029" }, D, tabelas);
    expect(a.regra).toBe("LC116_NAO_COMBINA");
    expect(a.texto).toMatch(/4\.03, 4\.18/);
  });

  it("vigência: a ligação antiga (até 06/12) não vale depois", () => {
    expect(conferirServico({ nbs: "123012100", itemLc116: "4.18", cclasstrib: "200029" }, "2026-11-01", tabelas)[0].regra).toBe("LC116_NAO_COMBINA");
    expect(conferirServico({ nbs: "123012100", itemLc116: "4.18", cclasstrib: "200029" }, D, tabelas)).toEqual([]);
  });

  it("campos faltando ou NBS fora de vigência", () => {
    expect(conferirServico({ nbs: null, itemLc116: null, cclasstrib: null }, D, tabelas)[0].regra).toBe("NBS_AUSENTE");
    expect(conferirServico({ nbs: "999", itemLc116: null, cclasstrib: null }, D, tabelas)[0].regra).toBe("NBS_INVALIDA");
    expect(conferirServico({ nbs: "222", itemLc116: null, cclasstrib: null }, D, tabelas)[0].regra).toBe("NBS_INVALIDA");
    expect(conferirServico({ nbs: "123012300", itemLc116: "4.12", cclasstrib: null }, D, tabelas)[0].regra).toBe("CCLASSTRIB_AUSENTE");
    expect(conferirServico({ nbs: "123012300", itemLc116: null, cclasstrib: "200029" }, D, tabelas)[0].regra).toBe("LC116_AUSENTE");
  });
});

describe("sugerirFicha", () => {
  const s = (nome: string, tuss?: string | null) => sugerirFicha({ nome, tuss: tuss ?? null }, D, tabelas);

  it("consulta pelo código TUSS: clínica médica, item 4.03, 200029", () => {
    expect(s("CONSULTA EM CONSULTÓRIO", "10101012")).toMatchObject({ nbs: "123012100", itemLc116: "4.03", cclasstrib: "200029" });
    expect(s("Consulta - Cardiologia")).toMatchObject({ nbs: "123012100" });
  });

  it("exames de laboratório preferem o item 4.02", () => {
    expect(s("Hemograma Completo")).toMatchObject({ nbs: "123019300", itemLc116: "4.02" });
    expect(s("PCR HPV Genotipagem 28 tipos")).toMatchObject({ nbs: "123019300" });
  });

  it("imagem, psicologia, odontologia e nutrição", () => {
    expect(s("Ultrassonografia de próstata")).toMatchObject({ nbs: "123019400", itemLc116: "4.02" });
    expect(s("Pacote 4 Sessões de Psicoterapia")).toMatchObject({ nbs: "123019800", itemLc116: "4.16" });
    expect(s("Limpeza odontológica")).toMatchObject({ nbs: "123012300", itemLc116: "4.12" });
    expect(s("Consulta - Nutrição c/ Bioimpedância")).toMatchObject({ nbs: "123019900", itemLc116: "4.10" });
  });

  it("procedimentos médicos (endoscopia, cirurgia ambulatorial) vão para médicos especializados", () => {
    expect(s("COLONOSCOPIA", "40201300")).toMatchObject({ nbs: "123012200", itemLc116: "4.01" });
    expect(s("Postectomia Local", "31206220")).toMatchObject({ nbs: "123012200" });
    expect(s("Biópsia de Próstata Local")).toMatchObject({ nbs: "123012200" });
  });

  it("o nome vence o código TUSS, e consulta vence a especialidade no nome", () => {
    expect(s("Consulta - Cirurgia Geral")).toMatchObject({ nbs: "123012100" });
    expect(s("CONSULTA CIRURGIA PEDIATRICA", "10101019")).toMatchObject({ nbs: "123012100" });
    expect(s("Biópsia de Próstata Local", "40902030")).toMatchObject({ nbs: "123012200" });
    expect(s("USG Obstétrica")).toMatchObject({ nbs: "123019400" });
    expect(s("US TESTICULAR COM DOOPLER", "40704041")).toMatchObject({ nbs: "123019400" });
    expect(s("Urofluxometria")).toMatchObject({ nbs: "123012200" });
    // sem palavra conhecida, o TUSS decide
    expect(s("Procedimento X", "40304485")).toMatchObject({ nbs: "123019300" });
  });

  it("diz o motivo e não inventa quando não reconhece", () => {
    expect(s("CONSULTA", "10101012")!.motivo).toMatch(/TUSS/);
    expect(s("Venda de camisetas")).toBeNull();
  });
});
