"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { PASSOS_COBRANCA } from "@/lib/fin/cobranca";

/** Régua de cobrança: grava o passo cobrado (WhatsApp de quem cobra) ou pulado. A fila do dia
 * vem com Contas a receber (getContasPagar). */

type Res = { ok: true } | { ok: false; error: string };

export async function registrarCobranca(tituloId: string, passo: number, canal: "WHATSAPP" | "PULADO", entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!(ctx.papel === "SOCIO" || ctx.papel === "ANALISTA" || (ctx.papel === "GESTOR" && !ctx.escritorioId))) return { ok: false, error: "A cobrança desta empresa é feita pelo escritório." };
  if (!(PASSOS_COBRANCA as readonly number[]).includes(passo) || (canal !== "WHATSAPP" && canal !== "PULADO")) return { ok: false, error: "Passo inválido." };
  const t = await prisma.finTitulo.findFirst({ where: { id: tituloId, entidadeId: ctx.entidadeId, natureza: "RECEBER" }, select: { etapa: true } });
  if (!t) return { ok: false, error: "Conta não encontrada." };
  if (t.etapa !== "APROVADO") return { ok: false, error: "Esta conta não está em aberto." };
  try {
    await prisma.finCobranca.create({ data: { entidadeId: ctx.entidadeId, tituloId, passo, canal, feitoPor: ctx.userId } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, error: "Este passo já foi registrado por outra pessoa." };
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return { ok: false, error: "A régua de cobrança fica disponível depois que a atualização do banco for aplicada." };
    throw e;
  }
  revalidatePath("/clinic/financeiro");
  return { ok: true };
}
