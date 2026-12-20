import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { lerCsv } from "./planilha";
import { ehXlsx, xlsxParaCsv } from "./xlsx";

/** O Excel vira o mesmo texto CSV que o importador já lê: nº da linha, data e centavos preservados. */

const xlsx = (folha: string, extra: Record<string, string> = {}) =>
  zipSync(Object.fromEntries(Object.entries({ "xl/worksheets/sheet1.xml": folha, ...extra }).map(([k, v]) => [k, strToU8(v)])));

describe("xlsxParaCsv", () => {
  it("textos compartilhados e embutidos, número com vírgula, data pelo estilo e coluna pulada", () => {
    const bytes = xlsx(
      `<worksheet><sheetData>
        <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Valor</t></is></c><c r="D1" t="str"><v>Obs</v></c></row>
        <row r="2"><c r="A2"><v>12345678</v></c><c r="B2" s="1"><v>46397</v></c><c r="C2"><v>-1234.5</v></c></row>
        <row r="4"><c r="A4"><v>1.2E3</v></c><c r="B4" s="2"><v>46398</v></c><c r="D4" t="s"><v>2</v></c></row>
      </sheetData></worksheet>`,
      {
        "xl/sharedStrings.xml": `<sst><si><t>Id</t></si><si><r><t>Ven</t></r><r><t xml:space="preserve">cimento</t></r></si><si><t>Luz &amp; "água"; casa\nnova</t></si></sst>`,
        "xl/styles.xml": `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>`,
      },
    );
    expect(ehXlsx(bytes)).toBe(true);
    expect(lerCsv(xlsxParaCsv(bytes))).toEqual({
      colunas: ["id", "vencimento", "valor", "obs"],
      linhas: [
        { n: 2, campos: { id: "12345678", vencimento: "10/01/2027", valor: "-1234,50", obs: "" } },
        { n: 4, campos: { id: "1200", vencimento: "11/01/2027", valor: "", obs: 'Luz & "água"; casa nova' } },
      ],
    });
  });

  it("aceita as tags com prefixo (x:row) que alguns geradores gravam", () => {
    const bytes = xlsx(`<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Nome</x:t></x:is></x:c></x:row><x:row r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>Ana</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>`);
    expect(lerCsv(xlsxParaCsv(bytes)).linhas).toEqual([{ n: 2, campos: { nome: "Ana" } }]);
  });

  it("zip que não é planilha e Excel antigo dão motivo claro", () => {
    expect(() => xlsxParaCsv(zipSync({ "a.txt": strToU8("x") }))).toThrow(/não parece uma planilha/i);
    expect(() => xlsxParaCsv(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).toThrow(/\.xlsx/);
    expect(ehXlsx(strToU8("descricao;valor"))).toBe(false);
  });
});
