import { describe, expect, it } from "vitest";
import { chaveConta } from "./importar-contas";
import { chaveCategoria, conferirNibo, ehNibo, origemNibo, type BaseNibo } from "./importar-nibo";
import { lerCsv } from "./planilha";

/** Contas em aberto exportadas do Nibo: uma linha por categoria × centro de custo, agrupadas pelo Id. */

const CAB = "Id;Vencimento;Competência;Previsto para;CPF/CNPJ;Nome;Descrição;Referência;Categoria;Centro de Custo;Valor categoria/centro de custo;Banco\n";
const base = (b: Partial<BaseNibo> = {}): BaseNibo => ({
  natureza: "PAGAR",
  categorias: new Map<string, { id: string } | { erro: string }>([
    ["salarios", { id: "p-sal" }],
    ["horas extras", { id: "p-he" }],
    ["energia", { id: "p-luz" }],
    ["luz antiga", { id: "p-luz" }],
  ]),
  contatos: [{ id: "c-ana", nome: "Ana Lima", documento: null }, { id: "c-cia", nome: "Cia de Luz", documento: "11222333000181" }],
  centros: [{ id: "cc-adm", nome: "Administrativo" }],
  importados: new Set(),
  existentes: new Set(),
  ...b,
});
const conf = (linhas: string, b?: Partial<BaseNibo>, cab = CAB) => conferirNibo(lerCsv(cab + linhas), base(b));

describe("conferirNibo", () => {
  it("reconhece o arquivo do Nibo e não confunde com o nosso modelo", () => {
    expect(ehNibo(lerCsv(CAB))).toBe(true);
    expect(ehNibo(lerCsv("descricao;contato;vencimento;valor;conta\n"))).toBe(false);
  });

  it("linhas do mesmo Id viram uma conta só, com rateio e valor positivo", () => {
    const r = conf("77;10/01/2027;05/12/2026;10/01/2027;;Ana Lima;Folha dez;REF 1;Salários;administrativo;-1.000,00;Banco\n77;10/01/2027;05/12/2026;10/01/2027;;Ana Lima;Folha dez;REF 1;Horas Extras;;-250,50;Banco");
    expect(r.erro).toBeNull();
    expect(r.linhas).toEqual([
      {
        n: 2,
        status: "NOVO",
        descricao: "Folha dez",
        dados: {
          id: "77",
          descricao: "Folha dez",
          contato: { id: "c-ana" },
          vencimento: "2027-01-10",
          emissao: "2026-12-05",
          competencia: "2026-12",
          valorCentavos: 125050,
          documentoNumero: "REF 1",
          rateio: [
            { contaId: "p-sal", centro: { id: "cc-adm" }, valor: 100000 },
            { contaId: "p-he", centro: null, valor: 25050 },
          ],
        },
      },
    ]);
  });

  it("categorias ligadas à mesma conta e centro somam numa linha do rateio", () => {
    const r = conf("1;10/01/2027;;;;Ana Lima;Luz;;Energia;;-10,00;\n1;10/01/2027;;;;Ana Lima;Luz;;Luz antiga;;-5,00;");
    expect(r.linhas[0].dados).toMatchObject({ valorCentavos: 1500, competencia: "2027-01", emissao: "2027-01-10", rateio: [{ contaId: "p-luz", centro: null, valor: 1500 }] });
  });

  it("contato: pelo CNPJ, pelo nome, avulso fica sem contato e quem falta é marcado para criar", () => {
    const r = conf(
      [
        "1;10/01/2027;;;11.222.333/0001-81;Outro nome;a;;Energia;;-1,00;",
        "2;10/01/2027;;;;FORNECEDOR AVULSO;b;;Energia;;-1,00;",
        "3;10/01/2027;;;;Novo Ltda;c;;Energia;Filial Sul;-1,00;",
        "4;10/01/2027;;;111.444.777-35;Cia de Luz;d;;Energia;;-1,00;",
      ].join("\n"),
    );
    expect(r.linhas.map((l) => l.dados?.contato)).toEqual([
      { id: "c-cia" },
      null,
      { novo: { nome: "Novo Ltda", documento: null } },
      { novo: { nome: "Cia de Luz", documento: { tipo: "CPF", valor: "11144477735" } } },
    ]);
    expect(r.linhas[2].dados?.rateio[0].centro).toEqual({ novo: "Filial Sul" });
  });

  it("sem descrição usa o nome; categoria sem ligação ou ligada a conta ruim é erro e entra na lista", () => {
    const r = conf("1;10/01/2027;;;;Ana Lima;;;Energia;;-1,00;\n2;10/01/2027;;;;Ana Lima;x;;Café;;-1,00;\n3;10/01/2027;;;;Ana Lima;y;;café;;-1,00;", {
      categorias: new Map<string, { id: string } | { erro: string }>([["energia", { erro: "A conta 4.2.04 está desativada." }]]),
    });
    expect(r.linhas.map((l) => [l.descricao, l.status, l.motivo])).toEqual([
      ["Ana Lima", "ERRO", "A conta 4.2.04 está desativada."],
      ["x", "ERRO", "Ligue a categoria “Café” a uma conta do plano."],
      ["y", "ERRO", "Ligue a categoria “café” a uma conta do plano."],
    ]);
    expect(r.categorias).toEqual([{ chave: "cafe", nome: "Café", contas: 2 }, { chave: "energia", nome: "Energia", contas: 1 }]);
  });

  it("já importada pelo Id ou lançada à mão fica de fora; Ids diferentes iguais no resto são duas contas", () => {
    const l = (id: string, v = "-1,00") => `${id};10/01/2027;;;;Ana Lima;x;;Energia;;${v};`;
    const r = conf([l("1"), l("2"), l("3"), l("4", "-9,00")].join("\n"), {
      importados: new Set([origemNibo("PAGAR", "1")]),
      existentes: new Set([chaveConta("c-ana", "2027-01-10", 900, null)]),
    });
    expect(r.linhas.map((x) => x.status)).toEqual(["JA_EXISTE", "NOVO", "NOVO", "JA_EXISTE"]);
  });

  it("arquivo de contas já pagas é recusado inteiro; uma linha paga no meio é recusada sozinha", () => {
    const cab = CAB.replace("CPF/CNPJ", "Data de pagamento;CPF/CNPJ");
    const l = (id: string, pago: string) => `${id};10/01/2027;;;${pago};;Ana Lima;x;;Energia;;-1,00;`;
    expect(conf([l("1", "10/01/2027"), l("2", "11/01/2027")].join("\n"), {}, cab).erro).toMatch(/já pagas/);
    const r = conf([l("1", "10/01/2027"), l("2", "")].join("\n"), {}, cab);
    expect(r.linhas.map((x) => x.status)).toEqual(["ERRO", "NOVO"]);
  });

  it("arquivo do lado trocado é recusado: a pagar é negativo, a receber é positivo", () => {
    const l = (v: string) => `1;10/01/2027;;;;Ana Lima;x;;Energia;;${v};`;
    expect(conf(l("5,00")).erro).toMatch(/contas a receber/i);
    expect(conf(l("-5,00"), { natureza: "RECEBER" }).erro).toMatch(/contas a pagar/i);
    expect(conf(l("5,00"), { natureza: "RECEBER" }).linhas[0].status).toBe("NOVO");
  });

  it("sinais misturados no mesmo Id, linha sem Id, data ou valor ruim são erro", () => {
    const r = conf(["1;10/01/2027;;;;Ana Lima;a;;Energia;;-5,00;", "1;10/01/2027;;;;Ana Lima;a;;Salários;;2,00;", ";10/01/2027;;;;Ana Lima;b;;Energia;;-5,00;", "3;31/02/2027;;;;Ana Lima;c;;Energia;;-5,00;", "4;10/01/2027;;;;Ana Lima;d;;Energia;;abc;", "5;10/01/2027;99/99/2026;;;Ana Lima;e;;Energia;;-5,00;"].join("\n"));
    expect(r.linhas.map((x) => [x.n, x.status])).toEqual([[2, "ERRO"], [4, "ERRO"], [5, "ERRO"], [6, "ERRO"], [7, "ERRO"]]);
  });

  it("até 1.000 contas por arquivo", () => {
    const l = (n: number) => Array.from({ length: n }, (_, i) => `${i + 1};10/01/2027;;;;Ana Lima;x;;Energia;;-1,00;`).join("\n");
    expect(conf(l(1000)).erro).toBeNull();
    expect(conf(l(1001)).erro).toMatch(/1\.000/);
  });

  it("chaveCategoria ignora acento e maiúsculas", () => expect(chaveCategoria(" Salários ")).toBe("salarios"));
});
