import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { calcularBaixa, saldoParcela, statusTitulo } from "@/lib/fin/baixa";
import { resolucaoValida } from "@/lib/fin/conta-espera";
import { transicao, type EtapaPagar, type EventoPagar } from "@/lib/fin/workflow";
import { formatBRL } from "@/lib/fin/money";
import type { CondicaoRegra, RegraConciliacao } from "@/lib/fin/regras-conciliacao";

/** Núcleo da baixa e da conciliação (B4), sempre dentro de uma transação. Só o servidor usa:
 * as actions de fin-conciliacao.ts e fin-regras.ts. */

export type Ctx = Awaited<ReturnType<typeof resolveFinEntidade>>;
export type Tx = Prisma.TransactionClient;
export class Recusa extends Error {}

export const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
export const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
/** Coluna nova (B4b) ainda não existe no banco. */
export const semColuna = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2022";
export const ymd = (d: Date) => d.toISOString().slice(0, 10);

export const pode = (ctx: Ctx, etapa: EtapaPagar, evento: EventoPagar) => transicao({ etapa, evento, papel: ctx.papel, ctx: { semEscritorio: !ctx.escritorioId } });

/** Recalcula status da parcela e do título; quitado → etapa PAGO. Trava pela versão do título. */
export async function baixarNaTx(
  tx: Tx,
  ctx: Ctx,
  b: { parcelaId: string; contaBancariaId: string; data: string; pago: number; desconto: number; juros: number; multa: number; origem: "CONECTA" | "EXTRATO"; origemId?: string; descricao?: string; sentido?: "ENTRADA" | "SAIDA" },
) {
  const parcela = await tx.finParcela.findFirst({
    where: { id: b.parcelaId, titulo: { entidadeId: ctx.entidadeId, natureza: { in: ["PAGAR", "RECEBER"] } } },
    select: {
      id: true,
      valorCentavos: true,
      titulo: { select: { id: true, natureza: true, etapa: true, versao: true, descricao: true, parcelas: { select: { id: true, status: true } } } },
      movimentos: { where: { tipo: { in: ["BAIXA", "ESTORNO"] } }, select: { principalCentavos: true } },
    },
  });
  if (!parcela) throw new Recusa("Conta não encontrada.");
  const titulo = parcela.titulo;
  const etapa = titulo.etapa as EtapaPagar;
  if (etapa !== "APROVADO" && etapa !== "AGENDADO") throw new Recusa(`"${titulo.descricao}" precisa estar aprovada para ser paga.`);
  const perm = pode(ctx, etapa, "pagar");
  if (!perm.ok) throw new Recusa(perm.erro);
  const conta = await tx.finContaBancaria.findFirst({ where: { id: b.contaBancariaId, entidadeId: ctx.entidadeId, ativo: true }, select: { id: true } });
  if (!conta) throw new Recusa("Escolha a conta bancária.");

  const saldo = saldoParcela(Number(parcela.valorCentavos), parcela.movimentos.map((m) => ({ principalCentavos: Number(m.principalCentavos ?? 0) })));
  // Valor que veio do banco (extrato ou conta de espera): o sentido tem de bater com a conta.
  if (b.sentido) {
    const v = resolucaoValida({ sentido: b.sentido, valorCentavos: b.pago }, { tipo: "CONTA", natureza: titulo.natureza, saldoParcelaCentavos: saldo });
    if (!v.ok) throw new Recusa(v.erro);
  }
  const c = calcularBaixa({ saldoCentavos: saldo, pagoCentavos: b.pago, descontoCentavos: b.desconto, jurosCentavos: b.juros, multaCentavos: b.multa });
  if (!c.ok) throw new Recusa(`${titulo.descricao}: ${c.erro}`);

  const mov = await tx.finMovimento.create({
    data: {
      entidadeId: ctx.entidadeId,
      contaBancariaId: conta.id,
      dataCaixa: new Date(`${b.data}T00:00:00Z`),
      tipo: "BAIXA",
      // Conta a receber (2e-2): o dinheiro entra; a pagar, sai.
      valorCentavos: BigInt(titulo.natureza === "RECEBER" ? b.pago : -b.pago),
      parcelaId: parcela.id,
      principalCentavos: BigInt(c.principalCentavos),
      descontoCentavos: BigInt(b.desconto),
      jurosCentavos: BigInt(b.juros),
      multaCentavos: BigInt(b.multa),
      descricao: b.descricao ?? titulo.descricao,
      origem: b.origem,
      origemId: b.origemId ?? null,
      criadoPor: ctx.userId,
    },
    select: { id: true },
  });
  const novaParcela = c.quita ? "QUITADA" : "PARCIAL";
  await tx.finParcela.update({ where: { id: parcela.id }, data: { status: novaParcela } });
  const status = statusTitulo(titulo.parcelas.map((p) => (p.id === parcela.id ? novaParcela : p.status)));
  const destino: EtapaPagar = status === "QUITADO" ? "PAGO" : etapa;
  const u = await tx.finTitulo.updateMany({ where: { id: titulo.id, etapa, versao: titulo.versao }, data: { status, etapa: destino, versao: { increment: 1 } } });
  if (!u.count) throw new Recusa("Outra pessoa mudou esta conta agora. Recarregue a tela.");
  await tx.finEvento.create({
    data: {
      entidadeId: ctx.entidadeId,
      alvo: "TITULO",
      alvoId: titulo.id,
      evento: "pagar",
      de: etapa,
      para: destino,
      papel: ctx.papel,
      userId: ctx.userId,
      motivo: c.quita ? null : `${titulo.natureza === "RECEBER" ? "Recebido" : "Pago"} em parte: ${formatBRL(c.principalCentavos)} (faltam ${formatBRL(c.novoSaldoCentavos)})`,
    },
  });
  return { movimentoId: mov.id, tituloId: titulo.id };
}

/** Título PAGO cujos pagamentos vivos estão todos conciliados → CONCILIADO. */
export async function marcarConciliado(tx: Tx, ctx: Ctx, tituloId: string) {
  const t = await tx.finTitulo.findUnique({ where: { id: tituloId }, select: { etapa: true, versao: true } });
  if (t?.etapa !== "PAGO") return;
  const vivos = await tx.finMovimento.findMany({
    where: { tipo: "BAIXA", estorno: { is: null }, parcela: { tituloId } },
    select: { conciliacoes: { where: { desfeitaEm: null }, select: { id: true } } },
  });
  if (!vivos.length || vivos.some((m) => !m.conciliacoes.length)) return;
  const u = await tx.finTitulo.updateMany({ where: { id: tituloId, etapa: "PAGO", versao: t.versao }, data: { etapa: "CONCILIADO", versao: { increment: 1 } } });
  if (u.count) await tx.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "TITULO", alvoId: tituloId, evento: "conciliar", de: "PAGO", para: "CONCILIADO", papel: ctx.papel, userId: ctx.userId } });
}

export async function conciliarNaTx(tx: Tx, ctx: Ctx, linhaId: string, movimentoId: string, regra: "VALOR_DATA" | "MANUAL" | "REGRA", confiancaBp: number | null) {
  const linha = await tx.finExtratoLinha.findFirst({ where: { id: linhaId, entidadeId: ctx.entidadeId }, select: { id: true, status: true, valorCentavos: true, contaBancariaId: true } });
  if (!linha) throw new Recusa("Linha do extrato não encontrada.");
  if (linha.status === "CONCILIADA") throw new Recusa("Esta linha já foi conciliada.");
  const mov = await tx.finMovimento.findFirst({
    where: { id: movimentoId, entidadeId: ctx.entidadeId },
    select: { id: true, tipo: true, valorCentavos: true, contaBancariaId: true, criadoPor: true, origem: true, transferenciaParId: true, parcela: { select: { tituloId: true } }, estorno: { select: { id: true } }, conciliacoes: { where: { desfeitaEm: null }, select: { id: true } } },
  });
  if (!mov) throw new Recusa("Lançamento não encontrado.");
  if (mov.contaBancariaId !== linha.contaBancariaId) throw new Recusa("O lançamento é de outra conta bancária.");
  if (mov.valorCentavos !== linha.valorCentavos) throw new Recusa("Valores diferentes: confira o lançamento.");
  if (mov.tipo === "ESTORNO" || mov.estorno) throw new Recusa("Este lançamento foi estornado.");
  if (mov.conciliacoes.length) throw new Recusa("Este lançamento já está conciliado com outra linha.");
  // Revisor ≠ preparador (§4.1): quem lançou o pagamento não concilia — salvo sem escritório
  // (uma pessoa só), quando o movimento nasceu da própria linha do extrato ou quando é o outro lado
  // de uma transferência que nasceu do extrato (o banco já provou a saída ou a entrada).
  const par = mov.tipo === "TRANSFERENCIA" && mov.transferenciaParId ? await tx.finMovimento.findFirst({ where: { id: mov.transferenciaParId, entidadeId: ctx.entidadeId }, select: { origem: true } }) : null;
  const preparadoPor = mov.origem === "EXTRATO" || par?.origem === "EXTRATO" ? null : mov.criadoPor;
  const sozinho = !ctx.escritorioId;
  if (!sozinho && preparadoPor && preparadoPor === ctx.userId) throw new Recusa("Quem lançou o pagamento não concilia: peça a outra pessoa.");
  await tx.finConciliacao.create({
    data: {
      entidadeId: ctx.entidadeId,
      grupoId: randomUUID(),
      extratoLinhaId: linha.id,
      movimentoId: mov.id,
      regra,
      confiancaBp,
      preparadoPor,
      revisadoPor: preparadoPor === ctx.userId ? null : ctx.userId,
    },
  });
  await tx.finExtratoLinha.update({ where: { id: linha.id }, data: { status: "CONCILIADA" } });
  if (mov.tipo === "BAIXA" && mov.parcela) await marcarConciliado(tx, ctx, mov.parcela.tituloId);
}

export function erroDe(e: unknown): string {
  if (e instanceof Recusa) return e.message;
  const bloqueio = e instanceof Error ? /BLOQUEIO\|([^|]+)\|/.exec(e.message) : null;
  if (bloqueio) return bloqueio[1];
  if (isUnique(e)) return "Já registrado (feito agora por outra pessoa?). Recarregue a tela.";
  const m = e instanceof Error ? e.message : "";
  if (/não se altera|outra empresa|contas bancárias diferentes/.test(m)) return m.replace(/^[\s\S]*?(Movimento|Conta|Parcela|Estorno|Comprovante|Linha|Conciliação)/, "$1");
  throw e;
}

/** Regra do banco → formato da lib pura. */
export async function regrasDaEntidade(db: Tx, entidadeId: string) {
  const rs = await db.finRegraConciliacao.findMany({ where: { entidadeId }, orderBy: [{ ordem: "asc" }, { createdAt: "asc" }] });
  return rs.map((r) => ({
    id: r.id,
    nome: r.nome,
    ordem: r.ordem,
    ativa: r.ativa,
    contaBancariaId: r.contaBancariaId,
    sentido: r.sentido as RegraConciliacao["sentido"],
    juncao: r.juncao as RegraConciliacao["juncao"],
    condicoes: (Array.isArray(r.condicoes) ? r.condicoes : []) as unknown as CondicaoRegra[],
    acao: r.acao as RegraConciliacao["acao"],
    despesa: r.despesaContaId ? { contaId: r.despesaContaId, centroCustoId: r.despesaCentroCustoId, contraparteId: r.despesaContraparteId, descricao: r.despesaDescricao ?? "" } : null,
  }));
}
