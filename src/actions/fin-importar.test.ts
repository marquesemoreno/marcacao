import { beforeEach, describe, expect, it, vi } from "vitest";

/** 3d-1: a gravação confere a planilha de novo no servidor, cifra o CPF e pula quem já existe. */

const m = vi.hoisted(() => ({
  prisma: { finContraparte: { findMany: vi.fn(), createMany: vi.fn() } },
  resolveFinEntidade: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("@/lib/token-crypto", () => ({ encryptToken: (s: string) => `cifrado(${s})`, decryptToken: (s: string) => s.replace(/^cifrado\((.*)\)$/, "$1") }));

import { conferirImportacaoContatos, importarContatos } from "./fin-importar";

beforeEach(() => {
  vi.clearAllMocks();
  m.resolveFinEntidade.mockResolvedValue({ entidadeId: "ent-1", userId: "u1", clinicId: "c1", escritorioId: null, viaBpo: false, papel: "GESTOR" });
  m.recordAudit.mockResolvedValue(undefined);
  m.prisma.finContraparte.findMany.mockResolvedValue([{ nome: "Dra. Ana", documento: null, cpfCifrado: "cifrado(52998224725)" }]);
  m.prisma.finContraparte.createMany.mockImplementation(({ data }: { data: unknown[] }) => Promise.resolve({ count: data.length }));
});

const CSV = "nome;cnpj/cpf\nLimpeza;11.222.333/0001-81\nAna Souza;529.982.247-25\nJoão;111.444.777-35";

describe("importarContatos", () => {
  it("grava só os novos, CNPJ em claro e CPF só cifrado; CPF já cadastrado (cifrado) é pulado", async () => {
    expect(await importarContatos(CSV)).toEqual({ ok: true, criados: 2, pulados: 1 });
    expect(m.prisma.finContraparte.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { entidadeId: "ent-1" } }));
    const { data, skipDuplicates } = m.prisma.finContraparte.createMany.mock.calls[0][0];
    expect(skipDuplicates).toBe(true);
    expect(data).toEqual([
      { entidadeId: "ent-1", tipo: "FORNECEDOR", nome: "Limpeza", email: null, telefone: null, documento: "11222333000181" },
      { entidadeId: "ent-1", tipo: "FORNECEDOR", nome: "João", email: null, telefone: null, cpfCifrado: "cifrado(11144477735)", cpfFinal: "35" },
    ]);
  });

  it("planilha com erro geral ou sem novos não grava nada", async () => {
    expect(await importarContatos("cnpj\n1")).toEqual({ ok: false, error: "A planilha precisa de uma coluna “nome”." });
    expect(await importarContatos("nome\nDra. Ana")).toEqual({ ok: false, error: "Nenhum contato novo para importar." });
    expect(m.prisma.finContraparte.createMany).not.toHaveBeenCalled();
  });

  it("a conferência para a tela não devolve o documento em claro", async () => {
    const r = await conferirImportacaoContatos(CSV);
    expect(JSON.stringify(r)).not.toContain("11144477735");
    expect(r.linhas.map((l) => l.status)).toEqual(["NOVO", "JA_EXISTE", "NOVO"]);
  });
});
