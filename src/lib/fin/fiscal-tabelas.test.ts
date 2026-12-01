import { describe, it, expect } from "vitest";
import {
  ordenarScriptsFlyway,
  prepararSqlFlyway,
  converterTabelasRfb,
  conferirTabelas,
  type TabelasRfbBrutas,
} from "./fiscal-tabelas";

/** Recorte real da base V0074 (26/11/2026) da calculadora da Receita. */
function bruto(): TabelasRfbBrutas {
  return {
    versoes: [
      { VRBD_ID: 73, VRBD_DATA: "2026-11-09 00:00:00", VRBD_DESCRICAO: "Nova tabela de Classificações", VRBD_VERSAO_BASE_DADO: "V0073" },
      { VRBD_ID: 74, VRBD_DATA: "2026-11-26 00:00:00", VRBD_DESCRICAO: "Ajusta as vigências", VRBD_VERSAO_BASE_DADO: "V0074" },
    ],
    tributos: [
      { TBTO_ID: 1, TBTO_SIGLA: "IS" },
      { TBTO_ID: 2, TBTO_SIGLA: "CBS" },
      { TBTO_ID: 3, TBTO_SIGLA: "IBSUF" },
      { TBTO_ID: 4, TBTO_SIGLA: "IBSMun" },
    ],
    situacoes: [
      { SITR_ID: 1, SITR_CD: "000" },
      { SITR_ID: 5, SITR_CD: "200" },
      { SITR_ID: 19, SITR_CD: "000" },
    ],
    nbs: [
      { NBS_CD: "123012100", NBS_DESCRICAO: "Serviços de clínica médica", NBS_LC_116: null, NBS_INICIO_VIGENCIA: "2026-01-01", NBS_FIM_VIGENCIA: null },
      { NBS_CD: "123012300", NBS_DESCRICAO: "Serviços odontológicos", NBS_LC_116: "4.12", NBS_INICIO_VIGENCIA: "2026-01-01", NBS_FIM_VIGENCIA: null },
    ],
    classificacoes: [
      { CLTR_ID: 1, CLTR_CD: "000001", CLTR_DESCRICAO: "Tributadas integralmente", CLTR_SITR_ID: 1, CLTR_TIPO_ALIQUOTA: "Padrão", CLTR_NOMENCLATURA: "NBS ou NCM", CLTR_INICIO_VIGENCIA: "2026-01-01", CLTR_FIM_VIGENCIA: null },
      { CLTR_ID: 139, CLTR_CD: "000001", CLTR_DESCRICAO: "Tributadas integralmente", CLTR_SITR_ID: 19, CLTR_TIPO_ALIQUOTA: "Padrão", CLTR_NOMENCLATURA: "NBS ou NCM", CLTR_INICIO_VIGENCIA: "2027-01-01", CLTR_FIM_VIGENCIA: null },
      { CLTR_ID: 60, CLTR_CD: "200029", CLTR_DESCRICAO: "Serviços de saúde humana", CLTR_SITR_ID: 5, CLTR_TIPO_ALIQUOTA: "Padrão", CLTR_NOMENCLATURA: "NBS", CLTR_INICIO_VIGENCIA: "2026-01-01", CLTR_FIM_VIGENCIA: null },
    ],
    reducoes: [
      { PERE_CLTR_ID: 1, PERE_TBTO_ID: 2, PERE_VALOR: 0, PERE_INICIO_VIGENCIA: "2026-01-01", PERE_FIM_VIGENCIA: null },
      { PERE_CLTR_ID: 139, PERE_TBTO_ID: 2, PERE_VALOR: 0, PERE_INICIO_VIGENCIA: "2026-01-01", PERE_FIM_VIGENCIA: null },
      { PERE_CLTR_ID: 60, PERE_TBTO_ID: 2, PERE_VALOR: 60, PERE_INICIO_VIGENCIA: "2026-01-01", PERE_FIM_VIGENCIA: null },
      { PERE_CLTR_ID: 60, PERE_TBTO_ID: 3, PERE_VALOR: 60, PERE_INICIO_VIGENCIA: "2026-01-01", PERE_FIM_VIGENCIA: null },
      { PERE_CLTR_ID: 60, PERE_TBTO_ID: 4, PERE_VALOR: 60, PERE_INICIO_VIGENCIA: "2026-01-01", PERE_FIM_VIGENCIA: null },
    ],
    aliquotasRef: [
      { ALRE_TBTO_ID: 2, ALRE_VALOR: 0.9, ALRE_INICIO_VIGENCIA: "2026-01-01", ALRE_FIM_VIGENCIA: "2026-12-31" },
      { ALRE_TBTO_ID: 3, ALRE_VALOR: 0.1, ALRE_INICIO_VIGENCIA: "2026-01-01", ALRE_FIM_VIGENCIA: "2026-12-31" },
      { ALRE_TBTO_ID: 4, ALRE_VALOR: 0, ALRE_INICIO_VIGENCIA: "2026-01-01", ALRE_FIM_VIGENCIA: "2026-12-31" },
    ],
    // a Receita repete a linha por indicador de operação (IOIC); para nós é uma só
    classifNbs: [
      { CNIL_NBS_CD: "123012100", CNIL_LSLC_CD: "4.03", CNIL_CLTR_ID: 60, CNIL_IOIC_ID: 4, CNIL_INICIO_VIGENCIA: "2026-01-01", CNIL_FIM_VIGENCIA: "2026-12-06" },
      { CNIL_NBS_CD: "123012100", CNIL_LSLC_CD: "4.03", CNIL_CLTR_ID: 60, CNIL_IOIC_ID: 5, CNIL_INICIO_VIGENCIA: "2026-01-01", CNIL_FIM_VIGENCIA: "2026-12-06" },
      { CNIL_NBS_CD: "123012100", CNIL_LSLC_CD: "4.03", CNIL_CLTR_ID: 60, CNIL_IOIC_ID: 4, CNIL_INICIO_VIGENCIA: "2026-12-07", CNIL_FIM_VIGENCIA: null },
      { CNIL_NBS_CD: "123012100", CNIL_LSLC_CD: "4.18", CNIL_CLTR_ID: 60, CNIL_IOIC_ID: 4, CNIL_INICIO_VIGENCIA: "2026-12-07", CNIL_FIM_VIGENCIA: null },
      { CNIL_NBS_CD: "123012300", CNIL_LSLC_CD: "4.12", CNIL_CLTR_ID: 60, CNIL_IOIC_ID: 4, CNIL_INICIO_VIGENCIA: "2026-12-07", CNIL_FIM_VIGENCIA: null },
    ],
  };
}

describe("scripts da calculadora (flyway)", () => {
  it("roda as versões em ordem numérica, não alfabética, e ignora o resto", () => {
    expect(ordenarScriptsFlyway(["V0010__b.sql", "V0002__a.sql", "README.md", "V0100__c.sql", "U0003__x.sql"])).toEqual([
      "V0002__a.sql",
      "V0010__b.sql",
      "V0100__c.sql",
    ]);
  });

  it("desliga a checagem de chave estrangeira (os scripts dependem da ordem do flyway)", () => {
    expect(prepararSqlFlyway("PRAGMA foreign_keys = ON;\nINSERT INTO X VALUES (1);\npragma FOREIGN_KEYS=on ;")).toBe("\nINSERT INTO X VALUES (1);\n");
  });
});

describe("converterTabelasRfb", () => {
  const t = converterTabelasRfb(bruto(), { commit: "0d4b073" });

  it("pega a última versão da base", () => {
    expect(t.versao).toEqual({ versao: 74, codigo: "V0074", publicadaEm: "2026-11-26", descricao: "Ajusta as vigências", commitOrigem: "0d4b073" });
  });

  it("classificação tributária guarda o CST e uma linha por vigência", () => {
    expect(t.cclasstrib.map((c) => [c.codigo, c.inicio, c.cst])).toEqual([
      ["000001", "2026-01-01", "000"],
      ["000001", "2027-01-01", "000"],
      ["200029", "2026-01-01", "200"],
    ]);
  });

  it("redução da saúde: 60% em CBS, IBS-UF e IBS-Município, ligada à vigência da classificação", () => {
    const saude = t.reducoes.filter((r) => r.cclasstrib === "200029");
    expect(saude.map((r) => [r.tributo, r.percentual])).toEqual([
      ["CBS", 60],
      ["IBS_UF", 60],
      ["IBS_MUN", 60],
    ]);
    expect(saude[0].cclasstribInicio).toBe("2026-01-01");
    // 000001 tem duas vigências: não podem colidir
    expect(t.reducoes.filter((r) => r.cclasstrib === "000001").map((r) => r.cclasstribInicio)).toEqual(["2026-01-01", "2027-01-01"]);
  });

  it("NBS × item do ISS × cClassTrib sem repetir por indicador de operação", () => {
    expect(t.nbsClassificacao).toEqual([
      { nbs: "123012100", itemLc116: "4.03", cclasstrib: "200029", inicio: "2026-01-01", fim: "2026-12-06" },
      { nbs: "123012100", itemLc116: "4.03", cclasstrib: "200029", inicio: "2026-12-07", fim: null },
      { nbs: "123012100", itemLc116: "4.18", cclasstrib: "200029", inicio: "2026-12-07", fim: null },
      { nbs: "123012300", itemLc116: "4.12", cclasstrib: "200029", inicio: "2026-12-07", fim: null },
    ]);
  });

  it("alíquotas de referência em % com o tributo traduzido", () => {
    expect(t.aliquotasRef).toEqual([
      { tributo: "CBS", ente: "", aliquota: 0.9, inicio: "2026-01-01", fim: "2026-12-31" },
      { tributo: "IBS_UF", ente: "", aliquota: 0.1, inicio: "2026-01-01", fim: "2026-12-31" },
      { tributo: "IBS_MUN", ente: "", aliquota: 0, inicio: "2026-01-01", fim: "2026-12-31" },
    ]);
  });

  it("NBS com o item da lista do ISS quando a Receita informa", () => {
    expect(t.nbs[1]).toEqual({ codigo: "123012300", descricao: "Serviços odontológicos", itemLc116: "4.12", inicio: "2026-01-01", fim: null });
  });

  it("recusa tributo desconhecido em vez de gravar errado", () => {
    const b = bruto();
    b.tributos.push({ TBTO_ID: 9, TBTO_SIGLA: "XYZ" });
    b.reducoes.push({ PERE_CLTR_ID: 60, PERE_TBTO_ID: 9, PERE_VALOR: 1, PERE_INICIO_VIGENCIA: "2026-01-01", PERE_FIM_VIGENCIA: null });
    expect(() => converterTabelasRfb(b, { commit: "x" })).toThrow(/XYZ/);
  });
});

describe("conferirTabelas (gabarito antes de gravar)", () => {
  it("base boa passa", () => {
    expect(conferirTabelas(converterTabelasRfb(bruto(), { commit: "x" }))).toEqual([]);
  });

  it("acusa se a saúde perder os 60% ou a consulta não cair em 200029", () => {
    const b = bruto();
    b.reducoes = b.reducoes.filter((r) => !(r.PERE_CLTR_ID === 60 && r.PERE_TBTO_ID === 2));
    b.classifNbs = b.classifNbs.filter((c) => c.CNIL_NBS_CD !== "123012100");
    const problemas = conferirTabelas(converterTabelasRfb(b, { commit: "x" }));
    expect(problemas.join("\n")).toMatch(/200029.*CBS/);
    expect(problemas.join("\n")).toMatch(/123012100/);
  });

  it("acusa NBS da classificação que não existe, vigência invertida e percentual fora de 0–100", () => {
    const b = bruto();
    b.classifNbs.push({ CNIL_NBS_CD: "999", CNIL_LSLC_CD: "1.01", CNIL_CLTR_ID: 1, CNIL_IOIC_ID: 1, CNIL_INICIO_VIGENCIA: "2026-01-01", CNIL_FIM_VIGENCIA: null });
    b.nbs.push({ NBS_CD: "777", NBS_DESCRICAO: "x", NBS_LC_116: null, NBS_INICIO_VIGENCIA: "2026-05-01", NBS_FIM_VIGENCIA: "2026-04-01" });
    b.reducoes.push({ PERE_CLTR_ID: 1, PERE_TBTO_ID: 3, PERE_VALOR: 150, PERE_INICIO_VIGENCIA: "2026-01-01", PERE_FIM_VIGENCIA: null });
    const p = conferirTabelas(converterTabelasRfb(b, { commit: "x" })).join("\n");
    expect(p).toMatch(/NBS 999/);
    expect(p).toMatch(/777.*vigência/);
    expect(p).toMatch(/150/);
  });
});
