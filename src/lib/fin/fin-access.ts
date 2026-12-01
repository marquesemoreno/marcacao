import "server-only";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { assertTwoFactorIfRequired, isLive, requireClinicManager } from "@/lib/session";
import { FIN_ENTITY_ROLES, FIN_OFFICE_ROLES, finCan, resolveFinRole, type FinEntityRole, type FinOfficeRole, type FinPermission, type FinRole } from "./fin-permissions";

/** Sessão de quem trabalha na carteira do BPO: usuário BPO, ou o admin da plataforma. */
export async function requireBpoSession() {
  const session = await getServerSession(authOptions);
  if (!session || (session.user.role !== "BPO" && session.user.role !== "ADMIN") || !(await isLive(session))) throw new Error("Não autorizado");
  await assertTwoFactorIfRequired(session);
  return { userId: session.user.id, isAdmin: session.user.role === "ADMIN" };
}

/** Entidades da carteira: as dos escritórios em que a pessoa é membro ativo; o admin vê todas
 * as que têm escritório. */
export async function listPortfolioEntities(s: { userId: string; isAdmin: boolean }) {
  return prisma.finEntidade.findMany({
    where: s.isAdmin
      ? { escritorioId: { not: null }, ativo: true, grupoId: null }
      : { ativo: true, grupoId: null, escritorio: { membros: { some: { userId: s.userId, ativo: true } } } },
    select: { id: true, nome: true, clinicId: true, fonteLancamentos: true, escritorio: { select: { nome: true } } },
    orderBy: { nome: "asc" },
  });
}

/** Papel efetivo na entidade (fin-permissions.ts) e a permissão pedida; o admin age como sócio. */
export async function requireFinEntityAccess(entidadeId: string, permission: FinPermission) {
  const session = await getServerSession(authOptions);
  if (!session || !(await isLive(session))) throw new Error("Não autorizado");
  await assertTwoFactorIfRequired(session);
  const entidade = await prisma.finEntidade.findUnique({
    where: { id: entidadeId },
    select: { id: true, nome: true, escritorioId: true, clinicId: true, fonteLancamentos: true, ativo: true },
  });
  if (!entidade || !entidade.ativo) throw new Error("Não autorizado");

  let role: FinRole | null = null;
  if (session.user.role === "ADMIN") role = "SOCIO";
  else {
    const [user, membro, acesso] = await Promise.all([
      prisma.user.findUnique({ where: { id: session.user.id }, select: { clinicId: true, clinicRole: true } }),
      entidade.escritorioId
        ? prisma.finMembro.findUnique({ where: { escritorioId_userId: { escritorioId: entidade.escritorioId, userId: session.user.id } }, select: { escritorioId: true, papel: true, ativo: true } })
        : null,
      prisma.finEntidadeAcesso.findUnique({ where: { entidadeId_userId: { entidadeId, userId: session.user.id } }, select: { papel: true } }),
    ]);
    role = resolveFinRole({
      entidade,
      user: { clinicId: user?.clinicId ?? null, clinicRole: user?.clinicRole ?? null },
      membroEscritorio:
        membro && (FIN_OFFICE_ROLES as readonly string[]).includes(membro.papel) ? { ...membro, papel: membro.papel as FinOfficeRole } : null,
      acessoDireto: acesso && (FIN_ENTITY_ROLES as readonly string[]).includes(acesso.papel) ? (acesso.papel as FinEntityRole) : null,
    });
  }
  if (!finCan(role, permission)) throw new Error("Sem acesso a este cliente");
  return { userId: session.user.id, entidade, role: role! };
}

/** De quem é o financeiro que a tela está lendo: sem entidade, a clínica do login (gestão);
 * com entidade, o cliente da carteira do BPO (só entidade ligada a uma clínica com ERP). */
export async function resolveFinClinic(entidadeId: string | undefined, permission: FinPermission): Promise<{ clinicId: string; userId: string }> {
  if (!entidadeId) return requireClinicManager();
  const { userId, entidade } = await requireFinEntityAccess(entidadeId, permission);
  if (!entidade.clinicId) throw new Error("Este cliente não tem sistema de clínica ligado");
  return { clinicId: entidade.clinicId, userId };
}

/** Entidade em que a tela grava (cadastros do financeiro). Sem `entidadeId`: a da clínica do login
 * (gestão), criada na primeira vez. Com `entidadeId`: cliente da carteira ou filial dele, com o
 * papel conferido. Diferente de resolveFinClinic, serve também para filial sem clínica. */
export async function resolveFinEntidade(
  entidadeId: string | undefined,
  permission: FinPermission,
): Promise<{ entidadeId: string; userId: string; clinicId: string | null; escritorioId: string | null; viaBpo: boolean; papel: FinRole }> {
  if (!entidadeId) {
    const { clinicId, userId } = await requireClinicManager();
    const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { name: true } });
    const e = await prisma.finEntidade.upsert({
      where: { clinicId },
      create: { clinicId, tipo: "CLINICA_PJ", nome: clinic.name, fonteLancamentos: "ERP" },
      update: {},
      select: { id: true, escritorioId: true },
    });
    return { entidadeId: e.id, userId, clinicId, escritorioId: e.escritorioId, viaBpo: false, papel: "GESTOR" };
  }
  const { userId, entidade, role } = await requireFinEntityAccess(entidadeId, permission);
  return { entidadeId: entidade.id, userId, clinicId: entidade.clinicId, escritorioId: entidade.escritorioId, viaBpo: true, papel: role };
}
