"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/session";
import { passwordProblem } from "@/lib/auth-security";
import { FIN_OFFICE_ROLES } from "@/lib/fin/fin-permissions";

/** /admin/bpo: escritórios de BPO, quem trabalha neles e quais clínicas atendem. */
export async function getBpoAdmin() {
  await requireAdminSession();
  const [escritorios, clinicas] = await Promise.all([
    prisma.finEscritorio.findMany({
      orderBy: { nome: "asc" },
      select: {
        id: true,
        nome: true,
        cnpj: true,
        membros: { orderBy: { user: { name: "asc" } }, select: { id: true, papel: true, ativo: true, user: { select: { name: true, email: true } } } },
        entidades: { orderBy: { nome: "asc" }, select: { id: true, nome: true, clinicId: true, fonteLancamentos: true } },
      },
    }),
    prisma.clinic.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, finEntidade: { select: { escritorioId: true } } } }),
  ]);
  return {
    escritorios,
    clinicasLivres: clinicas.filter((c) => !c.finEntidade?.escritorioId).map((c) => ({ id: c.id, name: c.name })),
  };
}

type Result = { ok: true } | { ok: false; error: string };
const done = (): Result => {
  revalidatePath("/admin/bpo");
  revalidatePath("/bpo", "layout");
  return { ok: true };
};

export async function createEscritorio(nome: string, cnpj: string): Promise<Result> {
  await requireAdminSession();
  const n = nome.trim();
  if (n.length < 2) return { ok: false, error: "Informe o nome do escritório." };
  const doc = cnpj.trim() || null;
  if (doc && (await prisma.finEscritorio.findUnique({ where: { cnpj: doc } }))) return { ok: false, error: "Já existe um escritório com este CNPJ." };
  await prisma.finEscritorio.create({ data: { nome: n.slice(0, 120), cnpj: doc } });
  return done();
}

/** Cria o login de quem trabalha no escritório (papel BPO, sem clínica). */
export async function createBpoMember(input: { escritorioId: string; name: string; email: string; password: string; papel: string }): Promise<Result> {
  await requireAdminSession();
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Informe nome e e-mail válidos." };
  if (!(FIN_OFFICE_ROLES as readonly string[]).includes(input.papel)) return { ok: false, error: "Papel inválido." };
  const problem = passwordProblem(input.password);
  if (problem) return { ok: false, error: problem };
  if (!(await prisma.finEscritorio.findUnique({ where: { id: input.escritorioId }, select: { id: true } }))) return { ok: false, error: "Escritório não encontrado." };
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return { ok: false, error: "Já existe um usuário com este e-mail." };

  const bcrypt = (await import("bcryptjs")).default;
  const passwordHash = await bcrypt.hash(input.password, 10);
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { name: name.slice(0, 120), email, passwordHash, role: "BPO", isAttendant: false } });
    await tx.finMembro.create({ data: { escritorioId: input.escritorioId, userId: user.id, papel: input.papel } });
  });
  return done();
}

/** Desativar tira o acesso na hora (derruba as sessões abertas). */
export async function setBpoMemberActive(membroId: string, ativo: boolean): Promise<Result> {
  await requireAdminSession();
  const m = await prisma.finMembro.findUnique({ where: { id: membroId }, select: { userId: true, user: { select: { role: true } } } });
  if (!m) return { ok: false, error: "Pessoa não encontrada." };
  await prisma.$transaction([
    prisma.finMembro.update({ where: { id: membroId }, data: { ativo } }),
    ...(m.user.role === "BPO" ? [prisma.user.update({ where: { id: m.userId }, data: { active: ativo, sessionVersion: { increment: 1 } } })] : []),
  ]);
  return done();
}

/** Coloca a clínica na carteira do escritório (cria a entidade financeira se não existir). */
export async function linkClinicToEscritorio(escritorioId: string, clinicId: string): Promise<Result> {
  await requireAdminSession();
  const [esc, clinic] = await Promise.all([
    prisma.finEscritorio.findUnique({ where: { id: escritorioId }, select: { id: true } }),
    prisma.clinic.findUnique({ where: { id: clinicId }, select: { name: true, finEntidade: { select: { escritorioId: true } } } }),
  ]);
  if (!esc || !clinic) return { ok: false, error: "Escritório ou clínica não encontrado." };
  if (clinic.finEntidade?.escritorioId && clinic.finEntidade.escritorioId !== escritorioId) return { ok: false, error: "Esta clínica já está na carteira de outro escritório." };
  await prisma.finEntidade.upsert({
    where: { clinicId },
    create: { clinicId, escritorioId, tipo: "CLINICA_PJ", nome: clinic.name, fonteLancamentos: "ERP" },
    update: { escritorioId },
  });
  return done();
}

/** Tira da carteira; a classificação das contas fica guardada com a clínica. */
export async function unlinkEntidade(entidadeId: string): Promise<Result> {
  await requireAdminSession();
  await prisma.finEntidade.update({ where: { id: entidadeId }, data: { escritorioId: null } });
  return done();
}
