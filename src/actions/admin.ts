"use server";

import { NoticeError } from "@/lib/notice";
import { revalidatePath } from "next/cache";
import { CLINIC_ROLES, type ClinicRole } from "@/lib/clinic-permissions";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/session";
import { updateClinicSchema, createClinicSchema } from "@/lib/schemas/admin";
import { clinicSetupChecklist } from "@/lib/clinic-setup";
import { passwordProblem } from "@/lib/auth-security";

export async function listClinics() {
  await requireAdminSession();
  const clinics = await prisma.clinic.findMany({
    orderBy: { tradeName: "asc" },
    include: {
      _count: {
        select: {
          clinicProcedures: true,
          users: true,
          knowledgeEntries: { where: { active: true } },
        },
      },
      whatsappInstance: { select: { status: true } },
      whatsappCloudAccount: { select: { active: true } },
      hospitalIntegration: { select: { active: true } },
    },
  });

  return clinics.map(({ whatsappInstance, whatsappCloudAccount, hospitalIntegration, ...c }) => ({
    ...c,
    commissionRate: Number(c.commissionRate),
    defaultTicket: c.defaultTicket != null ? Number(c.defaultTicket) : null,
    setup: clinicSetupChecklist({
      users: c._count.users,
      procedures: c._count.clinicProcedures,
      whatsappConnected: whatsappInstance?.status === "CONNECTED",
      cloudActive: whatsappCloudAccount?.active === true,
      hasBusinessHours: c.businessHours != null,
      hasDefaultTicket: c.defaultTicket != null,
      hasTechnicalDirector: !!(c.technicalDirectorName && c.technicalDirectorCrm),
      knowledgeEntries: c._count.knowledgeEntries,
      hasBridge: hospitalIntegration?.active === true,
      hasGoogleReview: !!c.googleReviewUrl,
    }),
  }));
}

export async function updateClinicCommission(clinicId: string, commissionRate: number) {
  await requireAdminSession();
  const rate = Math.max(0, Math.min(100, Number(commissionRate) || 0));
  await prisma.clinic.update({
    where: { id: clinicId },
    data: { commissionRate: rate },
  });
  revalidatePath("/admin/clinicas");
  return { success: true, message: `Taxa de comissão atualizada para ${rate}%` };
}

export async function toggleClinicActive(clinicId: string, active: boolean) {
  await requireAdminSession();
  await prisma.clinic.update({
    where: { id: clinicId },
    data: { active },
  });
  revalidatePath("/admin/clinicas");
  return { success: true };
}

/** Clínica "só CRM": usa o chat/WhatsApp normalmente (Fila, CRM, Contatos),
 * mas some da vitrine pública (home, busca, /clinicas) — modelo de parceria
 * onde a Conecta Saúde fornece a ferramenta sem cobrar mensalidade e ganha
 * comissão só sobre os agendamentos concluídos que vierem por ela. */
export async function toggleClinicMarketplaceListing(clinicId: string, listedInMarketplace: boolean) {
  await requireAdminSession();
  await prisma.clinic.update({
    where: { id: clinicId },
    data: { listedInMarketplace },
  });
  revalidatePath("/admin/clinicas");
  revalidatePath("/");
  revalidatePath("/clinicas");
  revalidatePath("/procedimentos");
  return { success: true };
}

/** Mensagem automática enviada uma única vez no primeiro contato de um cliente
 * novo (ver isNewConversation em src/app/api/webhooks/whatsapp/route.ts). Cada
 * clínica liga/desliga e escreve a sua própria. */
export async function saveClinicWelcomeMessage(clinicId: string, welcomeMessageEnabled: boolean, welcomeMessageText: string) {
  await requireAdminSession();
  const text = welcomeMessageText.trim();
  await prisma.clinic.update({
    where: { id: clinicId },
    data: {
      welcomeMessageEnabled: welcomeMessageEnabled && text.length > 0,
      welcomeMessageText: text || null,
    },
  });
  revalidatePath("/admin/clinicas");
  return { success: true };
}

export async function getClinicProceduresAdmin(clinicId: string) {
  await requireAdminSession();
  const procedures = await prisma.clinicProcedure.findMany({
    where: { clinicId },
    include: {
      procedure: {
        include: { specialty: true },
      },
    },
    orderBy: { procedure: { name: "asc" } },
  });

  return procedures.map((p) => ({
    ...p,
    price: Number(p.price),
    promotionalPrice: p.promotionalPrice ? Number(p.promotionalPrice) : null,
  }));
}

export async function updateClinic(clinicId: string, formData: FormData) {
  await requireAdminSession();
  const data = updateClinicSchema.parse({
    commissionRate: formData.get("commissionRate"),
    active: formData.get("active"),
  });
  await prisma.clinic.update({ where: { id: clinicId }, data });
  revalidatePath("/admin/clinicas");
}

export async function createClinic(formData: FormData) {
  await requireAdminSession();
  const data = createClinicSchema.parse({
    name: formData.get("name"),
    tradeName: formData.get("tradeName"),
    cnpj: formData.get("cnpj"),
    phone: formData.get("phone"),
    whatsapp: formData.get("whatsapp"),
    address: formData.get("address"),
    neighborhood: formData.get("neighborhood"),
    city: formData.get("city"),
    commissionRate: formData.get("commissionRate"),
  });
  await prisma.clinic.create({ data });
  revalidatePath("/admin/clinicas");
}

export async function updateUserMaxConcurrentChats(userId: string, maxConcurrentChats: number) {
  await requireAdminSession();
  const limit = Math.max(1, Math.min(50, Number(maxConcurrentChats) || 5));
  await prisma.user.update({
    where: { id: userId },
    data: { maxConcurrentChats: limit },
  });
  revalidatePath("/admin/clinicas");
  revalidatePath("/admin/inbox");
  revalidatePath("/clinic/inbox");
}

export async function getFinancialReport() {
  await requireAdminSession();

  const clinics = await prisma.clinic.findMany({ orderBy: { tradeName: "asc" } });
  const appointments = await prisma.appointment.findMany({
    include: {
      clinicProcedure: { select: { clinicId: true, price: true, promotionalPrice: true } },
    },
  });

  return clinics.map((clinic) => {
    const clinicAppointments = appointments.filter(
      (appointment) => appointment.clinicProcedure.clinicId === clinic.id
    );
    const completed = clinicAppointments.filter((appointment) => appointment.status === "COMPLETED");
    const revenue = completed.reduce(
      (sum, appointment) =>
        sum + Number(appointment.clinicProcedure.promotionalPrice ?? appointment.clinicProcedure.price),
      0
    );
    const commission = revenue * (Number(clinic.commissionRate) / 100);

    return {
      id: clinic.id,
      tradeName: clinic.tradeName,
      active: clinic.active,
      totalAppointments: clinicAppointments.length,
      completedCount: completed.length,
      revenue,
      commission,
      commissionRate: Number(clinic.commissionRate),
    };
  });
}

export async function getKpis() {
  await requireAdminSession();

  const [totalOrders, convertedOrders, totalAffiliates, topProceduresRaw] = await Promise.all([
    prisma.appointment.count(),
    prisma.appointment.count({ where: { status: { in: ["CONFIRMED", "COMPLETED"] } } }),
    prisma.affiliate.count(),
    prisma.appointment.groupBy({
      by: ["clinicProcedureId"],
      _count: { clinicProcedureId: true },
      orderBy: { _count: { clinicProcedureId: "desc" } },
      take: 5,
    }),
  ]);

  const clinicProcedures = await prisma.clinicProcedure.findMany({
    where: { id: { in: topProceduresRaw.map((item) => item.clinicProcedureId) } },
    include: { procedure: { include: { specialty: true } } },
  });

  const topProcedures = topProceduresRaw.map((item) => {
    const clinicProcedure = clinicProcedures.find((cp) => cp.id === item.clinicProcedureId);
    return {
      name: clinicProcedure?.procedure.name ?? "—",
      specialty: clinicProcedure?.procedure.specialty?.name ?? "Geral",
      count: item._count.clinicProcedureId,
    };
  });

  const conversionRate = totalOrders > 0 ? (convertedOrders / totalOrders) * 100 : 0;

  return { totalOrders, conversionRate, totalAffiliates, topProcedures };
}

export async function createTeamMember(formData: FormData) {
  await requireAdminSession();

  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const clinicId = String(formData.get("clinicId") || "");
  const maxConcurrentChats = Number(formData.get("maxConcurrentChats")) || 5;

  if (!name || !email || !password || !clinicId) {
    throw new NoticeError("Preencha todos os campos obrigatórios.");
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new NoticeError("Já existe um usuário cadastrado com este e-mail.");
  }

  const bcrypt = (await import("bcryptjs")).default;
  const passwordHash = await bcrypt.hash(password, 10);

  await prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      role: "CLINIC",
      clinicId,
      maxConcurrentChats: Math.max(1, Math.min(50, maxConcurrentChats)),
    },
  });

  revalidatePath("/admin/clinicas");
  revalidatePath("/admin/inbox");
}

/** Admin redefine a senha de uma atendente (ex: esqueceu a senha) — não exige a senha atual. */
export async function resetAttendantPassword(userId: string, newPassword: string) {
  await requireAdminSession();
  const problem = passwordProblem(newPassword);
  if (problem) return { success: false as const, error: problem };
  const bcrypt = (await import("bcryptjs")).default;
  const passwordHash = await bcrypt.hash(newPassword, 10);
  // Senha redefinida pelo admin derruba as sessões abertas dessa pessoa.
  await prisma.user.update({ where: { id: userId }, data: { passwordHash, sessionVersion: { increment: 1 } } });
  return { success: true as const };
}

/** Admin corrige o nome de exibição de uma atendente (ex: nome cadastrado errado/incompleto). */
export async function updateAttendantName(userId: string, name: string) {
  await requireAdminSession();
  const trimmed = name.trim();
  if (!trimmed) {
    throw new NoticeError("O nome não pode ficar em branco.");
  }
  await prisma.user.update({ where: { id: userId }, data: { name: trimmed } });
  revalidatePath("/admin/clinicas");
  revalidatePath("/admin/inbox");
  revalidatePath("/clinic/inbox");
  return { success: true as const };
}

/** Liga/desliga "Atende no chat" (User.isAttendant). Desligado = login só de gerência:
 * some das listas de atribuir/transferir, não recebe conversa automática e não entra no
 * desempenho da equipe — continua entrando no painel normalmente. */
export async function updateUserIsAttendant(userId: string, isAttendant: boolean) {
  await requireAdminSession();
  await prisma.user.update({ where: { id: userId }, data: { isAttendant } });
  revalidatePath("/admin/clinicas");
  revalidatePath("/admin/inbox");
  revalidatePath("/clinic/inbox");
  return { success: true as const };
}

/** Liga/desliga "Gestão" (User.isManager): com gestão, vê Relatórios e Configurações da
 * clínica; sem (recepção), usa chat, agenda, pacientes, CRM e disparos. Vale na hora. */
export async function updateUserIsManager(userId: string, isManager: boolean) {
  return updateUserClinicRole(userId, isManager ? "GESTAO" : "RECEPCAO");
}

/** Função na clínica (Recepção / Marketing / Gestão — src/lib/clinic-permissions.ts).
 * isManager fica espelhado em GESTAO pra quem ainda lê a coluna antiga. Vale na hora. */
export async function updateUserClinicRole(userId: string, role: ClinicRole) {
  await requireAdminSession();
  if (!(CLINIC_ROLES as readonly string[]).includes(role)) throw new NoticeError("Função inválida.");
  // Médico não atende chat (não recebe conversa automática).
  await prisma.user.update({ where: { id: userId }, data: { clinicRole: role, isManager: role === "GESTAO", ...(role === "MEDICO" ? { isAttendant: false } : {}) } });
  revalidatePath("/admin/clinicas");
  return { success: true as const };
}

/** Função Médico: nome do médico como aparece na agenda (ponte) — filtra "Meus pacientes". */
export async function updateUserDoctorName(userId: string, doctorName: string) {
  await requireAdminSession();
  await prisma.user.update({ where: { id: userId }, data: { doctorName: doctorName.trim().slice(0, 120) || null } });
  revalidatePath("/admin/clinicas");
  return { success: true as const };
}

/** Atendentes (role CLINIC) cadastrados numa clínica — pra exibir/gerenciar no painel admin. */
export async function listClinicUsers(clinicId: string) {
  await requireAdminSession();
  return prisma.user.findMany({
    where: { clinicId, role: "CLINIC" },
    select: { id: true, name: true, email: true, maxConcurrentChats: true, isAttendant: true, isManager: true, clinicRole: true, doctorName: true, createdAt: true },
    orderBy: { name: "asc" },
  });
}

export async function getAttendantPerformanceReport() {
  await requireAdminSession();

  const attendants = await prisma.user.findMany({
    where: { role: { in: ["CLINIC", "ADMIN"] } },
    select: {
      id: true,
      name: true,
      email: true,
      maxConcurrentChats: true,
      clinic: { select: { tradeName: true, name: true } },
    },
    orderBy: { name: "asc" },
  });

  const conversations = await prisma.conversation.findMany({
    where: { assignedUserId: { not: null } },
    select: {
      id: true,
      assignedUserId: true,
      status: true,
      resolutionReason: true,
      createdAt: true,
      resolvedAt: true,
    },
  });

  const attendantStats = attendants
    .map((attendant) => {
      const userConvs = conversations.filter((c) => c.assignedUserId === attendant.id);
      const assignedCount = userConvs.length;
      const openCount = userConvs.filter((c) => c.status === "OPEN").length;
      const resolvedConvs = userConvs.filter((c) => c.status === "RESOLVED");
      const resolvedCount = resolvedConvs.length;

      const reasonsCount = {
        AGENDAMENTO_CONCLUIDO: resolvedConvs.filter((c) => c.resolutionReason === "AGENDAMENTO_CONCLUIDO").length,
        DUVIDA_ESCLARECIDA: resolvedConvs.filter((c) => c.resolutionReason === "DUVIDA_ESCLARECIDA").length,
        ORCAMENTO_ENVIADO: resolvedConvs.filter((c) => c.resolutionReason === "ORCAMENTO_ENVIADO").length,
        SEM_RESPOSTA: resolvedConvs.filter((c) => c.resolutionReason === "SEM_RESPOSTA").length,
        CANCELAMENTO: resolvedConvs.filter((c) => c.resolutionReason === "CANCELAMENTO").length,
        ENCAMINHADO: resolvedConvs.filter((c) => c.resolutionReason === "ENCAMINHADO").length,
      };

      const conversionRate = resolvedCount > 0 ? (reasonsCount.AGENDAMENTO_CONCLUIDO / resolvedCount) * 100 : 0;

      return {
        id: attendant.id,
        name: attendant.name,
        email: attendant.email,
        clinicName: attendant.clinic?.tradeName || attendant.clinic?.name || "Plataforma",
        maxConcurrentChats: attendant.maxConcurrentChats ?? 5,
        assignedCount,
        openCount,
        resolvedCount,
        reasonsCount,
        conversionRate: Math.round(conversionRate * 10) / 10,
      };
    })
    .sort((a, b) => b.conversionRate - a.conversionRate || b.resolvedCount - a.resolvedCount);

  const totalResolved = conversations.filter((c) => c.status === "RESOLVED").length;
  const totalAgendados = conversations.filter((c) => c.resolutionReason === "AGENDAMENTO_CONCLUIDO").length;
  const totalCancelados = conversations.filter((c) => c.resolutionReason === "CANCELAMENTO").length;
  const globalConversionRate = totalResolved > 0 ? Math.round((totalAgendados / totalResolved) * 1000) / 10 : 0;

  const resolvedWithTimestamps = conversations.filter((c) => c.resolvedAt && c.createdAt);
  const avgMinutes =
    resolvedWithTimestamps.length > 0
      ? Math.round(
          resolvedWithTimestamps.reduce(
            (acc, c) => acc + (c.resolvedAt!.getTime() - c.createdAt.getTime()) / 60000,
            0
          ) / resolvedWithTimestamps.length
        )
      : 4;

  return {
    attendantStats,
    overview: {
      totalAssigned: conversations.length,
      totalResolved,
      totalAgendados,
      totalCancelados,
      globalConversionRate,
      tmrMinutes: avgMinutes,
      topAttendant: attendantStats[0]?.name || "Nenhum",
    },
  };
}

/** Auditoria de qualidade gerada por analyzeConversationQuality (ver conversation-quality.ts)
 * ao finalizar cada atendimento — sem backfill: só conversas resolvidas depois dessa
 * funcionalidade existir têm dado aqui, por isso pode aparecer vazio no começo. */
export async function getConversationQualityReport() {
  await requireAdminSession();

  const audits = await prisma.conversationQualityAudit.findMany({
    include: { conversation: { select: { clinic: { select: { tradeName: true } } } } },
    orderBy: { createdAt: "desc" },
  });

  const withFrt = audits.filter((a) => a.firstResponseSec !== null);
  const withTtr = audits.filter((a) => a.resolutionSec !== null);
  const avgFrtSec = withFrt.length > 0 ? Math.round(withFrt.reduce((acc, a) => acc + a.firstResponseSec!, 0) / withFrt.length) : null;
  const avgTtrSec = withTtr.length > 0 ? Math.round(withTtr.reduce((acc, a) => acc + a.resolutionSec!, 0) / withTtr.length) : null;

  const withSentiment = audits.filter((a) => a.sentiment !== null);
  const sentimentCounts = { POSITIVO: 0, NEUTRO: 0, NEGATIVO: 0 } as Record<string, number>;
  for (const a of withSentiment) {
    if (a.sentiment) sentimentCounts[a.sentiment] = (sentimentCounts[a.sentiment] ?? 0) + 1;
  }
  const sentimentPct = (key: string) =>
    withSentiment.length > 0 ? Math.round(((sentimentCounts[key] ?? 0) / withSentiment.length) * 1000) / 10 : 0;

  const negativeConversations = audits
    .filter((a) => a.sentiment === "NEGATIVO")
    .slice(0, 10)
    .map((a) => ({
      conversationId: a.conversationId,
      clinicName: a.conversation.clinic.tradeName,
      date: a.createdAt,
      summary: a.summary || "",
    }));

  return {
    totalAudited: audits.length,
    avgFrtSec,
    avgTtrSec,
    sentimentPositivePct: sentimentPct("POSITIVO"),
    sentimentNeutroPct: sentimentPct("NEUTRO"),
    sentimentNegativoPct: sentimentPct("NEGATIVO"),
    negativeConversations,
  };
}
