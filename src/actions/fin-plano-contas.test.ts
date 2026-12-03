import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

/** Editar o plano de contas da empresa: permissão, filial, cópia na 1ª edição, código novo,
 * conta de outra empresa e as regras de edição conferidas no servidor. */

const m = vi.hoisted(() => ({
  prisma: {
    finPlanoConta: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    finTituloRateio: { count: vi.fn(), findMany: vi.fn() },
  },
  resolveFinEntidade: vi.fn(),
  podeCadastrar: vi.fn(),
  donoDoPlano: vi.fn(),
  garantirPlanoProprio: vi.fn(),
  planoDe: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("@/lib/fin/trava-gestao", () => ({ podeCadastrar: m.podeCadastrar }));
vi.mock("@/lib/fin/plano-entidade", () => ({ donoDoPlano: m.donoDoPlano, garantirPlanoProprio: m.garantirPlanoProprio, planoDe: m.planoDe }));

import { criarConta, editarConta } from "./fin-plano-contas";

const CTX = { entidadeId: "ent-1", userId: "u1", clinicId: "clinic-1", escritorioId: null, viaBpo: false, papel: "GESTOR" as const };
const conta = (codigo: string, extra: Record<string, unknown> = {}) => ({
  id: `own-${codigo}`,
  entidadeId: "ent-1",
  codigo,
  nome: `Conta ${codigo}`,
  grupoDre: codigo.startsWith("7") ? "NAO_OPERACIONAL" : "DESPESA_OCUPACAO",
  aceitaLancamento: !["4.2", "7"].includes(codigo),
  tipoFluxo: ["4.2", "7"].includes(codigo) ? null : "FIXO",
  papelSistema: null,
  ativo: true,
  palavrasChave: [],
  ...extra,
});
const PLANO = [conta("4.2"), conta("4.2.01"), conta("4.2.09"), conta("7"), conta("7.1", { tipoFluxo: "INVESTIMENTO" })];

beforeEach(() => {
  for (const f of [...Object.values(m.prisma.finPlanoConta), ...Object.values(m.prisma.finTituloRateio)]) f.mockReset();
  for (const f of [m.resolveFinEntidade, m.podeCadastrar, m.donoDoPlano, m.garantirPlanoProprio, m.planoDe, m.recordAudit]) f.mockReset();
  m.resolveFinEntidade.mockResolvedValue(CTX);
  m.podeCadastrar.mockResolvedValue(true);
  m.donoDoPlano.mockResolvedValue("ent-1");
  m.garantirPlanoProprio.mockResolvedValue("ent-1");
  m.recordAudit.mockResolvedValue(undefined);
  m.prisma.finPlanoConta.findMany.mockResolvedValue(PLANO);
  m.prisma.finPlanoConta.create.mockResolvedValue({ id: "nova" });
  m.prisma.finTituloRateio.count.mockResolvedValue(0);
});

describe("quem pode editar", () => {
  it("sem permissão de cadastro (gestão travada pelo BPO, contador): recusa antes de copiar ou gravar", async () => {
    m.podeCadastrar.mockResolvedValue(false);
    expect(await criarConta({ paiCodigo: "4.2", nome: "X" })).toEqual({ ok: false, error: "O escritório do BPO cuida deste cadastro para a sua clínica." });
    expect(await editarConta("own-4.2.01", { nome: "X" })).toMatchObject({ ok: false });
    expect(m.garantirPlanoProprio).not.toHaveBeenCalled();
    expect(m.prisma.finPlanoConta.create).not.toHaveBeenCalled();
    expect(m.prisma.finPlanoConta.update).not.toHaveBeenCalled();
  });

  it("filial usa o plano da matriz: não edita (nem copia) por ela", async () => {
    m.donoDoPlano.mockResolvedValue("matriz");
    expect(await criarConta({ paiCodigo: "4.2", nome: "X" })).toEqual({ ok: false, error: "Filial usa o plano da matriz: edite pela matriz." });
    expect(m.garantirPlanoProprio).not.toHaveBeenCalled();
  });
});

describe("criarConta", () => {
  it("copia o plano se preciso e cria no grupo com o próximo código, o grupo da DRE do pai e o fluxo padrão", async () => {
    expect(await criarConta({ paiCodigo: "4.2", nome: "  Lavanderia  ", palavras: "Lavanderia, enxoval" })).toEqual({ ok: true });
    expect(m.garantirPlanoProprio).toHaveBeenCalledWith("ent-1");
    expect(m.prisma.finPlanoConta.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "ent-1" });
    expect(m.prisma.finPlanoConta.create.mock.calls[0][0].data).toEqual({
      entidadeId: "ent-1",
      paiId: "own-4.2",
      codigo: "4.2.10",
      nome: "Lavanderia",
      grupoDre: "DESPESA_OCUPACAO",
      aceitaLancamento: true,
      tipoFluxo: "FIXO",
      palavrasChave: ["lavanderia", "enxoval"],
    });
    expect(m.recordAudit.mock.calls[0][0]).toMatchObject({ action: "fin.plano.create", entity: "FinPlanoConta", entityId: "nova" });
  });

  it("só dentro de um grupo; nome obrigatório", async () => {
    expect(await criarConta({ paiCodigo: "4.2.01", nome: "X" })).toEqual({ ok: false, error: "Escolha um grupo do plano." });
    expect(await criarConta({ paiCodigo: "9", nome: "X" })).toEqual({ ok: false, error: "Escolha um grupo do plano." });
    expect(await criarConta({ paiCodigo: "4.2", nome: "   " })).toEqual({ ok: false, error: "Dê um nome à conta." });
    expect(m.prisma.finPlanoConta.create).not.toHaveBeenCalled();
  });

  it("não operacional não tem fluxo padrão: pede investimento ou financiamento", async () => {
    expect(await criarConta({ paiCodigo: "7", nome: "Consórcio" })).toEqual({ ok: false, error: "Escolha o tipo de fluxo (investimento ou financiamento)." });
    expect(await criarConta({ paiCodigo: "7", nome: "Consórcio", tipoFluxo: "FINANCIAMENTO" })).toEqual({ ok: true });
    expect(m.prisma.finPlanoConta.create.mock.calls[0][0].data).toMatchObject({ codigo: "7.2", grupoDre: "NAO_OPERACIONAL", tipoFluxo: "FINANCIAMENTO" });
  });

  it("duas pessoas criando no mesmo grupo ao mesmo tempo: a segunda recebe aviso, sem erro de banco", async () => {
    m.prisma.finPlanoConta.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("único", { code: "P2002", clientVersion: "5" }));
    expect(await criarConta({ paiCodigo: "4.2", nome: "X" })).toEqual({ ok: false, error: "Outra conta acabou de ser criada neste grupo. Tente de novo." });
  });
});

describe("editarConta", () => {
  it("id do modelo (tela aberta antes da cópia): edita a cópia da empresa com o mesmo código", async () => {
    m.prisma.finPlanoConta.findUnique.mockResolvedValueOnce({ codigo: "4.2.01", entidadeId: null }).mockResolvedValueOnce(conta("4.2.01"));
    expect(await editarConta("m-4.2.01", { nome: "Aluguel da sala", palavras: "Aluguel" })).toEqual({ ok: true });
    expect(m.prisma.finPlanoConta.findUnique.mock.calls[1][0].where).toEqual({ entidadeId_codigo: { entidadeId: "ent-1", codigo: "4.2.01" } });
    expect(m.prisma.finPlanoConta.update.mock.calls[0][0]).toEqual({ where: { id: "own-4.2.01" }, data: { nome: "Aluguel da sala", palavrasChave: ["aluguel"] } });
  });

  it("conta de OUTRA empresa: não encontrada, nada é gravado", async () => {
    // A cópia da empresa existe com o mesmo código: a recusa tem de vir do dono da conta pedida.
    m.prisma.finPlanoConta.findUnique.mockResolvedValueOnce({ codigo: "4.2.01", entidadeId: "ent-2" }).mockResolvedValueOnce(conta("4.2.01"));
    expect(await editarConta("dela", { nome: "X" })).toEqual({ ok: false, error: "Conta não encontrada." });
    expect(m.prisma.finPlanoConta.update).not.toHaveBeenCalled();
  });

  it("conta com lançamento: renomeia, mas não muda o tipo de fluxo", async () => {
    m.prisma.finTituloRateio.count.mockResolvedValue(3);
    m.prisma.finPlanoConta.findUnique.mockResolvedValue(conta("4.2.09"));
    expect(await editarConta("own-4.2.09", { tipoFluxo: "VARIAVEL" })).toMatchObject({ ok: false, error: expect.stringMatching(/já tem lançamento/) });
    expect(m.prisma.finTituloRateio.count.mock.calls[0][0].where).toEqual({ contaId: "own-4.2.09" });
    expect(await editarConta("own-4.2.09", { nome: "Outras de ocupação" })).toEqual({ ok: true });
    expect(m.prisma.finPlanoConta.update).toHaveBeenCalledTimes(1);
  });

  it("desativar e reativar conta comum; conta do sistema não desativa", async () => {
    m.prisma.finPlanoConta.findUnique.mockResolvedValue(conta("4.2.01"));
    expect(await editarConta("own-4.2.01", { ativo: false })).toEqual({ ok: true });
    expect(m.prisma.finPlanoConta.update.mock.calls[0][0].data).toEqual({ ativo: false });
    m.prisma.finPlanoConta.findUnique.mockResolvedValue(conta("3.3", { papelSistema: "TAXA_CARTAO" }));
    expect(await editarConta("own-3.3", { ativo: false })).toMatchObject({ ok: false, error: expect.stringMatching(/do sistema/) });
  });
});
