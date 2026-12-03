import { beforeEach, describe, expect, it, vi } from "vitest";

/** Controle de acesso do financeiro: quem vê/grava qual empresa. O papel em si é decidido por
 * resolveFinRole (fin-permissions.test.ts); aqui o que importa é a ligação com sessão e banco. */

const db = vi.hoisted(() => ({
  finEntidade: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn() },
  user: { findUnique: vi.fn() },
  finMembro: { findUnique: vi.fn() },
  finEntidadeAcesso: { findUnique: vi.fn() },
  clinic: { findUniqueOrThrow: vi.fn() },
}));
const sess = vi.hoisted(() => ({ isLive: vi.fn(), assertTwoFactorIfRequired: vi.fn(), requireClinicManager: vi.fn() }));
const auth = vi.hoisted(() => ({ getServerSession: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => auth);
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/session", () => sess);

import { listPortfolioEntities, requireBpoSession, requireFinEntityAccess, resolveFinClinic, resolveFinEntidade } from "./fin-access";

const ENT = { id: "ent-1", nome: "Cliente 1", escritorioId: "esc-sinergia", clinicId: "clinic-1", fonteLancamentos: "ERP", ativo: true };
const logado = (id: string, role: string) => auth.getServerSession.mockResolvedValue({ user: { id, role } });

beforeEach(() => {
  for (const m of Object.values(db)) for (const fn of Object.values(m)) fn.mockReset();
  for (const fn of [...Object.values(sess), ...Object.values(auth)]) fn.mockReset();
  sess.isLive.mockResolvedValue(true);
  sess.assertTwoFactorIfRequired.mockResolvedValue(undefined);
  db.finEntidade.findUnique.mockResolvedValue(ENT);
  db.user.findUnique.mockResolvedValue({ clinicId: null, clinicRole: null });
  db.finMembro.findUnique.mockResolvedValue(null);
  db.finEntidadeAcesso.findUnique.mockResolvedValue(null);
});

describe("requireFinEntityAccess", () => {
  it("sem sessão, ou com sessão revogada, recusa", async () => {
    auth.getServerSession.mockResolvedValue(null);
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).rejects.toThrow("Não autorizado");
    logado("u1", "BPO");
    sess.isLive.mockResolvedValue(false);
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).rejects.toThrow("Não autorizado");
  });

  it("confere o 2FA antes de olhar a empresa", async () => {
    logado("u1", "BPO");
    sess.assertTwoFactorIfRequired.mockRejectedValue(new Error("2FA"));
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).rejects.toThrow("2FA");
    expect(db.finEntidade.findUnique).not.toHaveBeenCalled();
  });

  it("empresa inexistente ou desativada: mesma resposta, sem dizer qual", async () => {
    logado("adm", "ADMIN");
    db.finEntidade.findUnique.mockResolvedValue(null);
    await expect(requireFinEntityAccess("nao-existe", "fin.ver")).rejects.toThrow("Não autorizado");
    db.finEntidade.findUnique.mockResolvedValue({ ...ENT, ativo: false });
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).rejects.toThrow("Não autorizado");
  });

  it("admin da plataforma age como sócio sem consultar vínculo", async () => {
    logado("adm", "ADMIN");
    const r = await requireFinEntityAccess("ent-1", "fin.config");
    expect(r.role).toBe("SOCIO");
    expect(db.finMembro.findUnique).not.toHaveBeenCalled();
  });

  it("membro do escritório: o vínculo é buscado pelo escritório DA EMPRESA no banco e pelo usuário da sessão", async () => {
    logado("u1", "BPO");
    db.finEntidade.findUnique.mockResolvedValue({ ...ENT, escritorioId: "esc-do-banco" });
    db.finMembro.findUnique.mockResolvedValue({ escritorioId: "esc-do-banco", papel: "ANALISTA", ativo: true });
    const r = await requireFinEntityAccess("ent-1", "fin.lancar");
    expect(r.role).toBe("ANALISTA");
    expect(db.finMembro.findUnique.mock.calls[0][0].where).toEqual({ escritorioId_userId: { escritorioId: "esc-do-banco", userId: "u1" } });
  });

  it("membro desativado, ou de outro escritório, não entra", async () => {
    logado("u1", "BPO");
    db.finMembro.findUnique.mockResolvedValue({ escritorioId: "esc-sinergia", papel: "SOCIO", ativo: false });
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).rejects.toThrow("Sem acesso");
    db.finMembro.findUnique.mockResolvedValue({ escritorioId: "esc-outro", papel: "SOCIO", ativo: true });
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).rejects.toThrow("Sem acesso");
  });

  it("papel desconhecido gravado no banco é ignorado (não vira acesso)", async () => {
    logado("u1", "BPO");
    db.finMembro.findUnique.mockResolvedValue({ escritorioId: "esc-sinergia", papel: "DONO", ativo: true });
    db.finEntidadeAcesso.findUnique.mockResolvedValue({ papel: "ADMIN" });
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).rejects.toThrow("Sem acesso");
  });

  it("contador só leitura vê, mas não lança", async () => {
    logado("u1", "BPO");
    db.finMembro.findUnique.mockResolvedValue({ escritorioId: "esc-sinergia", papel: "CONTADOR_LEITURA", ativo: true });
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).resolves.toMatchObject({ role: "CONTADOR_LEITURA" });
    await expect(requireFinEntityAccess("ent-1", "fin.lancar")).rejects.toThrow("Sem acesso");
  });

  it("profissional com acesso direto só vê o próprio repasse", async () => {
    logado("u2", "CLINIC");
    db.finEntidadeAcesso.findUnique.mockResolvedValue({ papel: "PROFISSIONAL" });
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).rejects.toThrow("Sem acesso");
    await expect(requireFinEntityAccess("ent-1", "fin.repasse.ver_proprio")).resolves.toMatchObject({ role: "PROFISSIONAL" });
  });

  it("gestão da própria clínica é GESTOR; gestão de outra clínica não entra", async () => {
    logado("u3", "CLINIC");
    db.user.findUnique.mockResolvedValue({ clinicId: "clinic-1", clinicRole: "GESTAO" });
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).resolves.toMatchObject({ role: "GESTOR" });
    db.user.findUnique.mockResolvedValue({ clinicId: "clinic-2", clinicRole: "GESTAO" });
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).rejects.toThrow("Sem acesso");
  });

  it("empresa sem escritório: nem consulta membro de escritório", async () => {
    logado("u1", "BPO");
    db.finEntidade.findUnique.mockResolvedValue({ ...ENT, escritorioId: null });
    await expect(requireFinEntityAccess("ent-1", "fin.ver")).rejects.toThrow("Sem acesso");
    expect(db.finMembro.findUnique).not.toHaveBeenCalled();
  });
});

describe("resolveFinClinic", () => {
  it("sem empresa na URL: a clínica do login, exigindo gestão", async () => {
    sess.requireClinicManager.mockResolvedValue({ clinicId: "clinic-9", userId: "u9" });
    expect(await resolveFinClinic(undefined, "fin.ver")).toEqual({ clinicId: "clinic-9", userId: "u9" });
    expect(auth.getServerSession).not.toHaveBeenCalled();
  });

  it("cliente do BPO sem sistema de clínica ligado: erro claro", async () => {
    logado("adm", "ADMIN");
    db.finEntidade.findUnique.mockResolvedValue({ ...ENT, clinicId: null });
    await expect(resolveFinClinic("ent-1", "fin.ver")).rejects.toThrow("não tem sistema de clínica");
  });
});

describe("resolveFinEntidade", () => {
  it("gestão: grava sempre na empresa da clínica do login (criada na 1ª vez), como GESTOR fora do BPO", async () => {
    sess.requireClinicManager.mockResolvedValue({ clinicId: "clinic-9", userId: "u9" });
    db.clinic.findUniqueOrThrow.mockResolvedValue({ name: "Clínica 9" });
    db.finEntidade.upsert.mockResolvedValue({ id: "ent-9", escritorioId: null });
    expect(await resolveFinEntidade(undefined, "fin.lancar")).toEqual({ entidadeId: "ent-9", userId: "u9", clinicId: "clinic-9", escritorioId: null, viaBpo: false, papel: "GESTOR" });
    expect(db.finEntidade.upsert.mock.calls[0][0].where).toEqual({ clinicId: "clinic-9" });
  });

  it("BPO: a empresa pedida, com o papel conferido", async () => {
    logado("u1", "BPO");
    db.finMembro.findUnique.mockResolvedValue({ escritorioId: "esc-sinergia", papel: "ANALISTA", ativo: true });
    expect(await resolveFinEntidade("ent-1", "fin.lancar")).toMatchObject({ entidadeId: "ent-1", viaBpo: true, papel: "ANALISTA", escritorioId: "esc-sinergia" });
    await expect(resolveFinEntidade("ent-1", "fin.config")).rejects.toThrow("Sem acesso");
  });
});

describe("requireBpoSession e carteira", () => {
  it("só usuário BPO ou admin; usuário de clínica não entra", async () => {
    logado("u3", "CLINIC");
    await expect(requireBpoSession()).rejects.toThrow("Não autorizado");
    logado("u1", "BPO");
    await expect(requireBpoSession()).resolves.toEqual({ userId: "u1", isAdmin: false });
    expect(sess.assertTwoFactorIfRequired).toHaveBeenCalled();
  });

  it("carteira do usuário BPO filtra pelos escritórios em que ele é membro ativo", async () => {
    db.finEntidade.findMany.mockResolvedValue([]);
    await listPortfolioEntities({ userId: "u1", isAdmin: false });
    expect(db.finEntidade.findMany.mock.calls[0][0].where).toEqual({ ativo: true, grupoId: null, escritorio: { membros: { some: { userId: "u1", ativo: true } } } });
  });
});
