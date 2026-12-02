import { describe, expect, it } from "vitest";
import { decodificarOfx, lerOfx } from "./ofx";

// Extrato fictício no formato SGML (OFX 1.x), como os bancos brasileiros exportam: tags sem fechamento.
const SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
<SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>20261210120000[-3:BRT]<LANGUAGE>POR</SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><TRNUID>1<STATUS><CODE>0<SEVERITY>INFO</STATUS>
<STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>0341<BRANCHID>1234<ACCTID>56789-0<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261201<DTEND>20261210
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261205100000[-3:BRT]
<TRNAMT>-1000.00
<FITID>202612050001
<CHECKNUM>778899
<MEMO>PAG BOLETO ENERGIA SUL
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261206
<TRNAMT>2.350,50
<FITID>202612060002
<NAME>PIX RECEBIDO MARIA
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261207
<TRNAMT>-12.9
<MEMO>TARIFA PACOTE
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>5337.60<DTASOF>20261210</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

describe("lerOfx", () => {
  it("lê conta, período, saldo e as linhas do SGML", () => {
    const r = lerOfx(SGML);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.conta).toEqual({ banco: "0341", agencia: "1234", conta: "56789-0" });
    expect(r.inicio).toBe("2026-12-01");
    expect(r.fim).toBe("2026-12-10");
    expect(r.saldoFinalCentavos).toBe(533_760);
    expect(r.saldoData).toBe("2026-12-10");
    expect(r.linhas).toHaveLength(3);
    expect(r.linhas[0]).toEqual({ fitid: "202612050001", data: "2026-12-05", valorCentavos: -100_000, descricao: "PAG BOLETO ENERGIA SUL", documento: "778899" });
    // vírgula decimal com ponto de milhar
    expect(r.linhas[1]).toMatchObject({ data: "2026-12-06", valorCentavos: 235_050, descricao: "PIX RECEBIDO MARIA", documento: null });
  });

  it("linha sem FITID ganha um identificador estável (reimportar não duplica)", () => {
    const a = lerOfx(SGML);
    const b = lerOfx(SGML);
    if (!a.ok || !b.ok) throw new Error("falhou");
    expect(a.linhas[2].fitid).toMatch(/^sem-fitid:/);
    expect(a.linhas[2].fitid).toBe(b.linhas[2].fitid);
    expect(a.linhas[2].valorCentavos).toBe(-1_290);
  });

  it("lê OFX 2 em XML (tags fechadas)", () => {
    const xml = `<?xml version="1.0"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>001</BANKID><ACCTID>999</ACCTID></BANKACCTFROM><BANKTRANLIST><DTSTART>20261101</DTSTART><DTEND>20261130</DTEND><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261115</DTPOSTED><TRNAMT>-50.00</TRNAMT><FITID>X1</FITID><MEMO>ALUGUEL &amp; CONDOMINIO</MEMO></STMTTRN></BANKTRANLIST><LEDGERBAL><BALAMT>-10.00</BALAMT><DTASOF>20261130</DTASOF></LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const r = lerOfx(xml);
    if (!r.ok) throw new Error(r.erro);
    expect(r.conta).toEqual({ banco: "001", agencia: null, conta: "999" });
    expect(r.linhas).toEqual([{ fitid: "X1", data: "2026-11-15", valorCentavos: -5_000, descricao: "ALUGUEL & CONDOMINIO", documento: null }]);
    expect(r.saldoFinalCentavos).toBe(-1_000);
  });

  it("recusa o que não é extrato", () => {
    expect(lerOfx("nome;valor\nfulano;10").ok).toBe(false);
    expect(lerOfx("<OFX></OFX>")).toEqual({ ok: false, erro: "O arquivo não tem lançamentos de extrato (STMTTRN)." });
    const ruim = SGML.replace("<TRNAMT>-1000.00", "<TRNAMT>mil");
    expect(lerOfx(ruim)).toEqual({ ok: false, erro: "Lançamento 1 com valor ilegível: mil" });
  });
});

describe("decodificarOfx", () => {
  it("usa windows-1252 quando o cabeçalho pede (acentos dos bancos)", () => {
    const bytes = new Uint8Array([...new TextEncoder().encode("CHARSET:1252\n<MEMO>TARIFA SERVI"), 0xc7, 0x4f]); // Ç em 1252
    expect(decodificarOfx(bytes)).toContain("SERVIÇO");
  });
  it("UTF-8 por padrão", () => {
    expect(decodificarOfx(new TextEncoder().encode("<MEMO>AÇÃO"))).toContain("AÇÃO");
  });
});
