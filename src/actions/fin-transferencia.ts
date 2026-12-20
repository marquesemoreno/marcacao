"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { erroDe, pode, Recusa, ymd } from "@/lib/fin/conciliacao-nucleo";
import { TIPO_ESPERA } from "@/lib/fin/conta-espera";
import { conferirTransferencia } from "@/lib/fin/transferencia";

const limpar = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");
const hojeBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

function revalidar() {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
}

type Resultado = { ok: true } | { ok: false; error: string };

/** Transferência entre contas da empresa: os dois lados entram na mesma transação, ou nenhum. */
export async function transferir(
  input: { deContaId: string; paraContaId: string; valorCentavos: number; data: string; observacao?: string },
  entidadeId?: string,
): Promise<Resultado> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const perm = pode(ctx, "APROVADO", "pagar");
  if (!perm.ok) return { ok: false, error: perm.erro };
  const [deId, paraId, data] = [String(input?.deContaId), String(input?.paraContaId), String(input?.data)];
  const valor = Number(input?.valorCentavos);
  const obs = limpar(input?.observacao, 150);
  try {
    const id = await prisma.$transaction(async (tx) => {
      const contas = (
        await tx.finContaBancaria.findMany({ where: { entidadeId: ctx.entidadeId, id: { in: [deId, paraId] } }, select: { id: true, apelido: true, tipo: true, ativo: true, saldoInicialData: true } })
      ).map((c) => ({ ...c, saldoInicialData: ymd(c.saldoInicialData) }));
      const de = contas.find((c) => c.id === deId) ?? null;
      const para = contas.find((c) => c.id === paraId) ?? null;
      const recusa = conferirTransferencia({ de, para, valorCentavos: valor, data, hoje: hojeBahia() });
      if (recusa || !de || !para) throw new Recusa(recusa ?? "Conta bancária não encontrada.");
      const comum = { entidadeId: ctx.entidadeId, dataCaixa: new Date(`${data}T00:00:00Z`), tipo: "TRANSFERENCIA", origem: "CONECTA", criadoPor: ctx.userId };
      const sufixo = obs ? `: ${obs}` : "";
      const saida = await tx.finMovimento.create({ data: { ...comum, contaBancariaId: de.id, valorCentavos: BigInt(-valor), descricao: `Para ${para.apelido}${sufixo}` }, select: { id: true } });
      await tx.finMovimento.create({ data: { ...comum, contaBancariaId: para.id, valorCentavos: BigInt(valor), transferenciaParId: saida.id, descricao: `De ${de.apelido}${sufixo}` } });
      return saida.id;
    });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.transferencia.lancar", entity: "FinMovimento", entityId: id, before: null, after: { de: deId, para: paraId, valorCentavos: valor, data } }).catch(() => {});
    revalidar();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: erroDe(e) };
  }
}

/** Desfaz a transferência: um estorno para cada lado, na data original. `movimentoId` é o lado que
 * aponta o par (o que a lista da Conciliação mostra). */
export async function estornarTransferencia(movimentoId: string, motivo: string, entidadeId?: string): Promise<Resultado> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const porque = limpar(motivo, 300);
  if (!porque) return { ok: false, error: "Diga o motivo do estorno." };
  const perm = pode(ctx, "PAGO", "estornar_pagamento");
  if (!perm.ok) return { ok: false, error: perm.erro };
  const select = {
    id: true,
    contaBancariaId: true,
    dataCaixa: true,
    valorCentavos: true,
    transferenciaParId: true,
    estorno: { select: { id: true } },
    conciliacoes: { where: { desfeitaEm: null }, select: { id: true } },
  } as const;
  try {
    await prisma.$transaction(async (tx) => {
      const where = { entidadeId: ctx.entidadeId, tipo: "TRANSFERENCIA", conta: { tipo: { not: TIPO_ESPERA } } };
      const lado = await tx.finMovimento.findFirst({ where: { ...where, id: String(movimentoId) }, select });
      const [par] = lado?.transferenciaParId ? await tx.finMovimento.findMany({ where: { ...where, id: lado.transferenciaParId }, select }) : [];
      if (!lado || !par) throw new Recusa("Transferência não encontrada.");
      if (lado.estorno || par.estorno) throw new Recusa("Esta transferência já foi estornada.");
      if (lado.conciliacoes.length || par.conciliacoes.length) throw new Recusa("Transferência conciliada com o extrato: desfaça a conciliação antes.");
      for (const m of [par, lado])
        await tx.finMovimento.create({
          data: {
            entidadeId: ctx.entidadeId,
            contaBancariaId: m.contaBancariaId,
            dataCaixa: m.dataCaixa,
            tipo: "ESTORNO",
            valorCentavos: -m.valorCentavos,
            estornoDeId: m.id,
            descricao: `Estorno: ${porque}`,
            criadoPor: ctx.userId,
          },
        });
    });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.transferencia.estornar", entity: "FinMovimento", entityId: movimentoId, before: null, after: { motivo: porque } }).catch(() => {});
    revalidar();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: erroDe(e) };
  }
}
