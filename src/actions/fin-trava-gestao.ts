"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { finCan } from "@/lib/fin/fin-permissions";
import { recordAudit } from "@/lib/audit-server";
import { gestaoTravada } from "@/lib/fin/trava-gestao";

/** Chave do BPO por cliente: a gestão da clínica pode ou não cadastrar no Balanço e na Precificação. */
export async function getTravaGestao(entidadeId: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!ctx.viaBpo || !ctx.escritorioId) return null;
  return { travada: await gestaoTravada(ctx.entidadeId, ctx.escritorioId), podeMudar: finCan(ctx.papel, "fin.config") };
}

export async function setTravaGestao(entidadeId: string, travar: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!entidadeId) return { ok: false, error: "Cliente inválido." };
  const ctx = await resolveFinEntidade(entidadeId, "fin.config");
  if (!ctx.viaBpo || !ctx.escritorioId) return { ok: false, error: "Só o escritório muda esta chave." };
  if (travar) await prisma.finTravaGestao.upsert({ where: { entidadeId: ctx.entidadeId }, create: { entidadeId: ctx.entidadeId, criadoPor: ctx.userId }, update: {} });
  else await prisma.finTravaGestao.deleteMany({ where: { entidadeId: ctx.entidadeId } });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: travar ? "fin.trava_gestao.travar" : "fin.trava_gestao.liberar", entity: "FinEntidade", entityId: ctx.entidadeId, before: null, after: null }).catch(() => {});
  revalidatePath("/bpo", "layout");
  revalidatePath("/clinic/financeiro", "layout");
  return { ok: true };
}
