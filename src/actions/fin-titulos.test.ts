import { beforeEach, describe, expect, it, vi } from "vitest";

/** Leitura de Contas a pagar: a lista de contas do plano para o rateio. */

const m = vi.hoisted(() => {
  const vazio = () => ({ findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn().mockResolvedValue(null) });
  return {
    prisma: {
      finPlanoConta: vazio(),
      finCentroCusto: vazio(),
      finContraparte: vazio(),
      finRateioModelo: vazio(),
      finAlcada: vazio(),
      finTitulo: vazio(),
      finContaBancaria: vazio(),
      finMovimento: vazio(),
    },
    resolveFinEntidade: vi.fn(),
    planoDe: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/second-factor", () => ({ consumeSecondFactor: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({ getSupabaseServerClient: vi.fn(), WHATSAPP_MEDIA_BUCKET: "b" }));
vi.mock("@/actions/fin-conciliacao", () => ({ registrarBaixas: vi.fn() }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("@/lib/fin/plano-entidade", () => ({ planoDe: m.planoDe }));

import { getContasPagar } from "./fin-titulos";

beforeEach(() => {
  m.resolveFinEntidade.mockResolvedValue({ entidadeId: "filial", userId: "u1", clinicId: "c1", escritorioId: null, viaBpo: false, papel: "GESTOR" });
  m.planoDe.mockResolvedValue("matriz");
});

describe("getContasPagar · contas do plano", () => {
  it("filial lança no plano da matriz, com o que a tela precisa para sugerir a conta", async () => {
    m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "a", entidadeId: "matriz", codigo: "4.2.05", nome: "Água e esgoto", grupoDre: "DESPESA_OCUPACAO", palavrasChave: ["agua", "embasa"] }]);
    const r = await getContasPagar();
    expect(m.prisma.finPlanoConta.findMany.mock.calls[0][0].where).toEqual({ aceitaLancamento: true, ativo: true, entidadeId: "matriz" });
    expect(r).toMatchObject({ ok: true, contas: [{ id: "a", codigo: "4.2.05", nome: "Água e esgoto", grupoDre: "DESPESA_OCUPACAO", palavrasChave: ["agua", "embasa"], aceitaLancamento: true }] });
  });
});

describe("getContasPagar · padrões do contato (1f)", () => {
  it("leva conta e centro padrão do contato; padrão com centro desativado vai quebrado e vazio", async () => {
    m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "a", codigo: "6.1", nome: "Pró-labore", grupoDre: "DESPESA_PESSOAL", palavrasChave: [] }]);
    m.prisma.finCentroCusto.findMany.mockResolvedValue([
      { id: "k1", entidadeId: "filial", paiId: null, nome: "Adm", tipo: "ADMINISTRATIVO", ativo: true },
      { id: "k2", entidadeId: "filial", paiId: null, nome: "Velho", tipo: "ADMINISTRATIVO", ativo: false },
    ]);
    m.prisma.finContraparte.findMany.mockResolvedValue([
      { id: "ana", nome: "Dra. Ana", tipo: "SOCIO", contaPadraoId: "a", centroPadraoId: "k1", formaPadrao: "PIX" },
      { id: "joao", nome: "João", tipo: "FUNCIONARIO", contaPadraoId: "a", centroPadraoId: "k2" },
    ]);
    const r = await getContasPagar();
    expect(r).toMatchObject({
      contrapartes: [
        { id: "ana", nome: "Dra. Ana", tipo: "Sócio", padrao: { contaId: "a", centroId: "k1", quebrado: false }, formaPadrao: "PIX" },
        { id: "joao", nome: "João", tipo: "Funcionário", padrao: { contaId: null, centroId: null, quebrado: true } },
      ],
    });
  });
});
