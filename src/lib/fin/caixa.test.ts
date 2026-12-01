import { describe, expect, it } from "vitest";
import { combinarLeitura, sugestaoTitulo, transicaoDocumento, tipoPorArquivo } from "./caixa";
import { lerBoleto } from "./boleto";

const BB = "00190500954014481606906809350314337370000000100";
const ARREC = "836200000005667800481000180975657313001589636081";

describe("combinarLeitura", () => {
  it("boleto bancário lido por algoritmo: confiança alta, nada faltando", () => {
    const b = lerBoleto(BB, "2007-12-01");
    const r = combinarLeitura({ boleto: b.ok ? b : null, ia: { emissorNome: "Energia SA", emissorCnpj: "11.222.333/0001-81" } });
    expect(r.extraido).toMatchObject({ tipo: "BOLETO", valorCentavos: 100, vencimento: "2007-12-31", linhaDigitavel: BB, emissorCnpj: "11222333000181", emissorNome: "Energia SA" });
    expect(r.extraido.fontes).toMatchObject({ valor: "ALGORITMO", vencimento: "ALGORITMO" });
    expect(r.confiancaBp).toBeGreaterThanOrEqual(9000);
    expect(r.faltando).toEqual([]);
  });

  it("conta de consumo: valor do algoritmo, vencimento da IA, confiança média", () => {
    const b = lerBoleto(ARREC);
    const r = combinarLeitura({ boleto: b.ok ? b : null, ia: { vencimento: "2026-12-10", valorCentavos: 9999 } });
    expect(r.extraido.valorCentavos).toBe(6678); // o algoritmo vence a IA
    expect(r.extraido.vencimento).toBe("2026-12-10");
    expect(r.extraido.fontes).toMatchObject({ valor: "ALGORITMO", vencimento: "IA" });
    expect(r.confiancaBp).toBeLessThan(9000);
    expect(r.confiancaBp).toBeGreaterThanOrEqual(6000);
    expect(r.avisos.join(" ")).toMatch(/IA leu R\$ 99,99/);
  });

  it("NFS-e recebida (XML): emissor, número, emissão e valor", () => {
    const r = combinarLeitura({
      nota: { numero: "123", emissao: "2026-11-30", prestadorDocumento: "11222333000181", valorServicoCentavos: 150000, descricao: "Manutenção do ar" },
    });
    expect(r.extraido).toMatchObject({ tipo: "NFSE", numero: "123", emissao: "2026-11-30", emissorCnpj: "11222333000181", valorCentavos: 150000 });
    expect(r.faltando).toEqual(["vencimento"]);
    expect(r.confiancaBp).toBeGreaterThanOrEqual(8000);
  });

  it("só IA: confiança baixa; nada lido → zero e lista o que falta", () => {
    expect(combinarLeitura({ ia: { valorCentavos: 5000, vencimento: "2026-12-10" } }).confiancaBp).toBeLessThan(7000);
    const vazio = combinarLeitura({});
    expect(vazio.confiancaBp).toBe(0);
    expect(vazio.faltando).toEqual(["valor", "vencimento"]);
  });

  it("CNPJ inválido da IA é descartado (não casa com fornecedor errado)", () => {
    expect(combinarLeitura({ ia: { emissorCnpj: "11.111.111/1111-11" } }).extraido.emissorCnpj).toBeUndefined();
  });
});

describe("sugestaoTitulo", () => {
  const contrapartes = [{ id: "c1", documento: "11222333000181" }];

  it("casa o fornecedor pelo CNPJ e preenche a conta em rascunho", () => {
    const b = lerBoleto(BB, "2007-12-01");
    const { extraido } = combinarLeitura({ boleto: b.ok ? b : null, ia: { emissorCnpj: "11222333000181", emissorNome: "Energia SA" } });
    const s = sugestaoTitulo(extraido, contrapartes, "2007-12-05");
    expect(s).toMatchObject({
      descricao: "Energia SA",
      contraparteId: "c1",
      valorCentavos: 100,
      vencimento: "2007-12-31",
      emissao: "2007-12-05",
      competencia: "2007-12",
      linhaDigitavel: BB,
      forma: "BOLETO",
    });
  });

  it("nota fiscal: competência = mês da emissão; descrição com o número", () => {
    const { extraido } = combinarLeitura({ nota: { numero: "77", emissao: "2026-11-30", prestadorDocumento: "99999999000191", valorServicoCentavos: 5000, descricao: null } });
    const s = sugestaoTitulo(extraido, contrapartes, "2026-12-01");
    expect(s).toMatchObject({ contraparteId: null, competencia: "2026-11", emissao: "2026-11-30", documentoNumero: "77", descricao: "NFS-e 77", vencimento: "2026-11-30" });
  });
});

describe("transicaoDocumento", () => {
  it("caminho da caixa", () => {
    expect(transicaoDocumento("RECEBIDO", "ler")).toEqual({ ok: true, destino: "LIDO" });
    expect(transicaoDocumento("LIDO", "pedir_info")).toEqual({ ok: true, destino: "PENDENTE_INFO" });
    expect(transicaoDocumento("PENDENTE_INFO", "responder")).toEqual({ ok: true, destino: "LIDO" });
    expect(transicaoDocumento("LIDO", "classificar")).toEqual({ ok: true, destino: "CLASSIFICADO" });
    expect(transicaoDocumento("LIDO", "descartar")).toEqual({ ok: true, destino: "DESCARTADO" });
    expect(transicaoDocumento("DESCARTADO", "restaurar")).toEqual({ ok: true, destino: "LIDO" });
  });
  it("classificado e duplicado não voltam por aqui", () => {
    expect(transicaoDocumento("CLASSIFICADO", "descartar").ok).toBe(false);
    expect(transicaoDocumento("DUPLICADO", "classificar").ok).toBe(false);
  });
});

describe("tipoPorArquivo", () => {
  it("aceita foto, PDF e XML; recusa o resto e arquivo grande", () => {
    expect(tipoPorArquivo({ name: "boleto.jpg", type: "image/jpeg", size: 1000 })).toEqual({ ok: true, formato: "IMAGEM" });
    expect(tipoPorArquivo({ name: "nota.xml", type: "text/xml", size: 1000 })).toEqual({ ok: true, formato: "XML" });
    expect(tipoPorArquivo({ name: "nota.XML", type: "", size: 1000 })).toEqual({ ok: true, formato: "XML" });
    expect(tipoPorArquivo({ name: "b.pdf", type: "application/pdf", size: 1000 })).toEqual({ ok: true, formato: "PDF" });
    expect(tipoPorArquivo({ name: "a.exe", type: "application/x-msdownload", size: 10 }).ok).toBe(false);
    expect(tipoPorArquivo({ name: "b.pdf", type: "application/pdf", size: 30 * 1024 * 1024 }).ok).toBe(false);
  });
});
