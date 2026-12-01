import { describe, it, expect } from "vitest";
import { lerNfses, conferirNota, tabelasNaData, type TabelasBrutas, type NotaLida } from "./fiscal-nota";

/** NFS-e nacional montada pelo XSD oficial (tiposComplexos_v1.01.xsd, grupo IBSCBS). */
function nfse(o: {
  id?: string;
  cnpj?: string;
  toma?: string;
  nbs?: string;
  tribNac?: string;
  vServ?: string;
  vISS?: string;
  tpRet?: string;
  ibscbs?: boolean;
  cst?: string;
  cclass?: string;
  vBC?: string;
  pCBS?: string;
  pRedCBS?: string;
  pIBSUF?: string;
  pRedUF?: string;
  vCBS?: string;
  vIBSUF?: string;
  vIBSMun?: string;
  dhEmi?: string;
}) {
  const g = {
    id: "NFS35503082200000000000000000000000001234567890123",
    cnpj: "11222333000181",
    toma: "<CPF>12345678909</CPF><xNome>Paciente Exemplo</xNome>",
    nbs: "123012100",
    tribNac: "040301",
    vServ: "300.00",
    vISS: "6.00",
    tpRet: "1",
    ibscbs: true,
    cst: "200",
    cclass: "200029",
    vBC: "300.00",
    pCBS: "0.90",
    pRedCBS: "60.00",
    pIBSUF: "0.10",
    pRedUF: "60.00",
    vCBS: "1.08",
    vIBSUF: "0.12",
    vIBSMun: "0.00",
    dhEmi: "2026-12-10T09:30:00-03:00",
    ...o,
  };
  const dpsIbs = g.ibscbs
    ? `<IBSCBS><finNFSe>0</finNFSe><cIndOp>100301</cIndOp><valores><trib><gIBSCBS><CST>${g.cst}</CST><cClassTrib>${g.cclass}</cClassTrib></gIBSCBS></trib></valores></IBSCBS>`
    : "";
  const nfseIbs = g.ibscbs
    ? `<IBSCBS><cLocalidadeIncid>3550308</cLocalidadeIncid><xLocalidadeIncid>São Paulo</xLocalidadeIncid>
        <valores><vBC>${g.vBC}</vBC>
          <uf><pIBSUF>${g.pIBSUF}</pIBSUF><pRedAliqUF>${g.pRedUF}</pRedAliqUF><pAliqEfetUF>0.04</pAliqEfetUF></uf>
          <mun><pIBSMun>0.00</pIBSMun><pAliqEfetMun>0.00</pAliqEfetMun></mun>
          <fed><pCBS>${g.pCBS}</pCBS><pRedAliqCBS>${g.pRedCBS}</pRedAliqCBS><pAliqEfetCBS>0.36</pAliqEfetCBS></fed></valores>
        <totCIBS><vTotNF>300.00</vTotNF>
          <gIBS><vIBSTot>0.12</vIBSTot><gIBSUFTot><vIBSUF>${g.vIBSUF}</vIBSUF></gIBSUFTot><gIBSMunTot><vIBSMun>${g.vIBSMun}</vIBSMun></gIBSMunTot></gIBS>
          <gCBS><vCBS>${g.vCBS}</vCBS></gCBS></totCIBS></IBSCBS>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="${g.id}">
  <xLocEmi>São Paulo</xLocEmi><nNFSe>1234</nNFSe><cStat>100</cStat><dhProc>2026-12-10T09:31:00-03:00</dhProc>
  <emit><CNPJ>${g.cnpj}</CNPJ><xNome>Clínica Exemplo Ltda</xNome></emit>
  <valores><vBC>300.00</vBC><pAliqAplic>2.00</pAliqAplic><vISSQN>${g.vISS}</vISSQN><vLiq>300.00</vLiq></valores>
  ${nfseIbs}
  <DPS versao="1.01"><infDPS Id="DPS1"><dhEmi>${g.dhEmi}</dhEmi><dCompet>2026-12-10</dCompet>
    <prest><CNPJ>${g.cnpj}</CNPJ><regTrib><opSimpNac>1</opSimpNac></regTrib></prest>
    <toma>${g.toma}</toma>
    <serv><cServ><cTribNac>${g.tribNac}</cTribNac><xDescServ>Consulta médica</xDescServ><cNBS>${g.nbs}</cNBS></cServ></serv>
    <valores><vServPrest><vServ>${g.vServ}</vServ></vServPrest><trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>${g.tpRet}</tpRetISSQN></tribMun></trib></valores>
    ${dpsIbs}
  </infDPS></DPS>
</infNFSe></NFSe>`;
}

const v = (inicio = "2026-01-01", fim: string | null = null) => ({ inicio, fim });
const bruto: TabelasBrutas = {
  nbs: [
    { codigo: "123012100", descricao: "Serviços de clínica médica", ...v() },
    { codigo: "111", descricao: "Consultoria", ...v() },
  ],
  classif: [
    { nbs: "123012100", itemLc116: "4.03", cclasstrib: "200029", ...v() },
    { nbs: "111", itemLc116: "17.01", cclasstrib: "000001", ...v() },
  ],
  cclasstrib: [
    { codigo: "200029", cst: "200", ...v() },
    { codigo: "000001", cst: "000", ...v() },
  ],
  reducoes: [
    { cclasstrib: "200029", tributo: "CBS", percentual: 60, ...v() },
    { cclasstrib: "200029", tributo: "IBS_UF", percentual: 60, ...v() },
    { cclasstrib: "200029", tributo: "IBS_MUN", percentual: 60, ...v() },
  ],
  aliquotas: [
    { tributo: "CBS", aliquota: 0.9, ...v("2026-01-01", "2026-12-31") },
    { tributo: "IBS_UF", aliquota: 0.1, ...v("2026-01-01", "2026-12-31") },
    { tributo: "IBS_MUN", aliquota: 0, ...v("2026-01-01", "2026-12-31") },
    { tributo: "CBS", aliquota: 8.8, ...v("2027-01-01") },
  ],
};
const ler = (xml: string): NotaLida => {
  const [n] = lerNfses(xml);
  return n;
};
const conferir = (n: NotaLida, extra: Partial<Parameters<typeof conferirNota>[1]> = {}) =>
  conferirNota(n, { regime: "PRESUMIDO", fichas: null, ...extra }, tabelasNaData(bruto, n.emissao));

describe("lerNfses", () => {
  it("lê a NFS-e nacional com o grupo IBS/CBS, em centavos", () => {
    const n = ler(nfse({}));
    expect(n).toMatchObject({
      modelo: "NFSE",
      chave: "35503082200000000000000000000000001234567890123",
      numero: "1234",
      emissao: "2026-12-10",
      prestadorDocumento: "11222333000181",
      tomadorTipo: "PF",
      tomadorDocumento: null, // CPF de paciente não é guardado
      tomadorNome: null,
      descricao: "Consulta médica",
      nbs: "123012100",
      itemLc116: "4.03",
      valorServicoCentavos: 30000,
      issCentavos: 600,
      issRetido: false,
      temGrupoIbsCbs: true,
      cst: "200",
      cclasstrib: "200029",
      baseCentavos: 30000,
      cbsCentavos: 108,
      ibsUfCentavos: 12,
      ibsMunCentavos: 0,
      aliquotaCbsBp: 90,
      reducaoCbsBp: 6000,
    });
  });

  it("tomador empresa fica com CNPJ e nome; ISS retido pelo tomador", () => {
    const n = ler(nfse({ toma: "<CNPJ>99888777000100</CNPJ><xNome>Empresa Convênio SA</xNome>", tpRet: "2" }));
    expect(n).toMatchObject({ tomadorTipo: "PJ", tomadorDocumento: "99888777000100", tomadorNome: "Empresa Convênio SA", issRetido: true });
  });

  it("nota sem o grupo IBS/CBS", () => {
    const n = ler(nfse({ ibscbs: false }));
    expect(n.temGrupoIbsCbs).toBe(false);
    expect(n.cclasstrib).toBeNull();
    expect(n.cbsCentavos).toBe(0);
  });

  it("vários XMLs num arquivo e prefixo de namespace", () => {
    const um = nfse({}).replace(/<\?xml[^>]*\?>/, "");
    const dois = nfse({ id: "NFS35503082200000000000000000000000001234567890999" }).replace(/<\?xml[^>]*\?>/, "");
    expect(lerNfses(`<lote>${um}${dois}</lote>`)).toHaveLength(2);
    const ns = nfse({}).replace(/<(\/?)([A-Za-z])/g, "<$1n:$2").replace('n:NFSe xmlns="', 'n:NFSe xmlns:n="');
    expect(ler(ns).cclasstrib).toBe("200029");
  });

  it("recusa DOCTYPE (entidades) e arquivo que não é NFS-e", () => {
    expect(() => lerNfses(`<!DOCTYPE x [<!ENTITY a "b">]><NFSe/>`)).toThrow(/DOCTYPE/);
    expect(lerNfses("<nfeProc><NFe/></nfeProc>")).toEqual([]);
  });
});

describe("tabelasNaData", () => {
  it("pega a alíquota e a redução vigentes na data da nota", () => {
    expect(tabelasNaData(bruto, "2026-12-10").aliquotaBp).toEqual({ CBS: 90, IBS_UF: 10, IBS_MUN: 0 });
    expect(tabelasNaData(bruto, "2027-03-01").aliquotaBp.CBS).toBe(880);
    expect(tabelasNaData(bruto, "2026-12-10").reducaoPorTributoBp["200029"]).toEqual({ CBS: 6000, IBS_UF: 6000, IBS_MUN: 6000 });
    expect(tabelasNaData(bruto, "2026-12-10").reducaoBp["200029"]).toBe(6000);
  });
});

describe("conferirNota", () => {
  it("nota certa não tem achado (valor igual ao da calculadora)", () => {
    expect(conferir(ler(nfse({})))).toEqual([]);
  });

  it("sem o grupo IBS/CBS: erro fora do Simples, alerta no Simples (opcional em 2026)", () => {
    const n = ler(nfse({ ibscbs: false }));
    expect(conferir(n)[0]).toMatchObject({ regra: "SEM_GRUPO_IBSCBS", nivel: "ERRO" });
    expect(conferir(n, { regime: "SIMPLES" })[0]).toMatchObject({ regra: "SEM_GRUPO_IBSCBS", nivel: "ALERTA" });
  });

  it("consulta emitida em 000001: pagando a mais, em R$ sobre a base da nota", () => {
    const a = conferir(ler(nfse({ cst: "000", cclass: "000001", pRedCBS: "0", pRedUF: "0", vCBS: "2.70", vIBSUF: "0.30" })));
    const m = a.find((x) => x.regra === "PAGANDO_A_MAIOR")!;
    expect(m.nivel).toBe("ERRO");
    expect(m.impactoCentavos).toBe(180); // R$ 300 × 1% × 60%
    expect(a.some((x) => x.regra === "VALOR_DIVERGENTE")).toBe(false); // a conta da nota está certa para o código usado
  });

  it("CST que não é o da classificação", () => {
    expect(conferir(ler(nfse({ cst: "000" })))[0]).toMatchObject({ regra: "CST_NAO_COMBINA" });
  });

  it("valor destacado diferente do recalculado", () => {
    const [a] = conferir(ler(nfse({ vCBS: "2.70" })));
    expect(a).toMatchObject({ regra: "VALOR_DIVERGENTE", impactoCentavos: 162 });
    expect(a.texto).toMatch(/CBS/);
    // 1 centavo de arredondamento passa
    expect(conferir(ler(nfse({ vCBS: "1.09" })))).toEqual([]);
  });

  it("alíquota diferente da de referência da data", () => {
    expect(conferir(ler(nfse({ pCBS: "0.50" })))[0]).toMatchObject({ regra: "ALIQUOTA_DIVERGENTE" });
  });

  it("base maior que o valor do serviço", () => {
    expect(conferir(ler(nfse({ vBC: "400.00", vCBS: "1.44", vIBSUF: "0.16" })))[0]).toMatchObject({ regra: "BASE_MAIOR_QUE_SERVICO" });
  });

  it("compara com a ficha conferida da NBS", () => {
    const fichas = new Map([["123012100", new Set(["200029"])]]);
    expect(conferir(ler(nfse({})), { fichas })).toEqual([]);
    const outra = new Map([["123012100", new Set(["200052"])]]);
    expect(conferir(ler(nfse({})), { fichas: outra })[0]).toMatchObject({ regra: "FICHA_DIVERGENTE", nivel: "ALERTA" });
    expect(conferir(ler(nfse({})), { fichas: new Map() })[0]).toMatchObject({ regra: "SEM_FICHA", nivel: "ALERTA" });
  });
});
