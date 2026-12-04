import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

/** Trava do BPO sobre o cadastro da gestão (Balanço, Precificação, regime tributário, plano de contas).
 * A regra do papel está em fin-permissions.test.ts (podeCadastrarGerencial); aqui: a leitura
 * da trava no banco e a recusa NO SERVIDOR de cada ação que grava. */

const m = vi.hoisted(() => {
  const escritas: string[] = [];
  const trava = { findUnique: vi.fn() };
  // Qualquer outro acesso ao banco fica registrado: ação recusada não pode tocar em nada.
  const modelo = (nome: string) => new Proxy({}, { get: (_, op) => () => (escritas.push(`${nome}.${String(op)}`), Promise.resolve(null)) });
  const prisma = new Proxy({} as Record<string, unknown>, { get: (_, nome) => (nome === "finTravaGestao" ? trava : modelo(String(nome))) });
  return { escritas, trava, prisma, resolveFinEntidade: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));

import { gestaoTravada, podeCadastrar } from "./trava-gestao";
import { removerBem, removerItemBalanco, salvarBem, salvarItemBalanco } from "@/actions/fin-balanco";
import { removerProcedimento, salvarProcedimento } from "@/actions/fin-precificacao";
import { saveRegimeTributario } from "@/actions/fin-cadastros";
import { criarConta, editarConta } from "@/actions/fin-plano-contas";
import { removerRateioPadrao, salvarRateioPadrao } from "@/actions/fin-rateio-padrao";

const GESTAO_COM_BPO = { entidadeId: "ent-1", userId: "u1", clinicId: "clinic-1", escritorioId: "esc-1", viaBpo: false, papel: "GESTOR" as const };
const semTabela = () => new Prisma.PrismaClientKnownRequestError("tabela não existe", { code: "P2021", clientVersion: "5" });

beforeEach(() => {
  m.escritas.length = 0;
  m.trava.findUnique.mockReset();
  m.resolveFinEntidade.mockReset();
});

describe("gestaoTravada", () => {
  it("empresa sem escritório nunca fica travada (nem consulta o banco)", async () => {
    expect(await gestaoTravada("ent-1", null)).toBe(false);
    expect(m.trava.findUnique).not.toHaveBeenCalled();
  });

  it("com escritório: travada só se existe a linha da trava DAQUELA empresa", async () => {
    m.trava.findUnique.mockResolvedValue({ entidadeId: "ent-1" });
    expect(await gestaoTravada("ent-1", "esc-1")).toBe(true);
    expect(m.trava.findUnique.mock.calls[0][0].where).toEqual({ entidadeId: "ent-1" });
    m.trava.findUnique.mockResolvedValue(null);
    expect(await gestaoTravada("ent-1", "esc-1")).toBe(false);
  });

  it("antes da migration (tabela não existe): ninguém travou ainda", async () => {
    m.trava.findUnique.mockRejectedValue(semTabela());
    expect(await gestaoTravada("ent-1", "esc-1")).toBe(false);
  });

  it("outro erro do banco não vira 'liberado': sobe o erro", async () => {
    m.trava.findUnique.mockRejectedValue(new Error("conexão caiu"));
    await expect(gestaoTravada("ent-1", "esc-1")).rejects.toThrow("conexão caiu");
  });
});

describe("podeCadastrar", () => {
  it("gestão: pode sem trava, não pode com trava", async () => {
    m.trava.findUnique.mockResolvedValue(null);
    expect(await podeCadastrar(GESTAO_COM_BPO)).toBe(true);
    m.trava.findUnique.mockResolvedValue({ entidadeId: "ent-1" });
    expect(await podeCadastrar(GESTAO_COM_BPO)).toBe(false);
  });

  it("analista do BPO cadastra mesmo com a trava; contador só leitura nunca", async () => {
    m.trava.findUnique.mockResolvedValue({ entidadeId: "ent-1" });
    expect(await podeCadastrar({ ...GESTAO_COM_BPO, papel: "ANALISTA" })).toBe(true);
    expect(await podeCadastrar({ ...GESTAO_COM_BPO, papel: "CONTADOR_LEITURA" })).toBe(false);
  });
});

describe("ações que gravam: gestão travada é recusada no servidor e nada toca no banco", () => {
  const acoes: [string, () => Promise<{ ok: boolean; error?: string }>][] = [
    ["salvarBem", () => salvarBem({ descricao: "X", categoria: "MOVEIS", aquisicao: "2026-01-01", valorCentavos: 100, residualCentavos: 0, vidaUtilMeses: 12, baixa: null })],
    ["removerBem", () => removerBem("bem-1")],
    ["salvarItemBalanco", () => salvarItemBalanco({ grupo: "X", descricao: "X", valorCentavos: 100 })],
    ["removerItemBalanco", () => removerItemBalanco("item-1")],
    ["salvarProcedimento", () => salvarProcedimento({ nome: "X", duracaoMin: 10, insumosCentavos: 0, repasseBp: 0, repasseFixoCentavos: 0, margemAlvoBp: 0, precos: [] })],
    ["removerProcedimento", () => removerProcedimento("proc-1")],
    ["saveRegimeTributario", () => saveRegimeTributario("PRESUMIDO")],
    ["criarConta", () => criarConta({ paiCodigo: "4.2", nome: "X" })],
    ["editarConta", () => editarConta("conta-1", { nome: "X" })],
    ["salvarRateioPadrao", () => salvarRateioPadrao({ contaId: "conta-1", linhas: [{ centroCustoId: "c1", bp: 10000 }] })],
    ["removerRateioPadrao", () => removerRateioPadrao("conta-1")],
  ];

  it.each(acoes)("%s", async (_nome, chamar) => {
    m.resolveFinEntidade.mockResolvedValue(GESTAO_COM_BPO);
    m.trava.findUnique.mockResolvedValue({ entidadeId: "ent-1" });
    const r = await chamar();
    expect(r).toEqual({ ok: false, error: "O escritório do BPO cuida deste cadastro para a sua clínica." });
    expect(m.escritas).toEqual([]);
  });
});
