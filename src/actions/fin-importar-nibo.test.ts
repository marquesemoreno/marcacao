import { beforeEach, describe, expect, it, vi } from "vitest";

/** Importação do Nibo: liga categorias, cria o que falta e lança cada Id uma vez pelo salvarTitulo. */

const m = vi.hoisted(() => ({
  prisma: {
    finContraparte: { findMany: vi.fn(), createMany: vi.fn() },
    finCentroCusto: { findMany: vi.fn(), createMany: vi.fn() },
    finPlanoConta: { findMany: vi.fn() },
    finTitulo: { findMany: vi.fn() },
    finMapeamentoConta: { findMany: vi.fn(), upsert: vi.fn() },
    $transaction: vi.fn(),
  },
  resolveFinEntidade: vi.fn(),
  recordAudit: vi.fn(),
  salvarTitulo: vi.fn(),
  acaoTitulo: vi.fn(),
  chartDe: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("@/lib/fin/plano-entidade", () => ({ planoDe: async () => "plano-1", chartDe: m.chartDe }));
vi.mock("@/lib/token-crypto", () => ({ decryptToken: (s: string) => s, encryptToken: (s: string) => `cif:${s}` }));
vi.mock("./fin-titulos", () => ({ salvarTitulo: m.salvarTitulo, acaoTitulo: m.acaoTitulo }));

import { conferirImportacaoNibo, importarNibo, salvarCategoriasNibo } from "./fin-importar-nibo";

const CAB = "Id;Vencimento;CPF/CNPJ;Nome;Descrição;Categoria;Centro de Custo;Valor categoria/centro de custo\n";
const CSV = CAB + "1;10/01/2027;;Cia de Luz;Luz;Energia;;-100,00\n2;11/01/2027;111.444.777-35;Novo Ltda;Obra;Energia;Filial Sul;-50,00\n3;12/01/2027;;Cia de Luz;Café;Copa;;-9,00\n4;12/01/2027;;Cia de Luz;Velha;Energia;;-9,00";
const CONTAS = [
  { id: "p-luz", codigo: "4.2.04", nome: "Energia elétrica", grupoDre: "DESPESA_OCUPACAO", aceitaLancamento: true, ativo: true },
  { id: "p-rec", codigo: "1.5", nome: "Outras receitas", grupoDre: "RECEITA_BRUTA", aceitaLancamento: true, ativo: true },
  { id: "p-cons", codigo: "1.1", nome: "Consultas", grupoDre: "RECEITA_BRUTA", aceitaLancamento: true, ativo: true },
];

beforeEach(() => {
  vi.resetAllMocks();
  m.resolveFinEntidade.mockResolvedValue({ entidadeId: "ent-1", userId: "u1", clinicId: "c1", escritorioId: null, viaBpo: false, papel: "GESTOR" });
  m.recordAudit.mockResolvedValue(undefined);
  m.chartDe.mockResolvedValue(CONTAS.map((c) => ({ ...c, tipoFluxo: null, palavrasChave: c.id === "p-luz" ? ["copa"] : [] })));
  m.prisma.finContraparte.findMany.mockResolvedValue([{ id: "c-luz", nome: "Cia de Luz", documento: null, cpfCifrado: null }]);
  m.prisma.finCentroCusto.findMany.mockResolvedValue([]);
  m.prisma.finPlanoConta.findMany.mockResolvedValue(CONTAS);
  m.prisma.finTitulo.findMany.mockResolvedValue([{ origem: "NIBO", origemId: "PAGAR:4", etapa: "CANCELADO", contraparteId: "c-luz", documentoNumero: null, valorCentavos: BigInt(900), parcelas: [] }]);
  m.prisma.finMapeamentoConta.findMany.mockImplementation(async ({ where }: { where: { origem?: string } }) =>
    [
      { origem: "NIBO", contaOrigemId: "PAGAR:energia", planoCodigo: "4.2.04" },
      { origem: "NIBO", contaOrigemId: "RECEBER:copa", planoCodigo: "1.5" },
      { origem: "ERP", contaOrigemId: "9", planoCodigo: "1.1" },
    ].filter((l) => !where.origem || l.origem === where.origem),
  );
  m.salvarTitulo.mockImplementation(async (i: { descricao: string }) => ({ ok: true, id: `t-${i.descricao}` }));
  m.acaoTitulo.mockResolvedValue({ ok: true, etapa: "AGUARDANDO_APROVACAO" });
});

describe("conferir", () => {
  it("mostra situação, categorias com sugestão, contas que servem e o que será criado", async () => {
    const r = await conferirImportacaoNibo(CSV, "PAGAR");
    expect(r.linhas.map((l) => [l.n, l.status])).toEqual([
      [2, "NOVO"],
      [3, "NOVO"],
      [4, "ERRO"],
      [5, "JA_EXISTE"],
    ]);
    expect(r.categorias).toEqual([
      { chave: "energia", nome: "Energia", contas: 3, planoCodigo: "4.2.04", sugestao: null },
      { chave: "copa", nome: "Copa", contas: 1, planoCodigo: null, sugestao: "4.2.04" },
    ]);
    expect(r.opcoes).toEqual([{ codigo: "4.2.04", nome: "Energia elétrica" }]);
    expect([r.contatosNovos, r.centrosNovos]).toEqual([1, 1]);
    expect(JSON.stringify(r)).not.toContain("11144477735");
    expect(m.prisma.finContraparte.createMany).not.toHaveBeenCalled();
  });
});

describe("salvar categorias", () => {
  it("guarda por empresa e por lado", async () => {
    expect(await salvarCategoriasNibo("PAGAR", [{ nome: "Copa", planoCodigo: "4.2.04" }])).toEqual({ ok: true });
    expect(m.prisma.finMapeamentoConta.upsert.mock.calls[0][0]).toMatchObject({
      where: { entidadeId_origem_contaOrigemId: { entidadeId: "ent-1", origem: "NIBO", contaOrigemId: "PAGAR:copa" } },
      create: { planoCodigo: "4.2.04", contaOrigemNome: "Copa", updatedByUserId: "u1" },
    });
  });

  it("recusa receita em conta a pagar, receita que já vem do ERP e conta inexistente", async () => {
    for (const [lado, codigo] of [
      ["PAGAR", "1.5"],
      ["RECEBER", "1.1"],
      ["RECEBER", "4.2.04"],
      ["PAGAR", "9.9"],
    ] as const)
      expect(await salvarCategoriasNibo(lado, [{ nome: "Copa", planoCodigo: codigo }])).toMatchObject({ ok: false });
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("importar", () => {
  it("cria contato e centro que faltam só das linhas pedidas, relê e lança com a origem do Nibo", async () => {
    m.prisma.finContraparte.createMany.mockImplementation(async () => {
      m.prisma.finContraparte.findMany.mockResolvedValue([
        { id: "c-luz", nome: "Cia de Luz", documento: null, cpfCifrado: null },
        { id: "c-novo", nome: "Novo Ltda", documento: null, cpfCifrado: "11144477735" },
      ]);
      return { count: 1 };
    });
    m.prisma.finCentroCusto.createMany.mockImplementation(async () => {
      m.prisma.finCentroCusto.findMany.mockResolvedValue([{ id: "cc-sul", nome: "Filial Sul" }]);
      return { count: 1 };
    });
    expect(await importarNibo(CSV, "PAGAR", [3, 4, 5])).toEqual({ ok: true, criadas: 1, aprovadas: 0, falhas: [] });
    expect(m.prisma.finContraparte.createMany.mock.calls[0][0].data).toEqual([{ entidadeId: "ent-1", tipo: "FORNECEDOR", nome: "Novo Ltda", cpfCifrado: "cif:11144477735", cpfFinal: "35" }]);
    expect(m.prisma.finCentroCusto.createMany.mock.calls[0][0].data).toEqual([{ entidadeId: "ent-1", nome: "Filial Sul", tipo: "SETOR" }]);
    expect(m.salvarTitulo).toHaveBeenCalledTimes(1);
    expect(m.salvarTitulo.mock.calls[0][0]).toMatchObject({
      natureza: "PAGAR",
      contraparteId: "c-novo",
      valorCentavos: 5000,
      linhas: [{ contaId: "p-luz", centroCustoId: "cc-sul", bp: null, valor: 5000 }],
      nibo: "PAGAR:2",
    });
    expect(m.acaoTitulo).toHaveBeenCalledWith("t-Obra", "enviar_aprovacao", {}, undefined);
  });

  it("nada a criar: não mexe em contatos; a receber não vai para aprovação", async () => {
    const csv = CAB + "8;10/01/2027;;Cia de Luz;Aluguel;Copa;;30,00";
    expect(await importarNibo(csv, "RECEBER", [2])).toEqual({ ok: true, criadas: 1, aprovadas: 0, falhas: [] });
    expect(m.prisma.finContraparte.createMany).not.toHaveBeenCalled();
    expect(m.acaoTitulo).not.toHaveBeenCalled();
  });

  it("empresa com escritório: a gestão é recusada antes de criar qualquer coisa", async () => {
    m.resolveFinEntidade.mockResolvedValue({ entidadeId: "ent-1", userId: "u1", clinicId: "c1", escritorioId: "esc", viaBpo: false, papel: "GESTOR" });
    expect(await importarNibo(CSV, "PAGAR", [3])).toMatchObject({ ok: false });
    expect(m.prisma.finContraparte.createMany).not.toHaveBeenCalled();
    expect(m.salvarTitulo).not.toHaveBeenCalled();
  });

  it("recusa mais de 25 por chamada; conta que falha aparece com o motivo", async () => {
    expect(await importarNibo(CSV, "PAGAR", Array.from({ length: 26 }, (_, i) => i))).toEqual({ ok: false, error: "Pedido inválido." });
    m.salvarTitulo.mockResolvedValueOnce({ ok: false, error: "Mês fechado." });
    expect(await importarNibo(CSV, "PAGAR", [2])).toEqual({ ok: true, criadas: 0, aprovadas: 0, falhas: [{ n: 2, erro: "Mês fechado." }] });
  });
});
