"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { devidoDaConta, emailCobranca, NAO_COBRA, PASSOS_COBRANCA, podeCobrar, remetenteCobranca } from "@/lib/fin/cobranca";
import { pixDaConta, recebedorPix } from "@/lib/fin/pix";
import { saldoParcela } from "@/lib/fin/baixa";
import { sendEmailViaResend } from "@/lib/resend";

/** Régua de cobrança: grava o passo cobrado (WhatsApp de quem cobra, ou e-mail enviado daqui) ou
 * pulado. A fila do dia vem com Contas a receber (getContasPagar). */

type Res = { ok: true } | { ok: false; error: string };
type Ctx = Awaited<ReturnType<typeof resolveFinEntidade>>;

/** Grava o passo; o único (conta, passo) do banco garante que duas pessoas não cobram o mesmo. */
async function reservar(ctx: Ctx, tituloId: string, passo: number, canal: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const c = await prisma.finCobranca.create({ data: { entidadeId: ctx.entidadeId, tituloId, passo, canal, feitoPor: ctx.userId } });
    return { ok: true, id: c.id };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, error: "Este passo já foi registrado por outra pessoa." };
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return { ok: false, error: "A régua de cobrança fica disponível depois que a atualização do banco for aplicada." };
    throw e;
  }
}

export async function registrarCobranca(tituloId: string, passo: number, canal: "WHATSAPP" | "PULADO", entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!podeCobrar(ctx)) return { ok: false, error: NAO_COBRA };
  if (!(PASSOS_COBRANCA as readonly number[]).includes(passo) || (canal !== "WHATSAPP" && canal !== "PULADO")) return { ok: false, error: "Passo inválido." };
  const t = await prisma.finTitulo.findFirst({ where: { id: tituloId, entidadeId: ctx.entidadeId, natureza: "RECEBER" }, select: { etapa: true } });
  if (!t) return { ok: false, error: "Conta não encontrada." };
  if (t.etapa !== "APROVADO") return { ok: false, error: "Esta conta não está em aberto." };
  const r = await reservar(ctx, tituloId, passo, canal);
  if (!r.ok) return r;
  revalidatePath("/clinic/financeiro");
  return { ok: true };
}

/** Envia o passo de hoje por e-mail. Reserva o passo antes de enviar (não sai duas vezes) e
 * desfaz a reserva se o e-mail não sair. */
export async function cobrarPorEmail(tituloId: string, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!podeCobrar(ctx)) return { ok: false, error: NAO_COBRA };
  const t = await prisma.finTitulo.findFirst({
    where: { id: tituloId, entidadeId: ctx.entidadeId, natureza: "RECEBER" },
    select: {
      etapa: true,
      descricao: true,
      contraparte: { select: { telefone: true, email: true } },
      parcelas: { orderBy: { numero: "asc" }, select: { id: true, vencimento: true, valorCentavos: true } },
      entidade: { select: { nome: true, pixChave: true, pixNome: true, clinic: { select: { whatsapp: true, phone: true, city: true } } } },
    },
  });
  if (!t) return { ok: false, error: "Conta não encontrada." };
  const parcela = t.parcelas[0];
  const [baixas, feitas] = parcela
    ? await Promise.all([
        prisma.finMovimento.findMany({ where: { parcelaId: parcela.id, tipo: "BAIXA", estorno: { is: null } }, select: { principalCentavos: true } }),
        prisma.finCobranca.findMany({ where: { tituloId }, select: { passo: true } }),
      ])
    : [[], []];
  const faltaCentavos = parcela ? saldoParcela(Number(parcela.valorCentavos), baixas.map((b) => ({ principalCentavos: Number(b.principalCentavos ?? 0) }))) : 0;
  const devido = devidoDaConta({
    etapa: t.etapa,
    faltaCentavos,
    vencimento: parcela ? parcela.vencimento.toISOString().slice(0, 10) : null,
    descricao: t.descricao,
    telefone: t.contraparte?.telefone ?? null,
    email: t.contraparte?.email ?? null,
    feitos: feitas.map((f) => f.passo),
    clinica: t.entidade.nome,
    hoje: new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10),
    pix: pixDaConta({ etapa: t.etapa, faltaCentavos, tituloId, recebedor: recebedorPix(t.entidade) }),
  });
  if (!devido) return { ok: false, error: "Esta conta não tem cobrança para hoje." };
  if (!devido.email) return { ok: false, error: "O contato não tem e-mail: cadastre em Cadastros." };
  const from = remetenteCobranca(process.env.BROADCAST_EMAIL_FROM ?? "", t.entidade.nome);
  if (!from || !process.env.RESEND_API_KEY) return { ok: false, error: "O envio de e-mail não está configurado." };

  const r = await reservar(ctx, tituloId, devido.passo, "EMAIL");
  if (!r.ok) return r;
  const email = emailCobranca({ passo: devido.passo, descricao: t.descricao, mensagem: devido.mensagem, clinica: t.entidade.nome, contato: t.entidade.clinic?.whatsapp ?? t.entidade.clinic?.phone ?? null });
  const envio = await sendEmailViaResend({ apiKey: process.env.RESEND_API_KEY, from, to: devido.email, ...email, idempotencyKey: r.id });
  if (!envio.success) {
    await prisma.finCobranca.delete({ where: { id: r.id } });
    return { ok: false, error: `O e-mail não saiu (${envio.error}). Tente de novo.` };
  }
  revalidatePath("/clinic/financeiro");
  return { ok: true };
}
