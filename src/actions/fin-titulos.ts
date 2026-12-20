"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { mesDoAjuste, mudaDre } from "@/lib/fin/fechamento";
import { devidoDaConta } from "@/lib/fin/cobranca";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import type { FinPermission } from "@/lib/fin/fin-permissions";
import { recordAudit } from "@/lib/audit-server";
import { consumeSecondFactor } from "@/lib/second-factor";
import { pixDaConta, recebedorPix, type RecebedorPix } from "@/lib/fin/pix";
import { arvoreCentros, ehFormaPagamento, padraoDoContato, ROTULO_TIPO_CONTRAPARTE, type TipoCentro, type TipoContraparte } from "@/lib/fin/cadastros";
import { grade, type LinhaRateio } from "@/lib/fin/rateio";
import { lerBoleto } from "@/lib/fin/boleto";
import { acoesPossiveis, ALCADA_PADRAO, aoEnviar, precisa2fa, transicao, ETAPAS_PAGAR, type Alcada, type EtapaPagar, type EventoPagar } from "@/lib/fin/workflow";
import { baixaNoLancamento, depoisDeEnviar, saldoParcela } from "@/lib/fin/baixa";
import { registrarBaixas } from "@/actions/fin-conciliacao";
import { getSupabaseServerClient, WHATSAPP_MEDIA_BUCKET } from "@/lib/supabase-server";
import type { FinRole } from "@/lib/fin/fin-permissions";
import { chaveRecorrencia, datasRecorrencia, lerChaveRecorrencia, ORIGEM_RECORRENCIA, podeParar, resumirSeries, type DataRecorrencia } from "@/lib/fin/recorrencia";
import { planoDe } from "@/lib/fin/plano-entidade";
import type { DreGroup } from "@/lib/fin/chart-of-accounts";
import { vencimentoFatura } from "@/lib/fin/cartao";
import { contaParaReceber } from "@/lib/fin/receber";

/** Contas a pagar (B2): título com rateio por % ou valor e competência dividida em meses,
 * etapas pela regra pura de workflow.ts, alçada por entidade e o histórico em fin_eventos. */

type Res = { ok: true; id?: string; etapa?: string; aviso?: string } | { ok: false; error: string; precisa2fa?: boolean };
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const limpar = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const DIA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const hojeBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

function revalidar() {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/clinic/financeiro/aprovar");
  revalidatePath("/bpo", "layout");
}

/** Erros dos triggers do banco chegam como texto do Postgres. */
function msgBanco(e: unknown): string | null {
  const m = e instanceof Error ? e.message : "";
  const bloqueio = /BLOQUEIO\|([^|]+)\|/.exec(m); // mês fechado (gatilho fin_trava_mes)
  if (bloqueio) return bloqueio[1];
  if (/não fecha/.test(m)) return "O rateio ou a competência não fecham o valor da conta.";
  if (/Conta do rateio inválida/.test(m)) return "Conta do plano inválida no rateio.";
  if (/Centro de custo de outra empresa/.test(m)) return "Centro de custo de outra empresa.";
  if (/fin_parcelas_linha_digitavel_key/.test(m)) return "Este boleto (linha digitável) já foi lançado.";
  return null;
}

async function alcadaDe(entidadeId: string): Promise<Alcada> {
  const a = await prisma.finAlcada.findUnique({ where: { entidadeId } });
  if (!a) return ALCADA_PADRAO;
  return {
    aprovaSozinhoAteCentavos: Number(a.aprovaSozinhoAteCentavos),
    soContraparteConhecida: a.soContraparteConhecida,
    exige2faAcimaCentavos: Number(a.exige2faAcimaCentavos),
    socioAprova: a.socioAprova,
  };
}

// ───────────── Leitura ─────────────

export type ContasPagarData = Awaited<ReturnType<typeof getContasPagar>>;

/** Tudo o que a aba Contas a pagar mostra. */
/** Códigos do plano que já recebem receita do ERP pela ponte (2e: conta a receber própria não entra neles). */
async function codigosErp(entidadeId: string) {
  const m = await prisma.finMapeamentoConta.findMany({ where: { entidadeId, origem: "ERP" }, select: { planoCodigo: true } });
  return m.map((x) => x.planoCodigo);
}

/** natureza RECEBER (2e-1): a mesma tela para as contas a receber próprias. */
export async function getContasPagar(entidadeId?: string, natureza: "PAGAR" | "RECEBER" = "PAGAR") {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  try {
    const [plano, centros, contrapartes, modelos, alcada, titulos, cartoes] = await Promise.all([
      prisma.finPlanoConta.findMany({
        where: { aceitaLancamento: true, ativo: true, entidadeId: await planoDe(ctx.entidadeId) },
        select: { id: true, codigo: true, nome: true, grupoDre: true, palavrasChave: true },
        orderBy: { codigo: "asc" },
      }),
      prisma.finCentroCusto.findMany({ where: { entidadeId: ctx.entidadeId }, select: { id: true, entidadeId: true, paiId: true, nome: true, tipo: true, ativo: true } }),
      prisma.finContraparte.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true }, select: { id: true, nome: true, tipo: true, contaPadraoId: true, centroPadraoId: true, formaPadrao: true }, orderBy: { nome: "asc" }, take: 2000 }),
      prisma.finRateioModelo.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true, contaId: { not: null } }, select: { contaId: true, linhas: true } }),
      alcadaDe(ctx.entidadeId),
      prisma.finTitulo.findMany({
        where: { entidadeId: ctx.entidadeId, natureza },
        orderBy: [{ createdAt: "desc" }],
        take: 300,
        include: {
          contraparte: { select: { nome: true, telefone: true, email: true } },
          reembolso: { select: { nome: true } },
          parcelas: { orderBy: { numero: "asc" }, select: { id: true, vencimento: true, forma: true, linhaDigitavel: true, valorCentavos: true, cartaoId: true } },
          rateios: { orderBy: { ordem: "asc" }, select: { contaId: true, centroCustoId: true, percentualBp: true, valorCentavos: true, conta: { select: { codigo: true, nome: true } } } },
        },
      }),
      // Cartões desativados também: a fatura de compra antiga ainda mostra o nome.
      prisma.finContaBancaria.findMany({
        where: { entidadeId: ctx.entidadeId, tipo: "CARTAO_CREDITO" },
        select: { id: true, apelido: true, ativo: true, cartaoFechamentoDia: true, cartaoVencimentoDia: true, cartaoContaPagamentoId: true },
        orderBy: { apelido: "asc" },
      }),
    ]);
    // Pagamentos (B4) em consulta à parte: sem a migration da B4, a tela segue sem o botão Pagar.
    const pagamentos = await pagamentosDe(ctx.entidadeId, titulos.flatMap((t) => t.parcelas.map((p) => p.id)));
    // O plano que vale (o da empresa, o da matriz ou o modelo) já veio pelo planoDe.
    // grupoDre/palavrasChave: a tela sugere a conta pela descrição e pelo fornecedor (1c-2).
    const receber = natureza === "RECEBER";
    const erp = receber ? await codigosErp(ctx.entidadeId) : [];
    const cobrancas = receber ? await cobrancasDe(ctx.entidadeId, titulos.map((t) => t.id)) : null;
    const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const contas = plano
      .filter((c) => !receber || contaParaReceber(c, erp).ok)
      .map(({ id, codigo, nome, grupoDre, palavrasChave }) => ({ id, codigo, nome, grupoDre: grupoDre as DreGroup, palavrasChave, aceitaLancamento: true }));
    const arvore = arvoreCentros(centros.map((c) => ({ ...c, tipo: c.tipo as TipoCentro })));
    const semEscritorio = !ctx.escritorioId;
    const contasAtivas = new Set(contas.map((c) => c.id));
    const centrosAtivos = new Set(arvore.filter((c) => c.ativo).map((c) => c.id));
    return {
      ok: true as const,
      natureza,
      papel: ctx.papel,
      semEscritorio,
      podeLancar: ctx.papel === "SOCIO" || ctx.papel === "ANALISTA" || (ctx.papel === "GESTOR" && semEscritorio),
      podeConfigurarAlcada: ctx.papel === "SOCIO" || ctx.papel === "GESTOR",
      pagamentoDisponivel: pagamentos.disponivel,
      cobrancaDisponivel: !!cobrancas,
      contasBancarias: pagamentos.contas,
      alcada,
      contas,
      centros: arvore.filter((c) => c.ativo).map((c) => ({ id: c.id, caminho: c.caminho })),
      cartoes: cartoes.map((c) => ({ id: c.id, apelido: c.apelido, ativo: c.ativo, fechamentoDia: c.cartaoFechamentoDia, vencimentoDia: c.cartaoVencimentoDia, contaPagamentoId: c.cartaoContaPagamentoId })),
      reembolsaveis: contrapartes.filter((c) => c.tipo === "SOCIO" || c.tipo === "FUNCIONARIO").map((c) => ({ id: c.id, nome: c.nome })),
      contrapartes: contrapartes.map((c) => ({ id: c.id, nome: c.nome, tipo: ROTULO_TIPO_CONTRAPARTE[c.tipo as TipoContraparte] ?? c.tipo, padrao: padraoDoContato(c, contasAtivas, centrosAtivos), formaPadrao: c.formaPadrao })),
      modelos: Object.fromEntries(modelos.map((m) => [m.contaId!, m.linhas as unknown as LinhaModelo[]])),
      titulos: titulos.map((t) => {
        const etapa = t.etapa as EtapaPagar;
        const valor = Number(t.valorCentavos);
        // Conta a receber com recebimento vivo (2e-2): não se corrige nem se cancela; estorna antes.
        const recebeu = !!pagamentos.porParcela.get(t.parcelas[0]?.id ?? "")?.length;
        const pagamento = pagamentoDoTitulo(t.parcelas[0], pagamentos, etapa, ctx.papel, semEscritorio);
        return {
          id: t.id,
          descricao: t.descricao,
          contraparteId: t.contraparteId,
          contraparte: t.contraparte?.nome ?? null,
          reembolsoContraparteId: t.reembolsoContraparteId,
          reembolso: t.reembolso?.nome ?? null,
          documentoNumero: t.documentoNumero,
          dataEmissao: ymd(t.dataEmissao),
          vencimento: t.parcelas[0] ? ymd(t.parcelas[0].vencimento) : null,
          forma: t.parcelas[0]?.forma ?? null,
          linhaDigitavel: t.parcelas[0]?.linhaDigitavel ?? null,
          cartaoId: t.parcelas[0]?.cartaoId ?? null,
          competencia: ymd(t.dataCompetencia).slice(0, 7),
          meses: t.apropriacaoMeses,
          valorCentavos: valor,
          /** Nº na série de repetição (a 1ª conta da série não sabe que é a 1ª: só as cópias). */
          repeticao: t.origem === ORIGEM_RECORRENCIA ? (lerChaveRecorrencia(t.origemId)?.numero ?? null) : null,
          etapa,
          aprovacaoRegra: t.aprovacaoRegra,
          rejeitadoMotivo: t.rejeitadoMotivo,
          canceladoMotivo: t.canceladoMotivo,
          rateios: t.rateios.map((r) => ({
            contaId: r.contaId,
            centroCustoId: r.centroCustoId,
            bp: r.percentualBp,
            valorCentavos: Number(r.valorCentavos),
            conta: `${r.conta.codigo} · ${r.conta.nome}`,
          })),
          // A receber: nasce aprovada; por aqui só se corrige em aberto e se cancela. Com pagamento/recebimento, não cancela.
          acoes: acoesPossiveis(etapa, ctx.papel, { semEscritorio, socioAprova: alcada.socioAprova }).filter((a) => (receber ? a === "cancelar" && !recebeu : !(a === "cancelar" && recebeu))),
          editavel: (receber ? etapa === "APROVADO" && !recebeu : etapa === "RASCUNHO" || etapa === "REJEITADO") && (ctx.papel === "SOCIO" || ctx.papel === "ANALISTA" || (ctx.papel === "GESTOR" && semEscritorio)),
          precisa2fa: precisa2fa(valor, alcada),
          ...pagamento,
          cobranca: cobrancas && cobrancaDoTitulo(t, etapa, pagamento.faltaCentavos, cobrancas.porTitulo.get(t.id) ?? [], cobrancas, hoje),
        };
      }),
    };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, reason: "migration" as const };
    throw e;
  }
}

/** Régua de cobrança: os passos já feitos de cada conta a receber; null sem a migration da régua. */
async function cobrancasDe(entidadeId: string, tituloIds: string[]) {
  try {
    const [feitas, ent] = await Promise.all([
      prisma.finCobranca.findMany({ where: { entidadeId, tituloId: { in: tituloIds } }, select: { tituloId: true, passo: true, canal: true, feitoEm: true } }),
      prisma.finEntidade.findUnique({ where: { id: entidadeId }, select: { nome: true, pixChave: true, pixNome: true, clinic: { select: { city: true } } } }),
    ]);
    const porTitulo = new Map<string, { passo: number; canal: string; em: string }[]>();
    for (const f of feitas) porTitulo.set(f.tituloId, [...(porTitulo.get(f.tituloId) ?? []), { passo: f.passo, canal: f.canal, em: ymd(f.feitoEm) }]);
    return { porTitulo, clinica: ent?.nome ?? "clínica", recebedor: recebedorPix(ent) };
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}

function cobrancaDoTitulo(
  t: { id: string; descricao: string; contraparte: { telefone: string | null; email: string | null } | null; parcelas: { vencimento: Date }[] },
  etapa: EtapaPagar,
  faltaCentavos: number,
  feitas: { passo: number; canal: string; em: string }[],
  { clinica, recebedor }: { clinica: string; recebedor: RecebedorPix | null },
  hoje: string
) {
  const vencimento = t.parcelas[0] ? ymd(t.parcelas[0].vencimento) : null;
  const c = t.contraparte;
  const pix = pixDaConta({ etapa, faltaCentavos, tituloId: t.id, recebedor });
  return { feitas, pix, devido: devidoDaConta({ etapa, faltaCentavos, vencimento, descricao: t.descricao, telefone: c?.telefone ?? null, email: c?.email ?? null, feitos: feitas.map((f) => f.passo), clinica, hoje, pix }) };
}

type LinhaModelo = { contaId: string; centroCustoId: string | null; bp: number | null; valor: number | null };

type BaixaVista = { id: string; data: string; pagoCentavos: number; principalCentavos: number; contaBancaria: string; conciliado: boolean; comprovante: { nome: string; url: string | null } | null };
type Pagamentos = { disponivel: boolean; contas: { id: string; apelido: string }[]; porParcela: Map<string, BaixaVista[]> };

/** Baixas vivas (não estornadas) de cada parcela, e as contas bancárias para pagar. */
async function pagamentosDe(entidadeId: string, parcelaIds: string[]): Promise<Pagamentos> {
  try {
    const [contas, movs] = await Promise.all([
      prisma.finContaBancaria.findMany({ where: { entidadeId, ativo: true, tipo: { not: "ESPERA" } }, select: { id: true, apelido: true }, orderBy: { apelido: "asc" } }),
      parcelaIds.length
        ? prisma.finMovimento.findMany({
            where: { entidadeId, parcelaId: { in: parcelaIds }, tipo: "BAIXA", estorno: { is: null } },
            select: {
              id: true,
              parcelaId: true,
              dataCaixa: true,
              valorCentavos: true,
              principalCentavos: true,
              conta: { select: { apelido: true } },
              conciliacoes: { where: { desfeitaEm: null }, select: { id: true } },
              comprovante: { select: { nomeArquivo: true, storagePath: true } },
            },
            orderBy: { dataCaixa: "asc" },
          })
        : [],
    ]);
    // Comprovantes (B4b): link assinado de 1 h, todos de uma vez.
    const urls = new Map<string, string>();
    const caminhos = movs.flatMap((m) => (m.comprovante ? [m.comprovante.storagePath] : []));
    const supabase = caminhos.length ? getSupabaseServerClient() : null;
    if (supabase) {
      const { data } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUrls(caminhos, 3600);
      for (const u of data ?? []) if (u.path && u.signedUrl) urls.set(u.path, u.signedUrl);
    }
    const porParcela = new Map<string, BaixaVista[]>();
    for (const m of movs) {
      const lista = porParcela.get(m.parcelaId!) ?? [];
      lista.push({
        id: m.id,
        data: ymd(m.dataCaixa),
        // Pagamento sai (negativo); recebimento (2e-2) entra (positivo): a tela mostra o valor.
        pagoCentavos: Math.abs(Number(m.valorCentavos)),
        principalCentavos: Number(m.principalCentavos ?? 0),
        contaBancaria: m.conta.apelido,
        conciliado: m.conciliacoes.length > 0,
        comprovante: m.comprovante ? { nome: m.comprovante.nomeArquivo, url: urls.get(m.comprovante.storagePath) ?? null } : null,
      });
      porParcela.set(m.parcelaId!, lista);
    }
    return { disponivel: true, contas, porParcela };
  } catch (e) {
    if (isMissingTable(e)) return { disponivel: false, contas: [], porParcela: new Map() };
    throw e;
  }
}

function pagamentoDoTitulo(parcela: { id: string; valorCentavos: bigint } | undefined, pg: Pagamentos, etapa: EtapaPagar, papel: FinRole, semEscritorio: boolean) {
  const baixas = parcela ? (pg.porParcela.get(parcela.id) ?? []) : [];
  const faltaCentavos = parcela ? saldoParcela(Number(parcela.valorCentavos), baixas) : 0;
  const pode = (evento: EventoPagar, de: EtapaPagar) => transicao({ etapa: de, evento, papel, ctx: { semEscritorio } }).ok;
  return {
    parcelaId: parcela?.id ?? null,
    faltaCentavos,
    baixas,
    podePagar: pg.disponivel && !!parcela && faltaCentavos > 0 && (etapa === "APROVADO" || etapa === "AGENDADO") && pode("pagar", etapa),
    // Estorno do último pagamento ainda não conciliado (o conciliado se desfaz na Conciliação).
    podeEstornar: baixas.some((b) => !b.conciliado) && etapa !== "CONCILIADO" && pode("estornar_pagamento", "PAGO"),
  };
}

const fechadosDe = async (entidadeId: string) =>
  (await prisma.finFechamentoMensal.findMany({ where: { entidadeId, status: "FECHADO" }, select: { competencia: true } })).map((f) => f.competencia);
const temBaixaViva = async (tituloId: string) => (await prisma.finMovimento.count({ where: { tipo: "BAIXA", estorno: { is: null }, parcela: { tituloId } } })) > 0;

// ───────────── Gravar ─────────────

export type TituloInput = {
  id?: string;
  descricao: string;
  contraparteId: string | null;
  /** 2c: sócio ou funcionário que pagou do próprio bolso e deve ser reembolsado. */
  reembolsoContraparteId?: string | null;
  /** 2d: compra no cartão de crédito da empresa; o vencimento vem da fatura. */
  cartaoId?: string | null;
  /** 2e-1: conta a receber própria (receita fora do ERP). Padrão: PAGAR. */
  natureza?: "PAGAR" | "RECEBER";
  documentoNumero: string | null;
  dataEmissao: string;
  vencimento: string;
  forma: string | null;
  linhaDigitavel: string | null;
  valorCentavos: number;
  competenciaInicio: string;
  meses: number;
  linhas: LinhaModelo[];
  /** Grava este rateio como o padrão da conta da 1ª linha. */
  salvarComoPadrao?: boolean;
  /** Documento da caixa de entrada que vira esta conta (B3). Só na criação. */
  documentoId?: string | null;
  /** "Repetir todo mês até" (YYYY-MM, mês do vencimento). Só na criação. */
  repetirAte?: string | null;
  /** 3d-2: conta nova vinda da importação por planilha (origem PLANILHA, "<lote>#<linha>"). */
  planilha?: { lote: string; linha: number } | null;
  /** Conta nova vinda da exportação do Nibo (origem NIBO): o Id de lá, para reimportar não duplicar. */
  nibo?: string | null;
};

/** Cria ou corrige uma conta a pagar (só em rascunho ou rejeitada). Rejeitada volta a rascunho. */
export async function salvarTitulo(input: TituloInput, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const semEscritorio = !ctx.escritorioId;
  if (ctx.papel === "GESTOR" && !semEscritorio) return { ok: false, error: "As contas desta empresa são lançadas pelo escritório." };
  if (ctx.papel !== "SOCIO" && ctx.papel !== "ANALISTA" && ctx.papel !== "GESTOR") return { ok: false, error: "Seu papel não permite lançar contas." };

  const descricao = limpar(input.descricao, 200);
  if (!descricao) return { ok: false, error: "Informe a descrição da conta." };
  if (!DIA.test(input.dataEmissao ?? "") || !DIA.test(input.vencimento ?? "")) return { ok: false, error: "Datas de emissão e vencimento no formato certo." };
  if (!MES.test(input.competenciaInicio ?? "")) return { ok: false, error: "Mês de competência inválido." };
  if (!Number.isSafeInteger(input.valorCentavos) || input.valorCentavos <= 0) return { ok: false, error: "Informe o valor da conta." };
  if (!Number.isInteger(input.meses) || input.meses < 1 || input.meses > 60) return { ok: false, error: "Dividir a competência em 1 a 60 meses." };
  const receber = input.natureza === "RECEBER";
  const natureza = receber ? "RECEBER" : "PAGAR";
  // A receber não passa por aprovação: nasce aprovada (entra na DRE como a conta a pagar aprovada).
  const etapaInicial = receber ? "APROVADO" : "RASCUNHO";
  if (receber && (input.cartaoId || input.reembolsoContraparteId || input.documentoId)) return { ok: false, error: "Conta a receber não usa cartão, reembolso nem documento da caixa." };
  let forma = ehFormaPagamento(input.forma) ? input.forma : null;
  let vencimento = input.vencimento;
  let cartao: { id: string; cartaoFechamentoDia: number | null; cartaoVencimentoDia: number | null } | null = null;
  if (input.cartaoId) {
    cartao = await prisma.finContaBancaria.findFirst({ where: { id: input.cartaoId, entidadeId: ctx.entidadeId, tipo: "CARTAO_CREDITO", ativo: true }, select: { id: true, cartaoFechamentoDia: true, cartaoVencimentoDia: true } });
    const v = cartao && vencimentoFatura(input.dataEmissao, cartao.cartaoFechamentoDia ?? 0, cartao.cartaoVencimentoDia ?? 0);
    if (!v) return { ok: false, error: "Cartão: escolha um cartão de crédito ativo desta empresa, com dia de fechamento e de vencimento." };
    forma = "CARTAO_CREDITO";
    // A repetição soma meses a este vencimento: cai na fatura da compra de cada mês.
    vencimento = v;
  }
  const linhaDigitavel = (input.linhaDigitavel ?? "").replace(/\D/g, "") || null;
  if (linhaDigitavel) {
    const b = lerBoleto(linhaDigitavel);
    if (!b.ok) return { ok: false, error: `Linha digitável: ${b.erro}` };
  }
  if (input.documentoId && input.id) return { ok: false, error: "O documento só vira conta nova." };
  let repeticoes: DataRecorrencia[] = [];
  if (input.repetirAte) {
    if (input.id) return { ok: false, error: "A repetição se escolhe ao lançar a conta." };
    const r = datasRecorrencia({ vencimento, emissao: input.dataEmissao, competencia: input.competenciaInicio, ate: input.repetirAte });
    if (!r.ok) return { ok: false, error: r.erro };
    repeticoes = r.datas.slice(1);
  }
  if (!Array.isArray(input.linhas) || !input.linhas.length || input.linhas.length > 30) return { ok: false, error: "O rateio precisa de 1 a 30 linhas." };

  // As contas, centros e fornecedor precisam ser desta empresa (o banco confere de novo).
  const reembolsoId = input.reembolsoContraparteId || null;
  const [contasOk, centrosOk, contraparte, reembolso] = await Promise.all([
    prisma.finPlanoConta.findMany({ where: { id: { in: input.linhas.map((l) => l.contaId) }, aceitaLancamento: true, entidadeId: await planoDe(ctx.entidadeId) }, select: { id: true, codigo: true, grupoDre: true } }),
    prisma.finCentroCusto.findMany({ where: { id: { in: input.linhas.map((l) => l.centroCustoId).filter((x): x is string => !!x) }, entidadeId: ctx.entidadeId }, select: { id: true } }),
    input.contraparteId ? prisma.finContraparte.findFirst({ where: { id: input.contraparteId, entidadeId: ctx.entidadeId }, select: { id: true } }) : null,
    reembolsoId ? prisma.finContraparte.findFirst({ where: { id: reembolsoId, entidadeId: ctx.entidadeId, tipo: { in: ["SOCIO", "FUNCIONARIO"] }, ativo: true }, select: { id: true } }) : null,
  ]);
  const contaSet = new Set(contasOk.map((c) => c.id));
  const centroSet = new Set(centrosOk.map((c) => c.id));
  if (input.linhas.some((l) => !contaSet.has(l.contaId))) return { ok: false, error: "Escolha a conta do plano em cada linha do rateio." };
  if (receber) {
    const erp = await codigosErp(ctx.entidadeId);
    const recusa = contasOk.map((c) => contaParaReceber(c, erp)).find((r) => !r.ok);
    if (recusa && !recusa.ok) return { ok: false, error: recusa.erro };
  }
  if (input.linhas.some((l) => l.centroCustoId && !centroSet.has(l.centroCustoId))) return { ok: false, error: "Centro de custo inválido." };
  if (input.contraparteId && !contraparte) return { ok: false, error: "Fornecedor não encontrado." };
  if (reembolsoId && !reembolso) return { ok: false, error: "Reembolso: escolha um sócio ou funcionário ativo desta empresa." };

  const linhas: (LinhaRateio & { centroCustoId: string | null })[] = input.linhas.map((l) => ({
    conta: l.contaId,
    centro: l.centroCustoId ?? null,
    centroCustoId: l.centroCustoId ?? null,
    bp: l.valor == null ? l.bp : null,
    valor: l.valor ?? null,
  }));
  let celulas: ReturnType<typeof grade>;
  // Mês fechado: a parte que cairia nele entra no 1º mês aberto, como ajuste (o banco recusa o resto).
  const fechados = await fechadosDe(ctx.entidadeId);
  const celulasDe = (competencia: string) => grade(input.valorCentavos, linhas, input.meses, competencia, mesDoAjuste(competencia, fechados));
  try {
    celulas = celulasDe(input.competenciaInicio);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }

  let anterior: { etapa: string; versao: number } | null = null;
  if (input.id) {
    anterior = await prisma.finTitulo.findFirst({ where: { id: input.id, entidadeId: ctx.entidadeId, natureza }, select: { etapa: true, versao: true } });
    if (!anterior) return { ok: false, error: "Conta não encontrada." };
    if (receber && anterior.etapa !== "APROVADO") return { ok: false, error: "Só dá para corrigir conta a receber em aberto." };
    if (receber && (await temBaixaViva(input.id))) return { ok: false, error: "Conta a receber com recebimento: estorne o recebimento antes de corrigir." };
    if (!receber && anterior.etapa !== "RASCUNHO" && anterior.etapa !== "REJEITADO") return { ok: false, error: "Só dá para corrigir conta em rascunho ou rejeitada." };
  }

  try {
    const id = await prisma.$transaction(async (tx) => {
      const dados = {
        descricao,
        contraparteId: input.contraparteId || null,
        reembolsoContraparteId: reembolsoId,
        documentoNumero: limpar(input.documentoNumero, 60) || null,
        dataEmissao: new Date(`${input.dataEmissao}T00:00:00Z`),
        dataCompetencia: new Date(`${input.competenciaInicio}-01T00:00:00Z`),
        apropriacaoMeses: input.meses,
        valorCentavos: BigInt(input.valorCentavos),
      };
      let tituloId: string;
      if (input.id && anterior) {
        // Troca o rateio inteiro; a versão protege de duas pessoas corrigindo ao mesmo tempo.
        const r = await tx.finTitulo.updateMany({
          where: { id: input.id, versao: anterior.versao, etapa: anterior.etapa },
          data: { ...dados, etapa: etapaInicial, rejeitadoMotivo: null, versao: { increment: 1 } },
        });
        if (!r.count) throw new Error("CONFLITO");
        await tx.finTituloRateio.deleteMany({ where: { tituloId: input.id } });
        await tx.finParcela.deleteMany({ where: { tituloId: input.id } });
        tituloId = input.id;
        if (anterior.etapa === "REJEITADO")
          await tx.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "TITULO", alvoId: tituloId, evento: "corrigir", de: "REJEITADO", para: "RASCUNHO", papel: ctx.papel, userId: ctx.userId } });
      } else {
        const t = await tx.finTitulo.create({
          data: { ...dados, entidadeId: ctx.entidadeId, natureza, etapa: etapaInicial, criadoPor: ctx.userId, ...(input.documentoId ? { origem: "DOCUMENTO", origemId: input.documentoId } : input.nibo ? { origem: "NIBO", origemId: String(input.nibo).slice(0, 80) } : input.planilha ? { origem: "PLANILHA", origemId: `${String(input.planilha.lote).slice(0, 40)}#${Number(input.planilha.linha) || 0}` } : {}) },
          select: { id: true },
        });
        tituloId = t.id;
        await tx.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "TITULO", alvoId: tituloId, evento: "criar", para: etapaInicial, papel: ctx.papel, userId: ctx.userId } });
        if (input.documentoId) {
          // O documento da caixa vira esta conta (só se ainda estava pendente).
          const doc = await tx.finDocumento.findFirst({ where: { id: input.documentoId, entidadeId: ctx.entidadeId }, select: { status: true } });
          const r = await tx.finDocumento.updateMany({
            where: { id: input.documentoId, entidadeId: ctx.entidadeId, status: { in: ["RECEBIDO", "LIDO", "PENDENTE_INFO"] } },
            data: { status: "CLASSIFICADO", tituloId },
          });
          if (!r.count || !doc) throw new Error("DOC_INDISPONIVEL");
          await tx.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "DOCUMENTO", alvoId: input.documentoId, evento: "classificar", de: doc.status, para: "CLASSIFICADO", papel: ctx.papel, userId: ctx.userId } });
        }
      }
      const gravarRateio = async (alvoId: string, cels: typeof celulas, vencimento: string, digitavel: string | null) => {
        const porIndice = new Map<number, typeof celulas>();
        for (const c of cels) porIndice.set(c.indice, [...(porIndice.get(c.indice) ?? []), c]);
        for (const [indice, meses] of porIndice) {
          const l = linhas[indice];
          const rateio = await tx.finTituloRateio.create({
            data: {
              tituloId: alvoId,
              contaId: l.conta,
              centroCustoId: l.centroCustoId,
              percentualBp: l.valor == null ? l.bp : null,
              valorCentavos: BigInt(meses.reduce((s, m) => s + m.valor, 0)),
              ordem: indice,
            },
            select: { id: true },
          });
          await tx.finTituloApropriacao.createMany({
            data: meses.map((m) => ({
              entidadeId: ctx.entidadeId,
              rateioId: rateio.id,
              competencia: new Date(`${m.competencia}-01T00:00:00Z`),
              valorCentavos: BigInt(m.valor),
              ajusteDeMesesFechados: !!m.ajuste,
            })),
          });
        }
        await tx.finParcela.create({
          data: { tituloId: alvoId, numero: 1, vencimento: new Date(`${vencimento}T00:00:00Z`), valorCentavos: BigInt(input.valorCentavos), forma, linhaDigitavel: digitavel, cartaoId: cartao?.id ?? null },
        });
      };
      await gravarRateio(tituloId, celulas, vencimento, linhaDigitavel);
      // Repetição: uma conta por mês, cada uma com o próprio rascunho, aprovação e pagamento.
      for (const d of repeticoes) {
        const copia = await tx.finTitulo.create({
          data: {
            ...dados,
            dataEmissao: new Date(`${d.emissao}T00:00:00Z`),
            dataCompetencia: new Date(`${d.competencia}-01T00:00:00Z`),
            entidadeId: ctx.entidadeId,
            natureza,
            etapa: etapaInicial,
            criadoPor: ctx.userId,
            origem: ORIGEM_RECORRENCIA,
            origemId: chaveRecorrencia(tituloId, d.numero),
          },
          select: { id: true },
        });
        await tx.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "TITULO", alvoId: copia.id, evento: "criar", para: etapaInicial, papel: ctx.papel, userId: ctx.userId, motivo: `Repetição ${d.numero} de ${repeticoes.length + 1}` } });
        await gravarRateio(copia.id, celulasDe(d.competencia), d.vencimento, null);
      }
      if (input.salvarComoPadrao && linhas.length > 1) {
        const contaId = linhas[0].conta;
        const modelo = input.linhas.map((l) => ({ contaId: l.contaId, centroCustoId: l.centroCustoId ?? null, bp: l.valor == null ? l.bp : null, valor: l.valor ?? null }));
        await tx.finRateioModelo.upsert({
          where: { entidadeId_nome: { entidadeId: ctx.entidadeId, nome: `padrao:${contaId}` } },
          create: { entidadeId: ctx.entidadeId, nome: `padrao:${contaId}`, contaId, linhas: modelo },
          update: { linhas: modelo, ativo: true },
        });
      }
      return tituloId;
    }, { timeout: 60_000, maxWait: 10_000 });
    await recordAudit({
      clinicId: ctx.clinicId,
      userId: ctx.userId,
      action: input.id ? "fin.titulo.update" : "fin.titulo.create",
      entity: "FinTitulo",
      entityId: id,
      before: null,
      after: { descricao, valorCentavos: input.valorCentavos, meses: input.meses, linhas: input.linhas.length, repeticoes: repeticoes.length },
    }).catch(() => {});
    revalidar();
    // As cópias da repetição são meses depois desta: só a primeira pode cair em mês fechado.
    const ajusteEm = celulas.find((c) => c.ajuste)?.competencia;
    return ajusteEm ? { ok: true, id, aviso: `A parte que caía em mês fechado entrou em ${ajusteEm.split("-").reverse().join("/")}, como ajuste.` } : { ok: true, id };
  } catch (e) {
    if (e instanceof Error && e.message === "CONFLITO") return { ok: false, error: "Outra pessoa mudou esta conta agora. Recarregue a tela." };
    if (e instanceof Error && e.message === "DOC_INDISPONIVEL") return { ok: false, error: "Este documento já virou conta ou foi descartado. Recarregue a tela." };
    if (isUnique(e)) return { ok: false, error: input.nibo ? "Esta conta do Nibo já foi importada." : "Este boleto (linha digitável) já foi lançado." };
    const m = msgBanco(e);
    if (m) return { ok: false, error: m };
    throw e;
  }
}

// ───────────── Lançar já pago ─────────────

/** "Já foi paga": grava a conta, envia (a alçada ou a gestão aprovam na hora) e, aprovada,
 * registra o pagamento no mesmo passo. Se a conta parar na aprovação, o pagamento fica para o Pagar. */
export async function lancarJaPago(
  input: TituloInput,
  baixa: { data: string; contaBancariaId: string; pagoCentavos: number },
  entidadeId?: string,
): Promise<{ ok: true; id: string; pago: boolean; aviso?: string } | { ok: false; error: string }> {
  if (input.id) return { ok: false, error: "O pagamento no formulário é só para conta nova; para esta, use Pagar." };
  if (input.cartaoId) return { ok: false, error: "Compra no cartão é paga pela fatura." };
  if (input.natureza === "RECEBER") return { ok: false, error: "Conta a receber não se lança já recebida." };
  const v = baixaNoLancamento({ data: baixa?.data ?? "", hoje: hojeBahia(), pagoCentavos: baixa?.pagoCentavos, valorCentavos: input.valorCentavos, contaBancariaId: baixa?.contaBancariaId || null });
  if (!v.ok) return { ok: false, error: v.erro };
  const salvo = await salvarTitulo(input, entidadeId);
  if (!salvo.ok || !salvo.id) return { ok: false, error: salvo.ok ? "Conta não gravada." : salvo.error };
  const id = salvo.id;
  const enviado = await executar(id, "enviar_aprovacao", {}, entidadeId, false);
  if (!enviado.ok) return { ok: true, id, pago: false, aviso: `Conta lançada em rascunho, mas não foi aprovada agora (${enviado.error}). Pague depois pelo Pagar.` };
  if (depoisDeEnviar(enviado.etapa ?? "") !== "pagar") return { ok: true, id, pago: false, aviso: "Conta lançada e enviada para aprovação. Depois de aprovada, registre o pagamento pelo Pagar." };
  const parcela = await prisma.finParcela.findFirst({ where: { tituloId: id, numero: 1 }, select: { id: true } });
  if (!parcela) return { ok: true, id, pago: false, aviso: "Conta aprovada, mas sem parcela para pagar. Recarregue a tela." };
  const r = await registrarBaixas([{ parcelaId: parcela.id, pagoCentavos: baixa.pagoCentavos }], { contaBancariaId: baixa.contaBancariaId, data: baixa.data }, entidadeId);
  if (!r.ok) return { ok: true, id, pago: false, aviso: `Conta aprovada, mas o pagamento não entrou: ${r.error}` };
  if (r.erros.length) return { ok: true, id, pago: false, aviso: `Conta aprovada, mas o pagamento não entrou: ${r.erros[0]}` };
  return { ok: true, id, pago: true };
}

// ───────────── Etapas ─────────────

const PERMISSAO: Partial<Record<EventoPagar, FinPermission>> = { aprovar: "fin.aprovar_pagamento", rejeitar: "fin.aprovar_pagamento" };

/** Leva a conta de etapa. "enviar_aprovacao" aplica a alçada (quem pode aprovar já aprova;
 * abaixo do limite, o sistema aprova). Aprovar acima do limite pede o código do 2FA. */
export async function acaoTitulo(id: string, evento: EventoPagar, extra: { motivo?: string; codigo2fa?: string } = {}, entidadeId?: string): Promise<Res> {
  return executar(id, evento, extra, entidadeId, false);
}

async function executar(id: string, evento: EventoPagar, extra: { motivo?: string; codigo2fa?: string }, entidadeId: string | undefined, doisFatoresOk: boolean): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, PERMISSAO[evento] ?? "fin.lancar");
  const titulo = await prisma.finTitulo.findFirst({
    where: { id, entidadeId: ctx.entidadeId, natureza: { in: ["PAGAR", "RECEBER"] } },
    select: { id: true, natureza: true, etapa: true, versao: true, valorCentavos: true, contraparteId: true, descricao: true },
  });
  if (!titulo) return { ok: false, error: "Conta não encontrada." };
  if (titulo.natureza === "RECEBER" && evento !== "cancelar") return { ok: false, error: "Conta a receber: por aqui, só cancelar." };
  if (!(ETAPAS_PAGAR as readonly string[]).includes(titulo.etapa)) return { ok: false, error: "Etapa desconhecida." };
  const etapa = titulo.etapa as EtapaPagar;
  const semEscritorio = !ctx.escritorioId;
  const alcada = await alcadaDe(ctx.entidadeId);
  const valor = Number(titulo.valorCentavos);
  const motivo = limpar(extra.motivo, 300) || null;

  let ev: EventoPagar = evento;
  let papel: Parameters<typeof transicao>[0]["papel"] = ctx.papel;
  let regra: string | null = null;
  if (evento === "enviar_aprovacao") {
    if (ctx.papel === "GESTOR" && !semEscritorio) return { ok: false, error: "As contas desta empresa são lançadas pelo escritório." };
    // O histórico do Nibo entra pago sem ninguém aprovar aqui: não torna o fornecedor conhecido.
    const conhecida = titulo.contraparteId
      ? !!(await prisma.finTitulo.findFirst({
          where: { entidadeId: ctx.entidadeId, contraparteId: titulo.contraparteId, id: { not: id }, etapa: { in: ["APROVADO", "AGENDADO", "PAGO", "CONCILIADO"] }, NOT: { origem: "NIBO", aprovacaoRegra: null } },
          select: { id: true },
        }))
      : false;
    const d = aoEnviar({ valorCentavos: valor, alcada, contraparteConhecida: conhecida, papel: ctx.papel });
    ev = d.evento;
    papel = d.papel;
    regra = "regra" in d ? d.regra : null;
  }
  if ((evento === "rejeitar" || evento === "cancelar") && !motivo) return { ok: false, error: "Diga o motivo." };

  const temBaixa = ev === "cancelar" && (await temBaixaViva(id));
  const r = transicao({ etapa, evento: ev, papel, ctx: { semEscritorio, socioAprova: alcada.socioAprova, temBaixa, userId: ctx.userId } });
  if (!r.ok) return { ok: false, error: r.erro };
  if (mudaDre(etapa, r.destino)) {
    const fechados = await fechadosDe(ctx.entidadeId);
    const partes = await prisma.finTituloApropriacao.findMany({ where: { rateio: { tituloId: id }, competencia: { in: fechados.map((f) => new Date(`${f}-01T00:00:00Z`)) } }, select: { competencia: true } });
    const mes = partes.map((p) => p.competencia.toISOString().slice(0, 7)).sort()[0];
    if (mes) return { ok: false, error: `A conta tem parte em ${mes.split("-").reverse().join("/")}, mês fechado: isso mudaria o resultado dele. Reabra o mês na Pasta do mês.` };
  }

  // Aprovação por pessoa acima do limite: código do app de verificação, na hora.
  if (ev === "aprovar" && precisa2fa(valor, alcada) && !doisFatoresOk) {
    const user = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true, totpSecret: true, totpEnabledAt: true, totpLastStep: true, totpRecoveryCodes: true } });
    if (!user?.totpEnabledAt || !user.totpSecret) return { ok: false, error: "Aprovação acima do limite pede a verificação em duas etapas: ative em Minha conta." };
    if (!extra.codigo2fa) return { ok: false, error: "Digite o código do app de verificação.", precisa2fa: true };
    if (!(await consumeSecondFactor(user, extra.codigo2fa.replace(/\s/g, "")))) return { ok: false, error: "Código de verificação inválido.", precisa2fa: true };
  }

  const aprova = r.destino === "APROVADO" && (ev === "aprovar" || ev === "aprovar_por_alcada");
  const data: Prisma.FinTituloUpdateManyMutationInput = { etapa: r.destino, versao: { increment: 1 } };
  if (aprova) Object.assign(data, { aprovadoPor: ev === "aprovar_por_alcada" ? null : ctx.userId, aprovadoEm: new Date(), aprovacaoRegra: regra ?? (papel === "SOCIO" ? "SOCIO_DELEGADO" : "GESTOR") });
  if (ev === "rejeitar") data.rejeitadoMotivo = motivo;
  if (ev === "cancelar") Object.assign(data, { status: "CANCELADO", canceladoMotivo: motivo });

  const ok = await prisma.$transaction(async (tx) => {
    const u = await tx.finTitulo.updateMany({ where: { id, etapa: titulo.etapa, versao: titulo.versao }, data });
    if (!u.count) return false;
    if (ev === "cancelar") await tx.finParcela.updateMany({ where: { tituloId: id }, data: { status: "CANCELADA" } });
    if (ev === "aprovar_por_alcada")
      await tx.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "TITULO", alvoId: id, evento: "enviar_aprovacao", de: etapa, para: etapa, papel: ctx.papel, userId: ctx.userId } });
    await tx.finEvento.create({
      data: {
        entidadeId: ctx.entidadeId,
        alvo: "TITULO",
        alvoId: id,
        evento: ev,
        de: etapa,
        para: r.destino,
        papel,
        userId: papel === "SISTEMA" ? null : ctx.userId,
        motivo: ev === "aprovar_por_alcada" ? `Até ${(alcada.aprovaSozinhoAteCentavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}${alcada.soContraparteConhecida ? ", fornecedor já aprovado antes" : ""}` : motivo,
      },
    });
    return true;
  });
  if (!ok) return { ok: false, error: "Outra pessoa mudou esta conta agora. Recarregue a tela." };
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: `fin.titulo.${ev}`, entity: "FinTitulo", entityId: id, before: { etapa }, after: { etapa: r.destino, motivo } }).catch(() => {});
  revalidar();
  return { ok: true, id, etapa: r.destino };
}

// ───────────── Recorrentes ─────────────

/** Contas das séries de repetição (cabeça + cópias), com o que já foi pago. */
async function titulosDasSeries(entidadeId: string) {
  const copias = await prisma.finTitulo.findMany({ where: { entidadeId, natureza: "PAGAR", origem: ORIGEM_RECORRENCIA }, select: { origemId: true }, take: 5000 });
  const cabecas = [...new Set(copias.map((c) => (c.origemId ?? "").split("#")[0]).filter(Boolean))];
  if (!cabecas.length) return [];
  const titulos = await prisma.finTitulo.findMany({
    where: { entidadeId, natureza: "PAGAR", OR: [{ origem: ORIGEM_RECORRENCIA }, { id: { in: cabecas } }] },
    select: {
      id: true,
      origem: true,
      origemId: true,
      descricao: true,
      valorCentavos: true,
      etapa: true,
      contraparte: { select: { nome: true } },
      parcelas: { orderBy: { numero: "asc" }, take: 1, select: { vencimento: true, status: true } },
    },
    take: 5000,
  });
  return titulos.map((t) => ({
    id: t.id,
    origem: t.origem,
    origemId: t.origemId,
    descricao: t.descricao,
    contraparte: t.contraparte?.nome ?? null,
    valorCentavos: Number(t.valorCentavos),
    vencimento: t.parcelas[0] ? ymd(t.parcelas[0].vencimento) : "9999-12-31",
    etapa: t.etapa,
    temBaixa: !!t.parcelas[0] && t.parcelas[0].status !== "ABERTA" && t.parcelas[0].status !== "CANCELADA",
  }));
}

/** Lista "Recorrentes" de Contas a pagar. */
export async function getRecorrentes(entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  try {
    const series = resumirSeries(await titulosDasSeries(ctx.entidadeId), hojeBahia());
    const podeCancelar = transicao({ etapa: "RASCUNHO", evento: "cancelar", papel: ctx.papel, ctx: { semEscritorio: !ctx.escritorioId } }).ok;
    return { ok: true as const, series, podeParar: podeCancelar };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, reason: "migration" as const };
    throw e;
  }
}

/** Para a repetição: cancela as contas futuras da série que ainda não tiveram pagamento. */
export async function pararRecorrencia(serieId: string, entidadeId?: string): Promise<{ ok: true; canceladas: number } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const semEscritorio = !ctx.escritorioId;
  if (!transicao({ etapa: "RASCUNHO", evento: "cancelar", papel: ctx.papel, ctx: { semEscritorio } }).ok) return { ok: false, error: "Seu papel não permite cancelar contas." };
  const serie = resumirSeries(await titulosDasSeries(ctx.entidadeId), hojeBahia()).find((s) => s.serieId === serieId);
  if (!serie) return { ok: false, error: "Repetição não encontrada ou já encerrada." };
  if (!serie.paraParar.length) return { ok: false, error: "Não há conta futura sem pagamento para cancelar." };
  const motivo = "Repetição parada";
  const canceladas = await prisma.$transaction(async (tx) => {
    let n = 0;
    for (const id of serie.paraParar) {
      const t = await tx.finTitulo.findFirst({ where: { id, entidadeId: ctx.entidadeId }, select: { etapa: true, versao: true, parcelas: { select: { status: true } } } });
      if (!t || !podeParar(t.etapa) || t.parcelas.some((p) => p.status === "PARCIAL" || p.status === "QUITADA")) continue;
      const u = await tx.finTitulo.updateMany({ where: { id, etapa: t.etapa, versao: t.versao }, data: { etapa: "CANCELADO", status: "CANCELADO", canceladoMotivo: motivo, versao: { increment: 1 } } });
      if (!u.count) continue;
      await tx.finParcela.updateMany({ where: { tituloId: id }, data: { status: "CANCELADA" } });
      await tx.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "TITULO", alvoId: id, evento: "cancelar", de: t.etapa, para: "CANCELADO", papel: ctx.papel, userId: ctx.userId, motivo } });
      n++;
    }
    return n;
  }, { timeout: 60_000, maxWait: 10_000 });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.recorrencia.parar", entity: "FinTitulo", entityId: serieId, before: null, after: { canceladas } }).catch(() => {});
  revalidar();
  return { ok: true, canceladas };
}

/** Histórico de uma conta (quem fez o quê). */
export async function getHistoricoTitulo(id: string, entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const eventos = await prisma.finEvento.findMany({ where: { entidadeId: ctx.entidadeId, alvo: "TITULO", alvoId: id }, orderBy: { createdAt: "asc" } });
  const users = await prisma.user.findMany({ where: { id: { in: eventos.map((e) => e.userId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const nome = new Map(users.map((u) => [u.id, u.name]));
  return eventos.map((e) => ({
    quando: e.createdAt.toISOString(),
    evento: e.evento,
    para: e.para,
    quem: e.userId ? (nome.get(e.userId) ?? "—") : "Sistema",
    motivo: e.motivo,
  }));
}

// ───────────── Alçada ─────────────

export async function salvarAlcada(input: { aprovaSozinhoAteCentavos: number; soContraparteConhecida: boolean; exige2faAcimaCentavos: number; socioAprova: boolean }, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  // A alçada é decisão do cliente (gestão) ou do sócio do escritório.
  if (ctx.papel !== "GESTOR" && ctx.papel !== "SOCIO") return { ok: false, error: "Só a gestão do cliente ou o sócio do escritório mudam a alçada." };
  const ate = input.aprovaSozinhoAteCentavos;
  const dfa = input.exige2faAcimaCentavos;
  if (!Number.isSafeInteger(ate) || ate < 0 || !Number.isSafeInteger(dfa) || dfa < 0) return { ok: false, error: "Valores da alçada inválidos." };
  // Delegar a aprovação ao escritório só a própria gestão do cliente decide.
  const antes = await alcadaDe(ctx.entidadeId);
  const socioAprova = ctx.papel === "GESTOR" ? !!input.socioAprova : antes.socioAprova;
  const dados = { aprovaSozinhoAteCentavos: BigInt(ate), soContraparteConhecida: !!input.soContraparteConhecida, exige2faAcimaCentavos: BigInt(dfa), socioAprova, updatedBy: ctx.userId };
  await prisma.finAlcada.upsert({ where: { entidadeId: ctx.entidadeId }, create: { entidadeId: ctx.entidadeId, ...dados }, update: dados });
  await recordAudit({
    clinicId: ctx.clinicId,
    userId: ctx.userId,
    action: "fin.alcada.update",
    entity: "FinAlcada",
    entityId: ctx.entidadeId,
    before: antes,
    after: { aprovaSozinhoAteCentavos: ate, soContraparteConhecida: dados.soContraparteConhecida, exige2faAcimaCentavos: dfa, socioAprova },
  }).catch(() => {});
  revalidar();
  return { ok: true };
}

// ───────────── Portal de aprovação (gestão, no celular) ─────────────

/** Contas aguardando a aprovação da gestão da clínica do login. */
export async function getAprovacoesPendentes() {
  const ctx = await resolveFinEntidade(undefined, "fin.aprovar_pagamento");
  try {
    const [alcada, titulos] = await Promise.all([
      alcadaDe(ctx.entidadeId),
      prisma.finTitulo.findMany({
        where: { entidadeId: ctx.entidadeId, natureza: "PAGAR", etapa: "AGUARDANDO_APROVACAO" },
        include: {
          contraparte: { select: { nome: true } },
          parcelas: { orderBy: { numero: "asc" }, take: 1, select: { vencimento: true, forma: true } },
          rateios: { orderBy: { ordem: "asc" }, select: { valorCentavos: true, conta: { select: { nome: true } }, centroCusto: { select: { nome: true } } } },
        },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    return {
      ok: true as const,
      titulos: titulos
        .map((t) => ({
          id: t.id,
          descricao: t.descricao,
          contraparte: t.contraparte?.nome ?? null,
          documentoNumero: t.documentoNumero,
          vencimento: t.parcelas[0] ? ymd(t.parcelas[0].vencimento) : null,
          forma: t.parcelas[0]?.forma ?? null,
          valorCentavos: Number(t.valorCentavos),
          meses: t.apropriacaoMeses,
          competencia: ymd(t.dataCompetencia).slice(0, 7),
          rateios: t.rateios.map((r) => ({ conta: r.conta.nome, centro: r.centroCusto?.nome ?? null, valorCentavos: Number(r.valorCentavos) })),
          precisa2fa: precisa2fa(Number(t.valorCentavos), alcada),
        }))
        .sort((a, b) => (a.vencimento ?? "9").localeCompare(b.vencimento ?? "9")),
    };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, reason: "migration" as const };
    throw e;
  }
}

/** "Aprovar todos": um por um pela mesma regra. Se algum passa do limite, o código do app é
 * pedido uma vez, antes, e vale para o lote. */
export async function aprovarVarios(ids: string[], codigo2fa?: string): Promise<{ ok: true; aprovados: number } | { ok: false; error: string; aprovados: number; precisa2fa?: boolean }> {
  if (!Array.isArray(ids) || !ids.length || ids.length > 100) return { ok: false, error: "Nada para aprovar.", aprovados: 0 };
  const ctx = await resolveFinEntidade(undefined, "fin.aprovar_pagamento");
  const alcada = await alcadaDe(ctx.entidadeId);
  const valores = await prisma.finTitulo.findMany({ where: { id: { in: ids }, entidadeId: ctx.entidadeId }, select: { valorCentavos: true } });
  let doisFatoresOk = false;
  if (valores.some((v) => precisa2fa(Number(v.valorCentavos), alcada))) {
    const user = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true, totpSecret: true, totpEnabledAt: true, totpLastStep: true, totpRecoveryCodes: true } });
    if (!user?.totpEnabledAt || !user.totpSecret) return { ok: false, error: "Aprovação acima do limite pede a verificação em duas etapas: ative em Minha conta.", aprovados: 0 };
    if (!codigo2fa) return { ok: false, error: "Digite o código do app de verificação.", aprovados: 0, precisa2fa: true };
    if (!(await consumeSecondFactor(user, codigo2fa.replace(/\s/g, "")))) return { ok: false, error: "Código de verificação inválido.", aprovados: 0, precisa2fa: true };
    doisFatoresOk = true;
  }
  let aprovados = 0;
  for (const id of ids) {
    const r = await executar(id, "aprovar", {}, undefined, doisFatoresOk);
    if (!r.ok) return { ok: false, error: r.error, aprovados };
    aprovados++;
  }
  return { ok: true, aprovados };
}
