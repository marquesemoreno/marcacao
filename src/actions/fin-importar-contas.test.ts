import { beforeEach, describe, expect, it, vi } from "vitest";

/** 3d-2: só as linhas pedidas e ainda novas viram conta, pelo salvarTitulo; a pagar vai pela alçada. */

const m = vi.hoisted(() => ({
  prisma: {
    finContraparte: { findMany: vi.fn() },
    finPlanoConta: { findMany: vi.fn() },
    finTitulo: { findMany: vi.fn() },
    finMapeamentoConta: { findMany: vi.fn() },
  },
  resolveFinEntidade: vi.fn(),
  recordAudit: vi.fn(),
  salvarTitulo: vi.fn(),
  acaoTitulo: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("@/lib/fin/plano-entidade", () => ({ planoDe: async () => "plano-1" }));
vi.mock("@/lib/token-crypto", () => ({ decryptToken: (s: string) => s }));
vi.mock("./fin-titulos", () => ({ salvarTitulo: m.salvarTitulo, acaoTitulo: m.acaoTitulo }));

import { conferirImportacaoContas, importarContas } from "./fin-importar-contas";

const CSV = "descricao;contato;vencimento;valor;conta;documento\nLuz;Limpeza;10/01/2027;100,00;4.2.04;NF1\nÁgua;Limpeza;11/01/2027;50,00;4.2.04;\nGrupo;;10/01/2027;10,00;4.2;\nVelha;Limpeza;05/01/2027;70,00;4.2.04;X";

beforeEach(() => {
  vi.clearAllMocks();
  m.resolveFinEntidade.mockResolvedValue({ entidadeId: "ent-1", userId: "u1", clinicId: "c1", escritorioId: null, viaBpo: false, papel: "GESTOR" });
  m.recordAudit.mockResolvedValue(undefined);
  m.prisma.finContraparte.findMany.mockResolvedValue([{ id: "c-limp", nome: "Limpeza", documento: null, cpfCifrado: null, contaPadraoId: null, centroPadraoId: "cc-1" }]);
  m.prisma.finPlanoConta.findMany.mockResolvedValue([
    { id: "p-luz", codigo: "4.2.04", grupoDre: "DESPESA_OCUPACAO", aceitaLancamento: true, ativo: true },
    { id: "p-grupo", codigo: "4.2", grupoDre: "DESPESA_OCUPACAO", aceitaLancamento: false, ativo: true },
  ]);
  m.prisma.finTitulo.findMany.mockResolvedValue([{ contraparteId: "c-limp", documentoNumero: "x", valorCentavos: BigInt(7000), parcelas: [{ vencimento: new Date("2027-01-05T00:00:00Z") }] }]);
  m.prisma.finMapeamentoConta.findMany.mockResolvedValue([]);
  m.salvarTitulo.mockImplementation(async (i: { descricao: string }) => ({ ok: true, id: `t-${i.descricao}` }));
  m.acaoTitulo.mockImplementation(async (id: string) => ({ ok: true, etapa: id === "t-Luz" ? "APROVADO" : "AGUARDANDO_APROVACAO" }));
});

describe("importar contas em aberto", () => {
  it("conferência: grupo do plano é erro, conta já lançada fica de fora", async () => {
    const r = await conferirImportacaoContas(CSV, "PAGAR");
    expect(r.linhas.map((l) => [l.n, l.status])).toEqual([
      [2, "NOVO"],
      [3, "NOVO"],
      [4, "ERRO"],
      [5, "JA_EXISTE"],
    ]);
    expect(m.prisma.finTitulo.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "ent-1", natureza: "PAGAR", etapa: { not: "CANCELADO" } });
  });

  it("a pagar: grava só as linhas pedidas que estão novas, com origem da planilha, e envia pela alçada", async () => {
    const r = await importarContas(CSV, "PAGAR", "lote-abc1", [2, 4, 5]);
    expect(r).toEqual({ ok: true, criadas: 1, aprovadas: 1, falhas: [] });
    expect(m.salvarTitulo).toHaveBeenCalledTimes(1);
    expect(m.salvarTitulo.mock.calls[0][0]).toMatchObject({
      natureza: "PAGAR",
      descricao: "Luz",
      contraparteId: "c-limp",
      vencimento: "2027-01-10",
      valorCentavos: 10_000,
      competenciaInicio: "2027-01",
      meses: 1,
      linhas: [{ contaId: "p-luz", centroCustoId: "cc-1", bp: 10_000, valor: null }],
      planilha: { lote: "lote-abc1", linha: 2 },
    });
    expect(m.acaoTitulo).toHaveBeenCalledWith("t-Luz", "enviar_aprovacao", {}, undefined);
  });

  it("a receber não passa pela aprovação; falha de uma linha não para as outras", async () => {
    m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "p-rec", codigo: "1.5", grupoDre: "RECEITA_BRUTA", aceitaLancamento: true, ativo: true }]);
    m.salvarTitulo.mockResolvedValueOnce({ ok: false, error: "Fornecedor não encontrado." });
    const csv = "descricao;vencimento;valor;conta\nA;10/01/2027;10,00;1.5\nB;11/01/2027;20,00;1.5";
    expect(await importarContas(csv, "RECEBER", "lote-abc2", [2, 3])).toEqual({ ok: true, criadas: 1, aprovadas: 0, falhas: [{ n: 2, erro: "Fornecedor não encontrado." }] });
    expect(m.acaoTitulo).not.toHaveBeenCalled();
  });

  it("recusa lote inválido e mais de 25 linhas por chamada", async () => {
    expect(await importarContas(CSV, "PAGAR", "../x", [2])).toEqual({ ok: false, error: "Pedido inválido." });
    expect(await importarContas(CSV, "PAGAR", "lote-abc1", Array.from({ length: 26 }, (_, i) => i))).toEqual({ ok: false, error: "Pedido inválido." });
    expect(m.salvarTitulo).not.toHaveBeenCalled();
  });
});
