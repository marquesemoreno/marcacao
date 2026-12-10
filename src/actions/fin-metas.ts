"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { META_PADRAO } from "@/lib/fin/metas";

/** Metas do mês (Prioridade 2, item 8): faturamento, resultado e teto de gasto. */
type Res = { ok: true } | { ok: false; error: string };

const valor = (v: unknown, podeNegativo: boolean): bigint | null | "erro" => {
  if (v == null || v === "") return null;
  const x = Math.round(Number(v));
  if (!Number.isFinite(x) || (!podeNegativo && x < 0)) return "erro";
  return BigInt(x);
};

export async function salvarMeta(
  input: { mes: string; receitaCentavos: number | null; resultadoCentavos: number | null; gastoMaxCentavos: number | null },
  entidadeId?: string,
): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const mes = String(input.mes ?? "");
  if (mes !== META_PADRAO && !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return { ok: false, error: "Mês inválido." };
  const receita = valor(input.receitaCentavos, false);
  const resultado = valor(input.resultadoCentavos, true);
  const gasto = valor(input.gastoMaxCentavos, false);
  if (receita === "erro" || resultado === "erro" || gasto === "erro") return { ok: false, error: "Confira os valores das metas." };
  try {
    if (receita == null && resultado == null && gasto == null) {
      await prisma.finMeta.deleteMany({ where: { entidadeId: ctx.entidadeId, mes } });
    } else {
      const data = { receitaCentavos: receita, resultadoCentavos: resultado, gastoMaxCentavos: gasto, atualizadoPor: ctx.userId };
      await prisma.finMeta.upsert({ where: { entidadeId_mes: { entidadeId: ctx.entidadeId, mes } }, create: { entidadeId: ctx.entidadeId, mes, ...data }, update: data });
    }
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.meta.salvar", entity: "FinMeta", entityId: `${ctx.entidadeId}:${mes}`, before: null, after: { receita: input.receitaCentavos, resultado: input.resultadoCentavos, gasto: input.gastoMaxCentavos } }).catch(() => {});
    revalidatePath("/clinic/financeiro", "layout");
    revalidatePath("/bpo", "layout");
    return { ok: true };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return { ok: false, error: "As metas aparecem depois que a atualização do banco (metas) for aplicada." };
    throw e;
  }
}

/** Fatia 4f: meta de uma conta do plano (código "4.2", "1.1"…). Valor vazio apaga. Só R$. */
export async function salvarMetaConta(input: { mes: string; contaCodigo: string; valorCentavos: number | null }, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const mes = String(input.mes ?? "");
  const contaCodigo = String(input.contaCodigo ?? "");
  if (mes !== META_PADRAO && !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return { ok: false, error: "Mês inválido." };
  if (!/^[1-6](\.\d{1,3}){0,3}$/.test(contaCodigo)) return { ok: false, error: "Escolha uma conta da DRE." };
  const v = valor(input.valorCentavos, false);
  if (v === "erro") return { ok: false, error: "Confira o valor da meta." };
  try {
    const chave = { entidadeId_mes_contaCodigo: { entidadeId: ctx.entidadeId, mes, contaCodigo } };
    if (v == null) await prisma.finMetaConta.deleteMany({ where: { entidadeId: ctx.entidadeId, mes, contaCodigo } });
    else await prisma.finMetaConta.upsert({ where: chave, create: { entidadeId: ctx.entidadeId, mes, contaCodigo, valorCentavos: v, atualizadoPor: ctx.userId }, update: { valorCentavos: v, atualizadoPor: ctx.userId } });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.meta_conta.salvar", entity: "FinMetaConta", entityId: `${ctx.entidadeId}:${mes}:${contaCodigo}`, before: null, after: { valor: input.valorCentavos } }).catch(() => {});
    revalidatePath("/clinic/financeiro", "layout");
    revalidatePath("/bpo", "layout");
    return { ok: true };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return { ok: false, error: "A meta por conta aparece depois que a atualização do banco for aplicada." };
    throw e;
  }
}
