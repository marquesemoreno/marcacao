"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { pendenciasEspera, TIPO_ESPERA } from "@/lib/fin/conta-espera";
import { fechaMes, podeFechar, podeReabrir } from "@/lib/fin/fechamento";
import { mesValido } from "@/lib/fin/pasta-mes";

/** Fechar o mês com trava: confere a regra (lib/fin/fechamento) com o que está no banco. A trava
 * de fato é o gatilho fin_trava_mes, que recusa movimento e parte de conta no mês fechado. */

type Res = { ok: true; aviso?: string } | { ok: false; error: string };
const hojeBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
const SEM_MIGRATION = "O fechamento do mês fica disponível depois que a atualização do banco for aplicada.";
const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function fechadosDe(entidadeId: string) {
  return (await prisma.finFechamentoMensal.findMany({ where: { entidadeId, status: "FECHADO" }, select: { competencia: true } })).map((f) => f.competencia);
}

export async function getFechamentoMes(mes: string, entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const podeFecharPapel = fechaMes(ctx.papel, !ctx.escritorioId);
  if (!mesValido(mes)) return { ok: true as const, fechado: false, por: null, em: null, podeFechar: podeFecharPapel };
  try {
    const f = await prisma.finFechamentoMensal.findUnique({ where: { entidadeId_competencia: { entidadeId: ctx.entidadeId, competencia: mes } } });
    const fechado = f?.status === "FECHADO";
    const por = fechado && f.fechadoPor ? ((await prisma.user.findUnique({ where: { id: f.fechadoPor }, select: { name: true } }))?.name ?? null) : null;
    return { ok: true as const, fechado, por, em: fechado ? f.fechadoEm.toISOString() : null, podeFechar: podeFecharPapel };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, error: SEM_MIGRATION };
    throw e;
  }
}

export async function fecharMes(mes: string, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!mesValido(mes)) return { ok: false, error: "Mês inválido." };
  let abertas = 0;
  try {
    const [y, mm] = mes.split("-").map(Number);
    const extrato = await prisma.finExtratoLinha.count({
      where: { entidadeId: ctx.entidadeId, data: { gte: new Date(`${mes}-01T00:00:00Z`), lte: new Date(Date.UTC(y, mm, 0)) }, status: { in: ["PENDENTE", "SUGERIDA"] }, conta: { tipo: { not: TIPO_ESPERA } } },
    });
    const conta = await prisma.finContaBancaria.findFirst({ where: { entidadeId: ctx.entidadeId, tipo: TIPO_ESPERA }, select: { id: true } });
    const movs = conta
      ? await prisma.finMovimento.findMany({ where: { contaBancariaId: conta.id }, select: { id: true, tipo: true, valorCentavos: true, origemId: true, dataCaixa: true, descricao: true, estorno: { select: { id: true } } }, take: 5000 })
      : [];
    const hoje = hojeBahia();
    const espera = pendenciasEspera(
      movs.map((x) => ({ id: x.id, tipo: x.tipo, valorCentavos: Number(x.valorCentavos), origemId: x.origemId, data: ymd(x.dataCaixa), descricao: x.descricao, estornado: !!x.estorno })),
      hoje,
    ).itens.filter((i) => i.data.startsWith(mes)).length;
    const r = podeFechar({ mes, hoje, papel: ctx.papel, semEscritorio: !ctx.escritorioId, fechados: await fechadosDe(ctx.entidadeId), pendencias: { extrato, espera } });
    if (!r.ok) return { ok: false, error: r.erro };
    const agora = new Date();
    const dados = { status: "FECHADO", fechadoPor: ctx.userId, fechadoEm: agora };
    const f = await prisma.finFechamentoMensal.upsert({
      where: { entidadeId_competencia: { entidadeId: ctx.entidadeId, competencia: mes } },
      create: { entidadeId: ctx.entidadeId, competencia: mes, ...dados },
      update: dados,
      select: { id: true },
    });
    await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "FECHAMENTO", alvoId: f.id, evento: "fechar_mes", para: mes, papel: ctx.papel, userId: ctx.userId } });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.mes.fechar", entity: "FinFechamentoMensal", entityId: f.id, before: null, after: { competencia: mes } }).catch(() => {});
    // Tarefa do roteiro em aberto não impede fechar: só avisa.
    abertas = await prisma.finTarefa.count({ where: { entidadeId: ctx.entidadeId, mesRef: mes, chave: { not: null }, concluidaEm: null } });
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: SEM_MIGRATION };
    throw e;
  }
  revalidatePath("/clinic/financeiro");
  const rot = mes.split("-").reverse().join("/");
  return abertas ? { ok: true, aviso: `${abertas === 1 ? "Ficou 1 tarefa" : `Ficaram ${abertas} tarefas`} do roteiro de fechamento de ${rot} em aberto.` } : { ok: true };
}

export async function reabrirMes(mes: string, motivo: string, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const texto = String(motivo ?? "").trim().slice(0, 300);
  try {
    const r = podeReabrir({ mes, motivo: texto, papel: ctx.papel, semEscritorio: !ctx.escritorioId, fechados: await fechadosDe(ctx.entidadeId) });
    if (!r.ok) return { ok: false, error: r.erro };
    const f = await prisma.finFechamentoMensal.update({
      where: { entidadeId_competencia: { entidadeId: ctx.entidadeId, competencia: mes } },
      data: { status: "REABERTO", reabertoPor: ctx.userId, reabertoEm: new Date(), reabertoMotivo: texto },
      select: { id: true },
    });
    await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "FECHAMENTO", alvoId: f.id, evento: "reabrir_mes", de: mes, papel: ctx.papel, userId: ctx.userId, motivo: texto } });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.mes.reabrir", entity: "FinFechamentoMensal", entityId: f.id, before: { status: "FECHADO" }, after: { status: "REABERTO", motivo: texto } }).catch(() => {});
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: SEM_MIGRATION };
    throw e;
  }
  revalidatePath("/clinic/financeiro");
  return { ok: true };
}
