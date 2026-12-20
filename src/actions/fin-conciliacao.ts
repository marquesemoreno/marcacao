"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { saldoParcela, statusTitulo } from "@/lib/fin/baixa";
import { decodificarOfx, lerOfx } from "@/lib/fin/ofx";
import { conferenciaDiaria, provaDiferenca, sugerirCasamentos } from "@/lib/fin/conciliacao";
import type { EtapaPagar } from "@/lib/fin/workflow";
import { baixarNaTx, conciliarNaTx, erroDe, isMissingTable, isUnique, pode, Recusa, regrasDaEntidade, semColuna, ymd } from "@/lib/fin/conciliacao-nucleo";
import { aplicarRegras, resumoCondicoes, ROTULO_ACAO } from "@/lib/fin/regras-conciliacao";
import { dataBloqueada, podeMexerNoBloqueio } from "@/lib/fin/bloqueio";
import { formatBRL } from "@/lib/fin/money";
import { serveParaSaida, type DreGroup } from "@/lib/fin/chart-of-accounts";
import { APELIDO_ESPERA, chaveIdentificacao, pendenciasEspera, TIPO_ESPERA } from "@/lib/fin/conta-espera";
import type { Tx, Ctx } from "@/lib/fin/conciliacao-nucleo";
import { planoDe } from "@/lib/fin/plano-entidade";
import { TIPOS_SEM_TRANSFERENCIA } from "@/lib/fin/transferencia";

/** Baixa e conciliação (B4, ARQUITETURA_BPO_FINANCEIRO.md §4.1, §6.4): pagar contas (em lote, com
 * desconto, juros e multa), estornar, importar o extrato OFX e casar cada linha com o movimento,
 * ou pagar a conta direto pela linha do extrato. Movimento só acrescenta: corrige-se com estorno. */

const DIA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const hojeBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const limpar = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");
const inteiro = (n: unknown) => (typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : NaN);

function revalidar() {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
}

// ───────────── Pagar (baixa) ─────────────

export type BaixaItem = { parcelaId: string; pagoCentavos: number; descontoCentavos?: number; jurosCentavos?: number; multaCentavos?: number };

/** Baixa em lote, como no Nibo: cada conta com o próprio valor; conta bancária e data em comum.
 * Cada conta vai na sua transação: uma recusada não segura as outras. */
export async function registrarBaixas(
  itens: BaixaItem[],
  comum: { contaBancariaId: string; data: string },
  entidadeId?: string,
): Promise<{ ok: true; pagas: number; erros: string[] } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!Array.isArray(itens) || !itens.length || itens.length > 100) return { ok: false, error: "Escolha de 1 a 100 contas." };
  if (!DIA.test(comum?.data ?? "")) return { ok: false, error: "Data do pagamento inválida." };
  if (comum.data > hojeBahia()) return { ok: false, error: "A data do pagamento não pode ser no futuro (use Agendar)." };
  let pagas = 0;
  const erros: string[] = [];
  for (const it of itens) {
    const pago = inteiro(it.pagoCentavos);
    const desconto = inteiro(it.descontoCentavos ?? 0);
    const juros = inteiro(it.jurosCentavos ?? 0);
    const multa = inteiro(it.multaCentavos ?? 0);
    if ([pago, desconto, juros, multa].some(Number.isNaN)) {
      erros.push("Valor inválido.");
      continue;
    }
    try {
      const r = await prisma.$transaction((tx) => baixarNaTx(tx, ctx, { parcelaId: String(it.parcelaId), contaBancariaId: comum.contaBancariaId, data: comum.data, pago, desconto, juros, multa, origem: "CONECTA" }));
      pagas++;
      await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.titulo.pagar", entity: "FinTitulo", entityId: r.tituloId, before: null, after: { movimentoId: r.movimentoId, pago, desconto, juros, multa, data: comum.data } }).catch(() => {});
    } catch (e) {
      if (isMissingTable(e)) return { ok: false, error: "Pagamentos disponíveis depois que a atualização do banco (B4) for aplicada." };
      erros.push(erroDe(e));
    }
  }
  if (pagas) revalidar();
  return { ok: true, pagas, erros };
}

/** Estorna um pagamento lançado errado (não conciliado). O movimento original fica; entra o
 * estorno com o sinal trocado e a conta volta a aprovada. */
export async function estornarBaixa(movimentoId: string, motivo: string, entidadeId?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const porque = limpar(motivo, 300);
  if (!porque) return { ok: false, error: "Diga o motivo do estorno." };
  const perm = pode(ctx, "PAGO", "estornar_pagamento");
  if (!perm.ok) return { ok: false, error: perm.erro };
  try {
    const tituloId = await prisma.$transaction(async (tx) => {
      const m = await tx.finMovimento.findFirst({
        where: { id: movimentoId, entidadeId: ctx.entidadeId, tipo: "BAIXA" },
        select: {
          id: true,
          contaBancariaId: true,
          dataCaixa: true,
          valorCentavos: true,
          principalCentavos: true,
          estorno: { select: { id: true } },
          conciliacoes: { where: { desfeitaEm: null }, select: { id: true } },
          parcela: { select: { id: true, valorCentavos: true, movimentos: { where: { tipo: { in: ["BAIXA", "ESTORNO"] } }, select: { principalCentavos: true } }, titulo: { select: { id: true, etapa: true, versao: true, parcelas: { select: { id: true, status: true } } } } } },
        },
      });
      if (!m?.parcela) throw new Recusa("Pagamento não encontrado.");
      if (m.estorno) throw new Recusa("Este pagamento já foi estornado.");
      if (m.conciliacoes.length) throw new Recusa("Pagamento conciliado: desfaça a conciliação antes.");
      const t = m.parcela.titulo;
      if (t.etapa === "CONCILIADO") throw new Recusa("Conta conciliada: desfaça a conciliação antes.");
      await tx.finMovimento.create({
        data: {
          entidadeId: ctx.entidadeId,
          contaBancariaId: m.contaBancariaId,
          dataCaixa: m.dataCaixa,
          tipo: "ESTORNO",
          valorCentavos: -m.valorCentavos,
          parcelaId: m.parcela.id,
          principalCentavos: -(m.principalCentavos ?? BigInt(0)),
          estornoDeId: m.id,
          descricao: `Estorno: ${porque}`,
          criadoPor: ctx.userId,
        },
      });
      const saldo = saldoParcela(Number(m.parcela.valorCentavos), [...m.parcela.movimentos, { principalCentavos: -(m.principalCentavos ?? BigInt(0)) }].map((x) => ({ principalCentavos: Number(x.principalCentavos ?? 0) })));
      const novaParcela = saldo >= Number(m.parcela.valorCentavos) ? "ABERTA" : saldo > 0 ? "PARCIAL" : "QUITADA";
      await tx.finParcela.update({ where: { id: m.parcela.id }, data: { status: novaParcela } });
      const status = statusTitulo(t.parcelas.map((p) => (p.id === m.parcela!.id ? novaParcela : p.status)));
      const destino: EtapaPagar = t.etapa === "PAGO" && status !== "QUITADO" ? "APROVADO" : (t.etapa as EtapaPagar);
      const u = await tx.finTitulo.updateMany({ where: { id: t.id, etapa: t.etapa, versao: t.versao }, data: { status, etapa: destino, versao: { increment: 1 } } });
      if (!u.count) throw new Recusa("Outra pessoa mudou esta conta agora. Recarregue a tela.");
      await tx.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "TITULO", alvoId: t.id, evento: "estornar_pagamento", de: t.etapa, para: destino, papel: ctx.papel, userId: ctx.userId, motivo: porque } });
      return t.id;
    });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.titulo.estornar_pagamento", entity: "FinMovimento", entityId: movimentoId, before: null, after: { tituloId, motivo: porque } }).catch(() => {});
    revalidar();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: erroDe(e) };
  }
}

// ───────────── Extrato ─────────────

const MAX_OFX = 3 * 1024 * 1024;
const digitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").replace(/^0+/, "");

/** Importa o OFX da conta (arquivo em base64). O mesmo arquivo não entra duas vezes e a mesma
 * linha (FITID) também não: reimportar um período que se sobrepõe só traz as linhas novas. */
export async function importarExtrato(
  contaBancariaId: string,
  nomeArquivo: string,
  base64: string,
  entidadeId?: string,
): Promise<{ ok: true; novas: number; repetidas: number; bloqueadas: number } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  const perm = pode(ctx, "PAGO", "conciliar");
  if (!perm.ok) return { ok: false, error: perm.erro };
  if (typeof base64 !== "string" || base64.length > Math.ceil((MAX_OFX * 4) / 3) + 8) return { ok: false, error: "Arquivo grande demais (até 3 MB)." };
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length) return { ok: false, error: "Arquivo vazio." };
  const conta = await prisma.finContaBancaria.findFirst({ where: { id: contaBancariaId, entidadeId: ctx.entidadeId, ativo: true, tipo: { not: TIPO_ESPERA } }, select: { id: true, apelido: true, conta: true } });
  if (!conta) return { ok: false, error: "Escolha a conta bancária." };
  const ofx = lerOfx(decodificarOfx(new Uint8Array(bytes)));
  if (!ofx.ok) return { ok: false, error: ofx.erro };
  const a = digitos(ofx.conta.conta);
  const b = digitos(conta.conta);
  if (a && b && !a.endsWith(b) && !b.endsWith(a)) return { ok: false, error: `Este extrato é da conta ${ofx.conta.conta}, não da ${conta.apelido} (${conta.conta}).` };

  const sha = createHash("sha256").update(bytes).digest("hex");
  // Saldo bloqueado: as linhas até a data não entram (o banco também recusaria).
  const trava = await prisma.finContaBancaria.findUnique({ where: { id: conta.id }, select: { bloqueadoAte: true, liberadoAte: true } }).catch(() => null);
  const travaConta = { bloqueadoAte: trava?.bloqueadoAte ? ymd(trava.bloqueadoAte) : null, liberadoAte: trava?.liberadoAte ?? null };
  const agora = new Date();
  const entram = ofx.linhas.filter((l) => !dataBloqueada(l.data, travaConta, agora));
  const bloqueadas = ofx.linhas.length - entram.length;
  try {
    const novas = await prisma.$transaction(async (tx) => {
      const imp = await tx.finExtratoImportacao.create({
        data: {
          entidadeId: ctx.entidadeId,
          contaBancariaId: conta.id,
          formato: "OFX",
          arquivoNome: limpar(nomeArquivo, 200) || null,
          arquivoSha256: sha,
          periodoInicio: ofx.inicio ? new Date(`${ofx.inicio}T00:00:00Z`) : null,
          periodoFim: ofx.fim ? new Date(`${ofx.fim}T00:00:00Z`) : null,
          saldoFinalBancoCentavos: ofx.saldoFinalCentavos === null ? null : BigInt(ofx.saldoFinalCentavos),
          saldoData: ofx.saldoData ? new Date(`${ofx.saldoData}T00:00:00Z`) : ofx.fim ? new Date(`${ofx.fim}T00:00:00Z`) : null,
          importadoPor: ctx.userId,
        },
        select: { id: true },
      });
      const r = await tx.finExtratoLinha.createMany({
        data: entram.map((l) => ({
          entidadeId: ctx.entidadeId,
          importacaoId: imp.id,
          contaBancariaId: conta.id,
          fitid: l.fitid,
          data: new Date(`${l.data}T00:00:00Z`),
          valorCentavos: BigInt(l.valorCentavos),
          descricao: l.descricao,
          documento: l.documento,
        })),
        skipDuplicates: true,
      });
      await tx.finExtratoImportacao.update({ where: { id: imp.id }, data: { linhasNovas: r.count } });
      return r.count;
    });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.extrato.importar", entity: "FinContaBancaria", entityId: conta.id, before: null, after: { arquivo: nomeArquivo, linhas: ofx.linhas.length, novas } }).catch(() => {});
    revalidar();
    return { ok: true, novas, repetidas: entram.length - novas, bloqueadas };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: "Conciliação disponível depois que a atualização do banco (B4) for aplicada." };
    if (isUnique(e)) return { ok: false, error: "Este arquivo já foi importado nesta conta." };
    throw e;
  }
}

// ───────────── Tela da conciliação ─────────────

export type ConciliacaoData = Awaited<ReturnType<typeof getConciliacao>>;

export async function getConciliacao(contaBancariaId?: string, entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  try {
    const contas = await prisma.finContaBancaria.findMany({
      where: { entidadeId: ctx.entidadeId, ativo: true, tipo: { not: TIPO_ESPERA } },
      select: { id: true, apelido: true, tipo: true, conta: true, saldoInicialCentavos: true, saldoInicialData: true },
      orderBy: { apelido: "asc" },
    });
    // B4b: bloqueio e regras. Antes da migration, a tela segue sem eles.
    const b4b = await Promise.all([
      prisma.finContaBancaria.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true }, select: { id: true, bloqueadoAte: true, liberadoAte: true, liberadoMotivo: true } }),
      regrasDaEntidade(prisma, ctx.entidadeId),
    ]).catch((e) => {
      if (isMissingTable(e) || semColuna(e)) return null;
      throw e;
    });
    const base = { ok: true as const, podeConciliar: pode(ctx, "PAGO", "conciliar").ok, podeDesfazer: pode(ctx, "CONCILIADO", "desfazer_conciliacao").ok, contas: contas.map((c) => ({ id: c.id, apelido: c.apelido, conta: c.conta })) };
    const conta = contas.find((c) => c.id === contaBancariaId) ?? contas[0];
    if (!conta) return { ...base, contaId: null, vazio: true as const };
    const desde = conta.saldoInicialData;

    const [linhas, movs, ultima, parcelas, plano, centros, contrapartes] = await Promise.all([
      prisma.finExtratoLinha.findMany({
        where: { contaBancariaId: conta.id, data: { gte: desde } },
        select: {
          id: true,
          data: true,
          valorCentavos: true,
          descricao: true,
          documento: true,
          status: true,
          ignoradaMotivo: true,
          conciliacoes: { where: { desfeitaEm: null }, select: { id: true, regra: true, createdAt: true, movimento: { select: { tipo: true, descricao: true } } } },
        },
        orderBy: [{ data: "asc" }, { id: "asc" }],
        take: 5000,
      }),
      prisma.finMovimento.findMany({
        where: { contaBancariaId: conta.id, dataCaixa: { gte: desde } },
        select: {
          id: true,
          tipo: true,
          dataCaixa: true,
          valorCentavos: true,
          descricao: true,
          estornoDeId: true,
          estorno: { select: { id: true } },
          conciliacoes: { where: { desfeitaEm: null }, select: { id: true } },
          parcela: { select: { titulo: { select: { descricao: true, contraparte: { select: { nome: true } } } } } },
        },
        take: 5000,
      }),
      prisma.finExtratoImportacao.findFirst({
        where: { contaBancariaId: conta.id, saldoFinalBancoCentavos: { not: null } },
        orderBy: [{ saldoData: "desc" }, { createdAt: "desc" }],
        select: { arquivoNome: true, periodoInicio: true, saldoData: true, saldoFinalBancoCentavos: true, createdAt: true },
      }),
      prisma.finParcela.findMany({
        where: { status: { in: ["ABERTA", "PARCIAL"] }, titulo: { entidadeId: ctx.entidadeId, natureza: { in: ["PAGAR", "RECEBER"] }, etapa: { in: ["APROVADO", "AGENDADO"] } } },
        select: {
          id: true,
          vencimento: true,
          valorCentavos: true,
          movimentos: { where: { tipo: { in: ["BAIXA", "ESTORNO"] } }, select: { principalCentavos: true } },
          titulo: { select: { descricao: true, natureza: true, contraparte: { select: { nome: true } } } },
        },
        take: 2000,
      }),
      prisma.finPlanoConta.findMany({
        where: { aceitaLancamento: true, ativo: true, entidadeId: await planoDe(ctx.entidadeId) },
        select: { id: true, entidadeId: true, codigo: true, nome: true, grupoDre: true },
        orderBy: { codigo: "asc" },
      }),
      prisma.finCentroCusto.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true }, select: { id: true, nome: true }, orderBy: { nome: "asc" } }),
      prisma.finContraparte.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true }, select: { id: true, nome: true }, orderBy: { nome: "asc" }, take: 2000 }),
    ]);

    // Movimento estornado e o próprio estorno se anulam: não pedem extrato.
    const neutro = (m: (typeof movs)[number]) => !!m.estorno || !!m.estornoDeId;
    const rotuloMov = (m: (typeof movs)[number]) =>
      m.parcela ? [m.parcela.titulo.descricao, m.parcela.titulo.contraparte?.nome].filter(Boolean).join(" · ") : `${m.tipo === "TARIFA" ? "Tarifa" : m.tipo === "TRANSFERENCIA" ? "Transferência" : "Avulso"}: ${m.descricao ?? ""}`.trim();
    const movAbertos = movs.filter((m) => !neutro(m) && !m.conciliacoes.length);
    const parcelasAbertas = parcelas
      .map((p) => ({
        id: p.id,
        vencimento: ymd(p.vencimento),
        saldoCentavos: saldoParcela(Number(p.valorCentavos), p.movimentos.map((x) => ({ principalCentavos: Number(x.principalCentavos ?? 0) }))),
        contraparte: p.titulo.contraparte?.nome ?? null,
        descricao: p.titulo.descricao,
        natureza: p.titulo.natureza === "RECEBER" ? ("RECEBER" as const) : ("PAGAR" as const),
      }))
      .filter((p) => p.saldoCentavos > 0);

    const pendentes = linhas.filter((l) => l.status === "PENDENTE" || l.status === "SUGERIDA");
    const sugestoes = sugerirCasamentos(
      pendentes.map((l) => ({ id: l.id, data: ymd(l.data), valorCentavos: Number(l.valorCentavos), descricao: l.descricao })),
      movAbertos.map((m) => ({ id: m.id, dataCaixa: ymd(m.dataCaixa), valorCentavos: Number(m.valorCentavos) })),
      parcelasAbertas,
    );
    const sugPorLinha = new Map(sugestoes.map((s) => [s.linhaId, s]));
    // Linha sem par: a primeira regra que bate vira a sugestão.
    const regras = b4b?.[1] ?? [];
    const regraPorId = new Map(regras.map((r) => [r.id, r]));
    const porRegra = new Map(
      aplicarRegras(
        regras,
        pendentes.filter((l) => !sugPorLinha.has(l.id)).map((l) => ({ id: l.id, contaBancariaId: conta.id, valorCentavos: Number(l.valorCentavos), descricao: l.descricao, documento: l.documento })),
      ).map((x) => [x.linhaId, x]),
    );
    // Despesa pelo extrato é sempre saída: receita e transferência ficam de fora.
    const contasPlano = plano.filter((p) => serveParaSaida(p.grupoDre as DreGroup)).map(({ id, codigo, nome }) => ({ id, rotulo: `${codigo} ${nome}` }));
    const travaRow = b4b?.[0].find((c) => c.id === conta.id);
    const agora = new Date();
    const semEscritorio = !ctx.escritorioId;
    const bloqueio = b4b
      ? {
          ate: travaRow?.bloqueadoAte ? ymd(travaRow.bloqueadoAte) : null,
          liberadoAte: travaRow?.liberadoAte && travaRow.liberadoAte > agora ? travaRow.liberadoAte.toISOString() : null,
          liberadoMotivo: travaRow?.liberadoAte && travaRow.liberadoAte > agora ? travaRow.liberadoMotivo : null,
          podeBloquear: podeMexerNoBloqueio(ctx.papel, "bloquear", semEscritorio),
          podeLiberar: podeMexerNoBloqueio(ctx.papel, "liberar", semEscritorio),
        }
      : null;
    const movPorId = new Map(movAbertos.map((m) => [m.id, m]));
    const parPorId = new Map(parcelasAbertas.map((p) => [p.id, p]));

    const [espera, transferencias] = await Promise.all([esperaDe(ctx.entidadeId), transferenciasDe(ctx.entidadeId)]);

    const baseProva = ultima?.saldoData
      ? {
          saldoInicialCentavos: Number(conta.saldoInicialCentavos),
          ate: ymd(ultima.saldoData),
          saldoBancoCentavos: ultima.saldoFinalBancoCentavos === null ? null : Number(ultima.saldoFinalBancoCentavos),
          movimentos: movs.map((m) => ({ valorCentavos: Number(m.valorCentavos), data: ymd(m.dataCaixa), conciliado: neutro(m) || m.conciliacoes.length > 0 })),
          linhas: linhas.map((l) => ({ valorCentavos: Number(l.valorCentavos), data: ymd(l.data), status: l.status })),
        }
      : null;
    const prova = baseProva ? provaDiferenca(baseProva) : null;
    const diaria = baseProva
      ? conferenciaDiaria({ ...baseProva, saldoInicialData: ymd(conta.saldoInicialData), inicio: ultima?.periodoInicio ? ymd(ultima.periodoInicio) : null })
      : null;

    return {
      ...base,
      contaId: conta.id,
      vazio: false as const,
      saldoInicial: { centavos: Number(conta.saldoInicialCentavos), data: ymd(conta.saldoInicialData) },
      ultimaImportacao: ultima ? { arquivo: ultima.arquivoNome, saldoData: ultima.saldoData ? ymd(ultima.saldoData) : null, em: ultima.createdAt.toISOString() } : null,
      prova,
      diaria,
      pendentes: pendentes.slice(0, 1000).map((l) => {
        const s = sugPorLinha.get(l.id);
        const alvo = s ? (s.tipo === "MOVIMENTO" ? movPorId.get(s.alvoId) : parPorId.get(s.alvoId)) : undefined;
        return {
          id: l.id,
          data: ymd(l.data),
          valorCentavos: Number(l.valorCentavos),
          descricao: l.descricao,
          documento: l.documento,
          sugestao: porRegra.has(l.id)
            ? (() => {
                const r = regraPorId.get(porRegra.get(l.id)!.regraId)!;
                return { tipo: "REGRA" as const, alvoId: r.id, confiancaBp: 9000, rotulo: `Regra “${r.nome}”: ${ROTULO_ACAO[r.acao].toLowerCase()}${r.acao === "DESPESA" && r.despesa ? ` (${r.despesa.descricao})` : ""}` };
              })()
            : s && alvo
              ? {
                  tipo: s.tipo,
                  alvoId: s.alvoId,
                  confiancaBp: s.confiancaBp,
                  rotulo: s.tipo === "MOVIMENTO" ? (alvo as (typeof movs)[number]).tipo === "TRANSFERENCIA" ? rotuloMov(alvo as (typeof movs)[number]) : `${l.valorCentavos > 0 ? "Recebimento" : "Pagamento"} lançado: ${rotuloMov(alvo as (typeof movs)[number])}` : `${(alvo as (typeof parcelasAbertas)[number]).natureza === "RECEBER" ? "Receber" : "Pagar"} a conta: ${[(alvo as (typeof parcelasAbertas)[number]).descricao, (alvo as (typeof parcelasAbertas)[number]).contraparte].filter(Boolean).join(" · ")}, vence ${(alvo as (typeof parcelasAbertas)[number]).vencimento.split("-").reverse().join("/")}`,
                }
              : null,
        };
      }),
      // Opções para casar à mão: lançamentos sem extrato e contas em aberto.
      candidatos: {
        movimentos: movAbertos.map((m) => ({ id: m.id, data: ymd(m.dataCaixa), valorCentavos: Number(m.valorCentavos), rotulo: rotuloMov(m) })),
        parcelas: parcelasAbertas.map((p) => ({ id: p.id, vencimento: p.vencimento, faltaCentavos: p.saldoCentavos, natureza: p.natureza, rotulo: [p.descricao, p.contraparte].filter(Boolean).join(" · ") })),
      },
      b4b: !!b4b,
      bloqueio,
      espera,
      transferencias: {
        contas: contas.filter((c) => !TIPOS_SEM_TRANSFERENCIA.includes(c.tipo)).map((c) => ({ id: c.id, apelido: c.apelido })),
        itens: transferencias,
        podeLancar: pode(ctx, "APROVADO", "pagar").ok,
        podeEstornar: pode(ctx, "PAGO", "estornar_pagamento").ok,
      },
      regras: regras.map((r) => ({
        id: r.id,
        nome: r.nome,
        ativa: r.ativa,
        acao: r.acao,
        acaoRotulo: ROTULO_ACAO[r.acao],
        resumo: resumoCondicoes(r, formatBRL),
        sentido: r.sentido,
        juncao: r.juncao,
        contaBancariaId: r.contaBancariaId,
        condicoes: r.condicoes,
        despesa: r.despesa,
      })),
      opcoes: { contasPlano, centros, contrapartes },
      conciliadas: linhas
        .filter((l) => l.status === "CONCILIADA" || l.status === "IGNORADA")
        .slice(-200)
        .reverse()
        .map((l) => ({
          id: l.id,
          data: ymd(l.data),
          valorCentavos: Number(l.valorCentavos),
          descricao: l.descricao,
          status: l.status as "CONCILIADA" | "IGNORADA",
          com: l.status === "IGNORADA" ? `Ignorada: ${l.ignoradaMotivo ?? ""}` : (l.conciliacoes[0]?.movimento.descricao ?? "—"),
        })),
    };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, reason: "migration" as const };
    throw e;
  }
}

/** Últimas transferências entre contas próprias. A entrada aponta a saída (transferenciaParId). */
async function transferenciasDe(entidadeId: string) {
  const select = { id: true, dataCaixa: true, valorCentavos: true, descricao: true, transferenciaParId: true, conta: { select: { apelido: true } }, estorno: { select: { id: true } }, conciliacoes: { where: { desfeitaEm: null }, select: { id: true } } } as const;
  const lados = await prisma.finMovimento.findMany({
    where: { entidadeId, tipo: "TRANSFERENCIA", transferenciaParId: { not: null }, conta: { tipo: { not: TIPO_ESPERA } } },
    select,
    orderBy: [{ dataCaixa: "desc" }, { createdAt: "desc" }],
    take: 30,
  });
  if (!lados.length) return [];
  const pares = new Map((await prisma.finMovimento.findMany({ where: { entidadeId, id: { in: lados.map((l) => l.transferenciaParId!) } }, select })).map((p) => [p.id, p]));
  return lados.flatMap((l) => {
    const par = pares.get(l.transferenciaParId!);
    if (!par) return [];
    const [de, para] = l.valorCentavos > BigInt(0) ? [par, l] : [l, par];
    return [
      {
        id: l.id,
        data: ymd(l.dataCaixa),
        valorCentavos: Math.abs(Number(l.valorCentavos)),
        de: de.conta.apelido,
        para: para.conta.apelido,
        observacao: l.descricao?.split(": ").slice(1).join(": ") || null,
        estornada: !!l.estorno,
        conciliada: l.conciliacoes.length > 0 || par.conciliacoes.length > 0,
      },
    ];
  });
}

// ───────────── Conciliar ─────────────

export type CasarItem = { linhaId: string; tipo: "MOVIMENTO" | "PARCELA"; alvoId: string; confiancaBp?: number | null; manual?: boolean };

/** Confirma pares (um ou em lote). PARCELA = a conta ainda não foi paga (ou recebida) no Conecta: a
 * linha do extrato vira o pagamento ou o recebimento (valor e data do banco) e já entra conciliada. */
export async function conciliar(itens: CasarItem[], entidadeId?: string): Promise<{ ok: true; feitos: number; erros: string[] } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  const perm = pode(ctx, "PAGO", "conciliar");
  if (!perm.ok) return { ok: false, error: perm.erro };
  if (!Array.isArray(itens) || !itens.length || itens.length > 300) return { ok: false, error: "Nada para conciliar." };
  let feitos = 0;
  const erros: string[] = [];
  for (const it of itens) {
    const regra = it.manual ? "MANUAL" : "VALOR_DATA";
    const conf = typeof it.confiancaBp === "number" ? Math.max(0, Math.min(10000, Math.round(it.confiancaBp))) : null;
    try {
      await prisma.$transaction(async (tx) => {
        if (it.tipo === "MOVIMENTO") return conciliarNaTx(tx, ctx, String(it.linhaId), String(it.alvoId), regra, conf);
        const linha = await tx.finExtratoLinha.findFirst({ where: { id: String(it.linhaId), entidadeId: ctx.entidadeId }, select: { id: true, status: true, data: true, valorCentavos: true, contaBancariaId: true, descricao: true } });
        if (!linha) throw new Recusa("Linha do extrato não encontrada.");
        if (linha.status === "CONCILIADA") throw new Recusa("Esta linha já foi conciliada.");
        const r = await baixarNaTx(tx, ctx, {
          parcelaId: String(it.alvoId),
          contaBancariaId: linha.contaBancariaId,
          data: ymd(linha.data),
          sentido: linha.valorCentavos > BigInt(0) ? "ENTRADA" : "SAIDA",
          pago: Math.abs(Number(linha.valorCentavos)),
          desconto: 0,
          juros: 0,
          multa: 0,
          origem: "EXTRATO",
          origemId: linha.id,
        });
        await conciliarNaTx(tx, ctx, linha.id, r.movimentoId, regra, conf);
      });
      feitos++;
    } catch (e) {
      if (isMissingTable(e)) return { ok: false, error: "Conciliação disponível depois que a atualização do banco (B4) for aplicada." };
      erros.push(erroDe(e));
    }
  }
  if (feitos) {
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.conciliar", entity: "FinExtratoLinha", entityId: String(itens[0].linhaId), before: null, after: { feitos, erros: erros.length } }).catch(() => {});
    revalidar();
  }
  return { ok: true, feitos, erros };
}

/** Linha do banco sem conta no Conecta (tarifa, IOF, entrada avulsa): vira o movimento e já concilia. */
export async function lancarDaLinha(linhaId: string, tipo: "TARIFA" | "AJUSTE", descricao: string, entidadeId?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  const perm = pode(ctx, "PAGO", "conciliar");
  if (!perm.ok) return { ok: false, error: perm.erro };
  if (tipo !== "TARIFA" && tipo !== "AJUSTE") return { ok: false, error: "Tipo inválido." };
  try {
    await prisma.$transaction(async (tx) => {
      const linha = await tx.finExtratoLinha.findFirst({ where: { id: linhaId, entidadeId: ctx.entidadeId }, select: { id: true, status: true, data: true, valorCentavos: true, contaBancariaId: true, descricao: true } });
      if (!linha) throw new Recusa("Linha do extrato não encontrada.");
      if (linha.status === "CONCILIADA") throw new Recusa("Esta linha já foi conciliada.");
      if (tipo === "TARIFA" && linha.valorCentavos > BigInt(0)) throw new Recusa("Tarifa é saída: esta linha é uma entrada.");
      const mov = await tx.finMovimento.create({
        data: {
          entidadeId: ctx.entidadeId,
          contaBancariaId: linha.contaBancariaId,
          dataCaixa: linha.data,
          tipo,
          valorCentavos: linha.valorCentavos,
          descricao: limpar(descricao, 200) || linha.descricao || (tipo === "TARIFA" ? "Tarifa bancária" : "Lançamento avulso"),
          origem: "EXTRATO",
          origemId: linha.id,
          criadoPor: ctx.userId,
        },
        select: { id: true },
      });
      await conciliarNaTx(tx, ctx, linha.id, mov.id, "MANUAL", null);
    });
    revalidar();
    return { ok: true };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: "Conciliação disponível depois que a atualização do banco (B4) for aplicada." };
    return { ok: false, error: erroDe(e) };
  }
}

/** Linha que não é da empresa (duplicada pelo banco, lançamento já desfeito no mesmo dia). */
export async function ignorarLinha(linhaId: string, motivo: string, entidadeId?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  const perm = pode(ctx, "PAGO", "conciliar");
  if (!perm.ok) return { ok: false, error: perm.erro };
  const porque = limpar(motivo, 300);
  if (!porque) return { ok: false, error: "Diga por que a linha fica de fora." };
  let u: { count: number };
  try {
    u = await prisma.finExtratoLinha.updateMany({ where: { id: linhaId, entidadeId: ctx.entidadeId, status: { in: ["PENDENTE", "SUGERIDA"] } }, data: { status: "IGNORADA", ignoradaMotivo: porque } });
  } catch (e) {
    return { ok: false, error: erroDe(e) };
  }
  if (!u.count) return { ok: false, error: "Linha não encontrada ou já tratada." };
  await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "CONCILIACAO", alvoId: linhaId, evento: "ignorar", papel: ctx.papel, userId: ctx.userId, motivo: porque } });
  revalidar();
  return { ok: true };
}

/** Desfaz a conciliação (ou volta a linha ignorada). O pagamento continua lançado; se não houve,
 * estorne em Contas a pagar. */
export async function desfazerConciliacao(linhaId: string, entidadeId?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  try {
    await prisma.$transaction(async (tx) => {
      const linha = await tx.finExtratoLinha.findFirst({
        where: { id: linhaId, entidadeId: ctx.entidadeId },
        select: { id: true, status: true, conciliacoes: { where: { desfeitaEm: null }, select: { id: true, movimento: { select: { tipo: true, parcela: { select: { tituloId: true } } } } } } },
      });
      if (!linha) throw new Recusa("Linha do extrato não encontrada.");
      if (linha.status === "IGNORADA") {
        const p = pode(ctx, "PAGO", "conciliar");
        if (!p.ok) throw new Recusa(p.erro);
        await tx.finExtratoLinha.update({ where: { id: linha.id }, data: { status: "PENDENTE", ignoradaMotivo: null } });
        return;
      }
      const p = pode(ctx, "CONCILIADO", "desfazer_conciliacao");
      if (!p.ok) throw new Recusa(p.erro);
      const c = linha.conciliacoes[0];
      if (!c) throw new Recusa("Esta linha não está conciliada.");
      await tx.finConciliacao.update({ where: { id: c.id }, data: { desfeitaEm: new Date(), desfeitaPor: ctx.userId } });
      await tx.finExtratoLinha.update({ where: { id: linha.id }, data: { status: "PENDENTE" } });
      const tituloId = c.movimento.tipo === "BAIXA" ? c.movimento.parcela?.tituloId : undefined;
      if (tituloId) {
        const t = await tx.finTitulo.findUnique({ where: { id: tituloId }, select: { etapa: true, versao: true } });
        if (t?.etapa === "CONCILIADO") {
          await tx.finTitulo.updateMany({ where: { id: tituloId, versao: t.versao }, data: { etapa: "PAGO", versao: { increment: 1 } } });
          await tx.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "TITULO", alvoId: tituloId, evento: "desfazer_conciliacao", de: "CONCILIADO", para: "PAGO", papel: ctx.papel, userId: ctx.userId } });
        }
      }
    });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.desfazer_conciliacao", entity: "FinExtratoLinha", entityId: linhaId, before: null, after: null }).catch(() => {});
    revalidar();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: erroDe(e) };
  }
}

// ───────────── Banco a identificar (conta de espera) ─────────────

const movsEspera = (movs: { id: string; tipo: string; valorCentavos: bigint; origemId: string | null; dataCaixa: Date; descricao: string | null; estorno: { id: string } | null }[]) =>
  movs.map((m) => ({ id: m.id, tipo: m.tipo, valorCentavos: Number(m.valorCentavos), origemId: m.origemId, data: ymd(m.dataCaixa), descricao: m.descricao, estornado: !!m.estorno }));
const SELECT_ESPERA = { id: true, tipo: true, valorCentavos: true, origemId: true, dataCaixa: true, descricao: true, estorno: { select: { id: true } } } as const;

/** Pendências da conta de espera (o que entrou ou saiu sem dono e ainda não foi identificado). */
async function esperaDe(entidadeId: string) {
  const conta = await prisma.finContaBancaria.findFirst({ where: { entidadeId, tipo: TIPO_ESPERA }, select: { id: true } });
  if (!conta) return { contaId: null, itens: [], saldoCentavos: 0, maisAntigoDias: null };
  const movs = await prisma.finMovimento.findMany({ where: { contaBancariaId: conta.id }, select: SELECT_ESPERA, take: 5000 });
  return { contaId: conta.id, ...pendenciasEspera(movsEspera(movs), hojeBahia()) };
}

class SemMigracaoEspera extends Error {}

async function contaEsperaNaTx(tx: Tx, ctx: Ctx): Promise<string> {
  const c = await tx.finContaBancaria.findFirst({ where: { entidadeId: ctx.entidadeId, tipo: TIPO_ESPERA }, select: { id: true } });
  if (c) return c.id;
  try {
    const n = await tx.finContaBancaria.create({
      data: { entidadeId: ctx.entidadeId, tipo: TIPO_ESPERA, apelido: APELIDO_ESPERA, saldoInicialCentavos: BigInt(0), saldoInicialData: new Date("2000-01-01T00:00:00Z") },
      select: { id: true },
    });
    return n.id;
  } catch (e) {
    if (e instanceof Error && /fin_contas_bancarias_tipo_check/.test(e.message)) throw new SemMigracaoEspera();
    if (isUnique(e)) throw new Recusa(`Já existe uma conta chamada "${APELIDO_ESPERA}": renomeie em Cadastros.`);
    throw e;
  }
}

const MSG_SEM_MIGRACAO = "A conta Banco a identificar fica disponível depois que a atualização do banco (conta de espera) for aplicada.";

/** Linha do extrato sem dono: vai para a conta "Banco a identificar" e a linha já sai conciliada.
 * Grava a transferência banco → espera; na espera ela fica pendente até ser identificada. */
export async function mandarParaEspera(linhaId: string, entidadeId?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  const perm = pode(ctx, "PAGO", "conciliar");
  if (!perm.ok) return { ok: false, error: perm.erro };
  try {
    await prisma.$transaction(async (tx) => {
      const linha = await tx.finExtratoLinha.findFirst({ where: { id: linhaId, entidadeId: ctx.entidadeId }, select: { id: true, status: true, data: true, valorCentavos: true, contaBancariaId: true, descricao: true } });
      if (!linha) throw new Recusa("Linha do extrato não encontrada.");
      if (linha.status === "CONCILIADA") throw new Recusa("Esta linha já foi conciliada.");
      const esperaId = await contaEsperaNaTx(tx, ctx);
      if (esperaId === linha.contaBancariaId) throw new Recusa("A linha já é da conta de espera.");
      const descricao = linha.descricao?.slice(0, 180) || "Sem descrição no extrato";
      const banco = await tx.finMovimento.create({
        data: { entidadeId: ctx.entidadeId, contaBancariaId: linha.contaBancariaId, dataCaixa: linha.data, tipo: "TRANSFERENCIA", valorCentavos: linha.valorCentavos, descricao: `${APELIDO_ESPERA}: ${descricao}`, origem: "EXTRATO", origemId: linha.id, criadoPor: ctx.userId },
        select: { id: true },
      });
      await tx.finMovimento.create({
        data: { entidadeId: ctx.entidadeId, contaBancariaId: esperaId, dataCaixa: linha.data, tipo: "TRANSFERENCIA", valorCentavos: -linha.valorCentavos, transferenciaParId: banco.id, descricao, origem: "CONECTA", criadoPor: ctx.userId },
      });
      await conciliarNaTx(tx, ctx, linha.id, banco.id, "MANUAL", null);
    });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.espera.mandar", entity: "FinExtratoLinha", entityId: linhaId, before: null, after: null }).catch(() => {});
    revalidar();
    return { ok: true };
  } catch (e) {
    if (e instanceof SemMigracaoEspera) return { ok: false, error: MSG_SEM_MIGRACAO };
    if (isMissingTable(e)) return { ok: false, error: "Conciliação disponível depois que a atualização do banco (B4) for aplicada." };
    return { ok: false, error: erroDe(e) };
  }
}

export type Identificacao = { tipo: "CONTA"; parcelaId: string } | { tipo: "AJUSTE"; descricao: string };

/** Identifica uma pendência da conta de espera: paga (saída) ou recebe (entrada) a conta a que ela
 * pertence, pela própria conta de espera e na data do banco, ou vira ajuste com a descrição. */
export async function identificarEspera(pendenciaId: string, r: Identificacao, entidadeId?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  const perm = pode(ctx, "PAGO", "conciliar");
  if (!perm.ok) return { ok: false, error: perm.erro };
  if (r?.tipo !== "CONTA" && r?.tipo !== "AJUSTE") return { ok: false, error: "Escolha como identificar." };
  try {
    await prisma.$transaction(async (tx) => {
      const conta = await tx.finContaBancaria.findFirst({ where: { entidadeId: ctx.entidadeId, tipo: TIPO_ESPERA }, select: { id: true } });
      if (!conta) throw new Recusa("Não há conta de espera.");
      const movs = await tx.finMovimento.findMany({ where: { contaBancariaId: conta.id }, select: SELECT_ESPERA });
      const p = pendenciasEspera(movsEspera(movs), hojeBahia()).itens.find((i) => i.id === pendenciaId);
      if (!p) throw new Recusa("Pendência não encontrada ou já identificada.");
      const anteriores = movs.filter((m) => m.tipo !== "TRANSFERENCIA" && (m.origemId ?? "").split(":")[0] === p.id).length;
      const chave = chaveIdentificacao(p.id, anteriores);
      if (r.tipo === "CONTA") {
        await baixarNaTx(tx, ctx, { parcelaId: String(r.parcelaId), contaBancariaId: conta.id, data: p.data, sentido: p.sentido, pago: p.valorCentavos, desconto: 0, juros: 0, multa: 0, origem: "CONECTA", origemId: chave });
      } else {
        const descricao = limpar(r.descricao, 200);
        if (!descricao) throw new Recusa("Diga o que era esse valor.");
        await tx.finMovimento.create({
          data: {
            entidadeId: ctx.entidadeId,
            contaBancariaId: conta.id,
            dataCaixa: new Date(`${p.data}T00:00:00Z`),
            tipo: "AJUSTE",
            // Zera a pendência: saída sem dono (+ na espera) sai com −; entrada sem dono, com +.
            valorCentavos: BigInt(p.sentido === "SAIDA" ? -p.valorCentavos : p.valorCentavos),
            descricao,
            origem: "CONECTA",
            origemId: chave,
            criadoPor: ctx.userId,
          },
        });
      }
    });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.espera.identificar", entity: "FinMovimento", entityId: pendenciaId, before: null, after: { tipo: r.tipo } }).catch(() => {});
    revalidar();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: erroDe(e) };
  }
}
