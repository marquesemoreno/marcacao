import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

/** Plano de contas da empresa: qual linha vale (modelo × próprio × matriz) e a cópia na
 * primeira edição, que leva os lançamentos da empresa para as contas copiadas. */

const db = vi.hoisted(() => {
  const m = {
    finEntidade: { findUnique: vi.fn(), findMany: vi.fn() },
    finPlanoConta: { findFirst: vi.fn(), findMany: vi.fn(), createManyAndReturn: vi.fn() },
    finTituloRateio: { findMany: vi.fn(), updateMany: vi.fn() },
    finContaObrigatoria: { findMany: vi.fn(), updateMany: vi.fn() },
    finRegraConciliacao: { findMany: vi.fn(), updateMany: vi.fn() },
    finContraparte: { findMany: vi.fn(), updateMany: vi.fn() },
    finRateioModelo: { findMany: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  };
  return m;
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { chartDe, garantirPlanoProprio, planoDe } from "./plano-entidade";
import { DEFAULT_CHART } from "./chart-of-accounts";

const linha = (codigo: string, extra: Record<string, unknown> = {}) => ({
  id: `m-${codigo}`,
  entidadeId: null,
  paiId: null,
  codigo,
  nome: `Conta ${codigo}`,
  grupoDre: "DESPESA_OCUPACAO",
  aceitaLancamento: !["4", "4.2"].includes(codigo),
  origem: "CONECTA",
  origemId: null,
  ativo: true,
  papelSistema: null,
  tipoFluxo: ["4", "4.2"].includes(codigo) ? null : "FIXO",
  palavrasChave: [],
  ...extra,
});
const MODELO = [linha("4.2.01"), linha("4"), linha("4.2"), linha("4.2.09"), linha("8", { grupoDre: "TRANSFERENCIA", papelSistema: null, tipoFluxo: "MOVIMENTACAO" })];

beforeEach(() => {
  for (const [nome, m] of Object.entries(db)) {
    if (nome === "$transaction") continue;
    for (const fn of Object.values(m as Record<string, ReturnType<typeof vi.fn>>)) fn.mockReset();
  }
  db.$transaction.mockReset().mockImplementation((fn: (tx: typeof db) => unknown) => fn(db));
  db.finEntidade.findUnique.mockResolvedValue({ grupoId: null });
  db.finEntidade.findMany.mockResolvedValue([]);
  db.finPlanoConta.findFirst.mockResolvedValue(null);
  db.finPlanoConta.findMany.mockResolvedValue(MODELO);
  db.finPlanoConta.createManyAndReturn.mockImplementation(({ data }: { data: { codigo: string }[] }) => Promise.resolve(data.map((d) => ({ id: `own-${d.codigo}`, codigo: d.codigo }))));
  for (const t of [db.finTituloRateio, db.finContaObrigatoria, db.finRegraConciliacao, db.finContraparte]) t.findMany.mockResolvedValue([]);
  db.finRateioModelo.findMany.mockResolvedValue([]);
});

describe("planoDe", () => {
  it("empresa que ainda não editou o plano usa o modelo (entidadeId null)", async () => {
    expect(await planoDe("ent-1")).toBeNull();
    expect(db.finPlanoConta.findFirst.mock.calls[0][0].where).toEqual({ entidadeId: "ent-1" });
  });

  it("empresa com plano próprio usa o dela", async () => {
    db.finPlanoConta.findFirst.mockResolvedValue({ id: "x" });
    expect(await planoDe("ent-1")).toBe("ent-1");
  });

  it("filial usa o plano da matriz", async () => {
    db.finEntidade.findUnique.mockResolvedValue({ grupoId: "matriz" });
    db.finPlanoConta.findFirst.mockResolvedValue({ id: "x" });
    expect(await planoDe("filial")).toBe("matriz");
    expect(db.finPlanoConta.findFirst.mock.calls[0][0].where).toEqual({ entidadeId: "matriz" });
  });
});

describe("chartDe", () => {
  it("lê as contas do plano que vale (ativas ou não: desativada continua na DRE), em ordem de código", async () => {
    db.finPlanoConta.findFirst.mockResolvedValue({ id: "x" });
    db.finPlanoConta.findMany.mockResolvedValue([linha("4.2.10", { ativo: false }), linha("4.2"), linha("4.2.09")]);
    const chart = await chartDe("ent-1");
    expect(db.finPlanoConta.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "ent-1" });
    expect(chart.map((c) => c.codigo)).toEqual(["4.2", "4.2.09", "4.2.10"]);
    expect(chart[2]).toEqual({ codigo: "4.2.10", nome: "Conta 4.2.10", grupoDre: "DESPESA_OCUPACAO", aceitaLancamento: true, tipoFluxo: "FIXO", palavrasChave: [], ativo: false });
  });

  it("sem nada no banco (plano padrão não gravado), usa o plano do código", async () => {
    db.finPlanoConta.findMany.mockResolvedValue([]);
    expect(await chartDe("ent-1")).toBe(DEFAULT_CHART);
  });
});

describe("garantirPlanoProprio", () => {
  it("já tem plano próprio: não copia nada", async () => {
    db.finPlanoConta.findFirst.mockResolvedValue({ id: "x" });
    expect(await garantirPlanoProprio("ent-1")).toBe("ent-1");
    expect(db.finPlanoConta.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("copia o modelo inteiro para a empresa, nível por nível, ligando cada conta à cópia do pai", async () => {
    await garantirPlanoProprio("ent-1");
    const lotes = db.finPlanoConta.createManyAndReturn.mock.calls.map((c) => c[0].data as { codigo: string; paiId: string | null; entidadeId: string }[]);
    expect(lotes.map((l) => l.map((d) => d.codigo))).toEqual([["4", "8"], ["4.2"], ["4.2.01", "4.2.09"]]);
    const todas = lotes.flat();
    expect(todas.every((d) => d.entidadeId === "ent-1")).toBe(true);
    expect(todas.find((d) => d.codigo === "4.2")?.paiId).toBe("own-4");
    expect(todas.find((d) => d.codigo === "4.2.01")?.paiId).toBe("own-4.2");
    expect(todas.find((d) => d.codigo === "8")).toMatchObject({ paiId: null, grupoDre: "TRANSFERENCIA", tipoFluxo: "MOVIMENTACAO", nome: "Conta 8" });
  });

  it("leva só os lançamentos DA EMPRESA (e das filiais) para as contas copiadas", async () => {
    db.finEntidade.findMany.mockResolvedValue([{ id: "filial-1" }]);
    db.finTituloRateio.findMany.mockResolvedValue([{ contaId: "m-4.2.09" }]);
    db.finContaObrigatoria.findMany.mockResolvedValue([{ contaId: "m-4.2.01" }]);
    db.finRegraConciliacao.findMany.mockResolvedValue([{ despesaContaId: "m-4.2.09" }]);
    db.finContraparte.findMany.mockResolvedValue([{ contaPadraoId: "m-4.2.01" }]);
    db.finRateioModelo.findMany.mockResolvedValue([{ id: "rm1", nome: "padrao:m-4.2.09", contaId: "m-4.2.09", linhas: [{ contaId: "m-4.2.09", centroCustoId: "c1", bp: 10000 }] }]);
    await garantirPlanoProprio("ent-1");

    const ents = { in: ["ent-1", "filial-1"] };
    expect(db.finTituloRateio.findMany.mock.calls[0][0].where).toEqual({ titulo: { entidadeId: ents } });
    expect(db.finContaObrigatoria.findMany.mock.calls[0][0].where).toEqual({ entidadeId: ents });
    expect(db.finRegraConciliacao.findMany.mock.calls[0][0].where).toEqual({ entidadeId: ents, despesaContaId: { not: null } });
    expect(db.finTituloRateio.updateMany.mock.calls).toEqual([[{ where: { contaId: "m-4.2.09", titulo: { entidadeId: ents } }, data: { contaId: "own-4.2.09" } }]]);
    expect(db.finContaObrigatoria.updateMany.mock.calls).toEqual([[{ where: { contaId: "m-4.2.01", entidadeId: ents }, data: { contaId: "own-4.2.01" } }]]);
    expect(db.finRegraConciliacao.updateMany.mock.calls).toEqual([[{ where: { despesaContaId: "m-4.2.09", entidadeId: ents }, data: { despesaContaId: "own-4.2.09" } }]]);
    // Conta padrão do contato (1f) também troca para a cópia.
    expect(db.finContraparte.findMany.mock.calls[0][0].where).toEqual({ entidadeId: ents, contaPadraoId: { not: null } });
    expect(db.finContraparte.updateMany.mock.calls).toEqual([[{ where: { contaPadraoId: "m-4.2.01", entidadeId: ents }, data: { contaPadraoId: "own-4.2.01" } }]]);
    expect(db.finRateioModelo.findMany.mock.calls[0][0].where).toEqual({ entidadeId: ents });
    expect(db.finRateioModelo.update.mock.calls[0][0]).toEqual({
      where: { id: "rm1" },
      data: { nome: "padrao:own-4.2.09", contaId: "own-4.2.09", linhas: [{ contaId: "own-4.2.09", centroCustoId: "c1", bp: 10000 }] },
    });
  });

  it("filial editando: a cópia vai para a matriz", async () => {
    db.finEntidade.findUnique.mockResolvedValue({ grupoId: "matriz" });
    expect(await garantirPlanoProprio("filial-1")).toBe("matriz");
    expect(db.finPlanoConta.createManyAndReturn.mock.calls[0][0].data[0].entidadeId).toBe("matriz");
    expect(db.finEntidade.findMany.mock.calls[0][0].where).toEqual({ grupoId: "matriz" });
  });

  it("duas edições ao mesmo tempo: quem perde (código repetido) usa a cópia de quem ganhou", async () => {
    db.$transaction.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("único", { code: "P2002", clientVersion: "5" }));
    expect(await garantirPlanoProprio("ent-1")).toBe("ent-1");
  });

  it("outro erro do banco sobe (nada é dado como copiado)", async () => {
    db.$transaction.mockRejectedValue(new Error("conexão caiu"));
    await expect(garantirPlanoProprio("ent-1")).rejects.toThrow("conexão caiu");
  });
});
