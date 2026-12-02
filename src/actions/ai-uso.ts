"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdminSession, requireClinicSession } from "@/lib/session";
import { recordAudit } from "@/lib/audit-server";
import { linhasUsoMes, resumoUsoDaClinica } from "@/lib/ai-uso-server";
import { resumoUsoMes } from "@/lib/ai-uso";

/** Consumo de IA (Prioridade 3, item 15). Clínica vê o próprio; admin vê todas e define o limite. */
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function getUsoIaClinica() {
  const { clinicId } = await requireClinicSession();
  return resumoUsoDaClinica(clinicId, hoje().slice(0, 7));
}

export type UsoAdminRow = { clinicId: string; nome: string; tokens: number; chamadas: number; limiteTokens: number | null; pctBp: number | null; situacao: string | null; projecaoTokens: number | null; maiorFuncao: string | null };

export async function getUsoIaAdmin(mesIn?: string): Promise<{ disponivel: boolean; mes: string; rows: UsoAdminRow[] }> {
  await requireAdminSession();
  const mes = mesIn && MES.test(mesIn) ? mesIn : hoje().slice(0, 7);
  const clinicas = await prisma.clinic.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  try {
    const ids = clinicas.map((c) => c.id);
    const [linhas, limites] = await Promise.all([linhasUsoMes(ids, mes), prisma.aiLimite.findMany({ where: { clinicId: { in: ids } } })]);
    const lim = new Map(limites.map((l) => [l.clinicId, Number(l.limiteTokensMes)]));
    const rows = clinicas.map((c): UsoAdminRow => {
      const r = resumoUsoMes(
        linhas.filter((l) => l.clinicId === c.id),
        { mes, hoje: hoje(), limiteTokens: lim.get(c.id) ?? null },
      );
      return {
        clinicId: c.id,
        nome: c.name,
        tokens: r.tokens,
        chamadas: r.chamadas,
        limiteTokens: r.limite?.limiteTokens ?? null,
        pctBp: r.limite?.pctBp ?? null,
        situacao: r.limite?.situacao ?? null,
        projecaoTokens: r.limite?.projecaoTokens ?? null,
        maiorFuncao: r.porFuncao[0]?.rotulo ?? null,
      };
    });
    rows.sort((a, b) => b.tokens - a.tokens || a.nome.localeCompare(b.nome, "pt-BR"));
    return { disponivel: true, mes, rows };
  } catch {
    return { disponivel: false, mes, rows: [] };
  }
}

/** Define (ou tira, com null) o limite mensal de tokens de uma clínica. */
export async function salvarLimiteIa(clinicId: string, tokens: number | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const { userId } = await requireAdminSession();
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { id: true } });
  if (!clinic) return { ok: false, error: "Clínica não encontrada." };
  if (tokens == null) {
    await prisma.aiLimite.deleteMany({ where: { clinicId } });
  } else {
    const t = Math.round(Number(tokens));
    if (!Number.isFinite(t) || t <= 0) return { ok: false, error: "Limite precisa ser maior que zero." };
    await prisma.aiLimite.upsert({ where: { clinicId }, create: { clinicId, limiteTokensMes: BigInt(t), atualizadoPor: userId }, update: { limiteTokensMes: BigInt(t), atualizadoPor: userId } });
  }
  await recordAudit({ clinicId, userId, action: "ai.limite.salvar", entity: "AiLimite", entityId: clinicId, before: null, after: { tokens } }).catch(() => {});
  revalidatePath("/admin/ia-uso");
  return { ok: true };
}
