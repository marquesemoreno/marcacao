"use server";

import { indicadoresDoMes } from "@/lib/fin/indicadores";
import { metasPorConta } from "@/lib/fin/metas-contas";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinClinic } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { fetchBridgeDreLines } from "@/lib/hospital-bridge";
import { buildDre, parseBridgeDreLines } from "@/lib/fin/dre";
import { accountsToClassify, validateMappingCode } from "@/lib/fin/account-mapping";
import { compareDre, comparePeriodo, monthsEnding } from "@/lib/fin/dre-compare";
import { contaNaDre, linhasDosTitulos } from "@/lib/fin/dre-titulos";
import { curvaAbc, gastosDaDre, type ItemAbc } from "@/lib/fin/curva-abc";
import { pagamentosPorMes } from "@/lib/fin/dre-pagamentos-server";
import { linhasArbitradas } from "@/lib/fin/obrigatorias";
import { faltantesDaEntidade } from "@/lib/fin/obrigatorias-server";
import { META_PADRAO, gastosDoMes, pontoEquilibrio, progressoMeta } from "@/lib/fin/metas";
import type { ChartAccount } from "@/lib/fin/chart-of-accounts";
import { metaDaEntidade } from "@/lib/fin/metas-server";
import { parecerDoMes } from "@/lib/fin/parecer";
import { DEFAULT_CHART } from "@/lib/fin/chart-of-accounts";
import { chartDe } from "@/lib/fin/plano-entidade";

/** Mês AAAA-MM → primeiro e último dia. */
function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { inicio: `${month}-01`, fim: `${month}-${String(last).padStart(2, "0")}` };
}

/** Tabela ainda não criada (migration do financeiro não aplicada). */
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";

async function loadSavedMapping(clinicId: string): Promise<Record<string, string>> {
  const entidade = await prisma.finEntidade.findUnique({
    where: { clinicId },
    select: { mapeamentos: { where: { origem: "ERP" }, select: { contaOrigemId: true, planoCodigo: true } } },
  });
  return Object.fromEntries((entidade?.mapeamentos ?? []).map((m) => [m.contaOrigemId, m.planoCodigo]));
}

/** Plano de contas da empresa da clínica (o modelo enquanto ela não editar o dela). */
async function chartDaClinica(clinicId: string) {
  try {
    const ent = await prisma.finEntidade.findUnique({ where: { clinicId }, select: { id: true } });
    return ent ? await chartDe(ent.id) : DEFAULT_CHART;
  } catch (e) {
    if (isMissingTable(e)) return DEFAULT_CHART;
    throw e;
  }
}

/** Contas lançadas no Conecta (B2), por competência, para cada mês pedido. Sem a tabela ainda
 * (migration não aplicada) ou sem entidade, nada entra. */
async function titulosPorMes(clinicId: string, meses: string[]) {
  const vazio = () => linhasDosTitulos([]);
  const saida = new Map(meses.map((m) => [m, vazio()]));
  try {
    const ent = await prisma.finEntidade.findUnique({ where: { clinicId }, select: { id: true } });
    if (!ent) return saida;
    const aps = await prisma.finTituloApropriacao.findMany({
      where: { entidadeId: ent.id, competencia: { in: meses.map((m) => new Date(`${m}-01T00:00:00Z`)) } },
      select: { competencia: true, valorCentavos: true, rateio: { select: { conta: { select: { codigo: true, nome: true } }, titulo: { select: { natureza: true, etapa: true } } } } },
    });
    // Juros, multa e desconto entram no mês do pagamento, não na competência da conta (2a).
    const pagamentos = await pagamentosPorMes(ent.id, meses);
    for (const m of meses) {
      const doMes = aps.filter((a) => a.competencia.toISOString().slice(0, 7) === m);
      const t = linhasDosTitulos(doMes.map((a) => ({ etapa: a.rateio.titulo.etapa, natureza: a.rateio.titulo.natureza, codigo: a.rateio.conta.codigo, nome: a.rateio.conta.nome, centavos: Number(a.valorCentavos) })));
      const p = pagamentos.get(m)!;
      saida.set(m, { ...t, linhas: [...t.linhas, ...p.linhas], mapa: { ...t.mapa, ...p.mapa } });
    }
    return saida;
  } catch (e) {
    if (isMissingTable(e)) return saida;
    throw e;
  }
}

/** Contas obrigatórias que não apareceram no mês e a DRE "arbitrada" (com o valor médio delas). */
async function obrigatoriasDoMes(clinicId: string, mes: string) {
  const ent = await prisma.finEntidade.findUnique({ where: { clinicId }, select: { id: true } }).catch(() => null);
  if (!ent) return null;
  const f = await faltantesDaEntidade(ent.id, mes).catch(() => null);
  // Em rascunho/aprovação também está fora do total da DRE: entra no aviso e na arbitrada.
  const fora = f ? [...f.faltantes, ...f.emAprovacao] : [];
  if (!f || !fora.length) return null;
  const emAprov = new Set(f.emAprovacao.map((o) => o.id));
  const contas = await prisma.finPlanoConta.findMany({ where: { id: { in: fora.map((o) => o.contaId) } }, select: { id: true, codigo: true } });
  const arbitrado = linhasArbitradas(fora, Object.fromEntries(contas.map((c) => [c.id, c.codigo])));
  return { faltantes: fora.map((o) => ({ nome: o.nome, valorCentavos: o.valorMedioCentavos, emAprovacao: emAprov.has(o.id) })), lancaveis: f.faltantes.length, arbitrado };
}

/** Metas e ponto de equilíbrio do mês sobre a DRE mostrada. Mês corrente projeta no ritmo dos dias. */
async function metasDoMes(clinicId: string, mes: string, dre: ReturnType<typeof buildDre>, chart: ChartAccount[]) {
  const ent = await prisma.finEntidade.findUnique({ where: { clinicId }, select: { id: true } }).catch(() => null);
  const m = ent ? await metaDaEntidade(ent.id, mes).catch(() => null) : null;
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const [y, mm] = mes.split("-").map(Number);
  const diasNoMes = new Date(Date.UTC(y, mm, 0)).getUTCDate();
  const ritmo = hoje.slice(0, 7) === mes ? { dia: Number(hoje.slice(8, 10)), diasNoMes } : {};
  const gastos = gastosDoMes(dre.secoes);
  const meta = m?.meta ?? null;
  const item = (real: number, alvo: number | null, sentido: "ALCANCAR" | "NAO_PASSAR") => (alvo == null ? null : { real, meta: alvo, ...progressoMeta(real, alvo, { sentido, ...ritmo }) });
  return {
    disponivel: m !== null,
    propria: m?.propria ?? false,
    valores: { receitaCentavos: meta?.receitaCentavos ?? null, resultadoCentavos: meta?.resultadoCentavos ?? null, gastoMaxCentavos: meta?.gastoMaxCentavos ?? null },
    receita: item(dre.subtotais.receitaBruta, meta?.receitaCentavos ?? null, "ALCANCAR"),
    resultado: item(dre.subtotais.resultadoLiquido, meta?.resultadoCentavos ?? null, "ALCANCAR"),
    gastos: item(gastos, meta?.gastoMaxCentavos ?? null, "NAO_PASSAR"),
    pontoEquilibrio: pontoEquilibrio(dre.secoes),
    mesAberto: "dia" in ritmo,
    contas: ent ? await metasDasContas(ent.id, mes, dre, chart, ritmo) : null,
  };
}

/** Fatia 4f: metas por conta valendo no mês. Sem a tabela: null (a tela some). */
async function metasDasContas(entidadeId: string, mes: string, dre: ReturnType<typeof buildDre>, chart: ChartAccount[], ritmo: { dia?: number; diasNoMes?: number }) {
  try {
    const linhas = await prisma.finMetaConta.findMany({ where: { entidadeId, mes: { in: [mes, META_PADRAO] } }, select: { mes: true, contaCodigo: true, valorCentavos: true } });
    const nomes = Object.fromEntries(chart.map((c) => [c.codigo, c.nome]));
    return metasPorConta(linhas.map((l) => ({ ...l, valorCentavos: Number(l.valorCentavos) })), mes, dre.secoes, nomes, ritmo);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return null;
    throw e;
  }
}

/** Relatórios › DRE: o plano de contas da clínica (ERP) classificado no plano padrão.
 * Só a classificação SALVA entra na DRE; a sugestão automática só pré-preenche a tela. */
export async function getOwnerDre(month: string, entidadeId?: string, arbitrado = false) {
  const { clinicId, userId } = await resolveFinClinic(entidadeId, "fin.ver");
  const safeMonth = /^\d{4}-\d{2}$/.test(month) ? month : new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);
  const { inicio, fim } = monthRange(safeMonth);

  const anteriorMes = monthsEnding(safeMonth, 2)[0];
  const [raw, rawAnterior] = await Promise.all([fetchBridgeDreLines(clinicId, inicio, fim), fetchBridgeDreLines(clinicId, monthRange(anteriorMes).inicio, monthRange(anteriorMes).fim)]);
  if (!raw.ok) return { month: safeMonth, ok: false as const, reason: raw.reason };

  let salvos: Record<string, string>;
  try {
    salvos = await loadSavedMapping(clinicId);
  } catch (e) {
    if (isMissingTable(e)) return { month: safeMonth, ok: false as const, reason: "migration" as const };
    throw e;
  }

  const { linhas, descartadas } = parseBridgeDreLines(raw.data.linhas ?? []);
  const [porMes, chart] = await Promise.all([titulosPorMes(clinicId, [safeMonth, anteriorMes]), chartDaClinica(clinicId)]);
  const conecta = porMes.get(safeMonth)!;
  const obrigatorias = await obrigatoriasDoMes(clinicId, safeMonth);
  const arb = arbitrado && obrigatorias ? obrigatorias.arbitrado : { linhas: [], mapa: {}, totalCentavos: 0 };
  const dre = buildDre([...linhas, ...conecta.linhas, ...arb.linhas], { ...salvos, ...conecta.mapa, ...arb.mapa }, chart);
  const metas = await metasDoMes(clinicId, safeMonth, dre, chart);
  // Mês anterior para o parecer (sem ele, o parecer só não compara).
  const ca = porMes.get(anteriorMes)!;
  const dreAnterior = rawAnterior.ok ? buildDre([...parseBridgeDreLines(rawAnterior.data.linhas ?? []).linhas, ...ca.linhas], { ...salvos, ...ca.mapa }, chart) : null;
  const parecer = parecerDoMes({
    atual: dre.secoes,
    anterior: dreAnterior && { rotulo: new Date(`${anteriorMes}-15T12:00:00Z`).toLocaleString("pt-BR", { month: "long", timeZone: "UTC" }), secoes: dreAnterior.secoes },
    mesAberto: metas.mesAberto,
    faltantes: arb.totalCentavos > 0 ? 0 : (obrigatorias?.faltantes.length ?? 0),
    metaReceita: metas.receita && { meta: metas.receita.meta, projecaoCentavos: metas.receita.projecaoCentavos },
    pontoEquilibrio: metas.pontoEquilibrio,
  });
  await recordAudit({ clinicId, userId, action: "owner_panel.view", entity: "Clinic", entityId: clinicId, before: null, after: { month: safeMonth, aba: "dre" } }).catch(() => {});
  return {
    month: safeMonth,
    ok: true as const,
    descartadas,
    arbitrado: arb.totalCentavos > 0,
    obrigatorias: obrigatorias && { faltantes: obrigatorias.faltantes, lancaveis: obrigatorias.lancaveis, totalCentavos: obrigatorias.arbitrado.totalCentavos },
    dre,
    metas,
    parecer,
    secoesAnterior: dreAnterior?.secoes ?? null,
    indicadores: { atual: indicadoresDoMes(dre.secoes), anterior: dreAnterior && indicadoresDoMes(dreAnterior.secoes), anteriorMes },
    contas: accountsToClassify(linhas, salvos, chart),
    plano: chart,
    conecta: { lancadoCentavos: conecta.lancadoCentavos, previstoCentavos: conecta.previstoCentavos },
  };
}

/** Relatórios › DRE › Comparar: `meses` meses terminando em `month`, lado a lado.
 * Uma chamada à ponte por mês (o total por conta é do período pedido). */
export async function getOwnerDreComparison(month: string, opcao: string | undefined, entidadeId?: string) {
  const { clinicId, userId } = await resolveFinClinic(entidadeId, "fin.ver");
  const safeMonth = /^\d{4}-\d{2}$/.test(month) ? month : new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);
  const { modo, meses: lista } = comparePeriodo(safeMonth, opcao);
  const n: number | "ano" = modo === "ano" ? "ano" : lista.length;

  let salvos: Record<string, string>;
  try {
    salvos = await loadSavedMapping(clinicId);
  } catch (e) {
    if (isMissingTable(e)) return { month: safeMonth, meses: n, ok: false as const, reason: "migration" as const };
    throw e;
  }

  const respostas = await Promise.all(lista.map((m) => fetchBridgeDreLines(clinicId, monthRange(m).inicio, monthRange(m).fim)));
  const falha = respostas.find((r) => !r.ok);
  if (falha && !falha.ok) return { month: safeMonth, meses: n, ok: false as const, reason: falha.reason };

  let descartadas = 0;
  const pendentes = new Set<string>();
  const [conecta, chart] = await Promise.all([titulosPorMes(clinicId, lista), chartDaClinica(clinicId)]);
  const colunas = respostas.map((r, i) => {
    const parsed = parseBridgeDreLines(r.ok ? (r.data.linhas ?? []) : []);
    descartadas += parsed.descartadas;
    const c = conecta.get(lista[i])!;
    const dre = buildDre([...parsed.linhas, ...c.linhas], { ...salvos, ...c.mapa }, chart);
    for (const c of dre.naoClassificado.contas) pendentes.add(c.contaId);
    return { month: lista[i], dre };
  });

  await recordAudit({ clinicId, userId, action: "owner_panel.view", entity: "Clinic", entityId: clinicId, before: null, after: { month: safeMonth, aba: "dre", meses: n } }).catch(() => {});
  return { month: safeMonth, meses: n, ok: true as const, descartadas, contasSemClassificacao: pendentes.size, comparacao: compareDre(colunas) };
}

/** DRE › IRPJ/CSLL pelo Presumido: receita bruta do trimestre de `month`, do 1º mês do
 * trimestre até `month`. Null quando a empresa é do Simples/PF ou a ponte falha (o card some). */
export async function getReceitaTrimestre(month: string, entidadeId?: string) {
  const { clinicId } = await resolveFinClinic(entidadeId, "fin.ver");
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const [ano, m] = month.split("-").map(Number);
  const trimestre = Math.ceil(m / 3) as 1 | 2 | 3 | 4;
  const lista = monthsEnding(month, m - (trimestre - 1) * 3);
  try {
    const ent = await prisma.finEntidade.findUnique({ where: { clinicId }, select: { regimeTributario: true } });
    if (ent?.regimeTributario === "SIMPLES" || ent?.regimeTributario === "PF_CARNE_LEAO") return null;
    const salvos = await loadSavedMapping(clinicId);
    const respostas = await Promise.all(lista.map((x) => fetchBridgeDreLines(clinicId, monthRange(x).inicio, monthRange(x).fim)));
    if (respostas.some((r) => !r.ok)) return null;
    const [conecta, chart] = await Promise.all([titulosPorMes(clinicId, lista), chartDaClinica(clinicId)]);
    const receitaCentavos = respostas.reduce((s, r, i) => {
      const c = conecta.get(lista[i])!;
      return s + buildDre([...parseBridgeDreLines(r.ok ? (r.data.linhas ?? []) : []).linhas, ...c.linhas], { ...salvos, ...c.mapa }, chart).subtotais.receitaBruta;
    }, 0);
    return { ano, trimestre, meses: lista, receitaCentavos, regime: ent?.regimeTributario ?? null };
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}

export type MappingInput ={ contaId: string; contaNome: string; planoCodigo: string | null };

/** Salva a classificação das contas do ERP. planoCodigo null = tirar a classificação.
 * Cria a entidade financeira da clínica na primeira vez (fonte ERP). */
export async function saveAccountMapping(entries: MappingInput[], entidadeId?: string) {
  // Classificar é trabalho do BPO (sócio/analista) ou da gestão da clínica.
  const { clinicId, userId } = await resolveFinClinic(entidadeId, "fin.lancar");
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 500) return { ok: false as const, error: "Nada para salvar." };
  const chart = await chartDaClinica(clinicId);
  for (const e of entries) {
    if (typeof e?.contaId !== "string" || !e.contaId || typeof e.contaNome !== "string") return { ok: false as const, error: "Conta inválida." };
    if (e.planoCodigo !== null && !validateMappingCode(e.planoCodigo, chart)) return { ok: false as const, error: `Conta do plano padrão inválida: ${e.planoCodigo}` };
  }

  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { name: true } });
  const before = await loadSavedMapping(clinicId);
  await prisma.$transaction(async (tx) => {
    const entidade = await tx.finEntidade.upsert({
      where: { clinicId },
      create: { clinicId, tipo: "CLINICA_PJ", nome: clinic.name, fonteLancamentos: "ERP" },
      update: {},
      select: { id: true },
    });
    for (const e of entries) {
      const key = { entidadeId_origem_contaOrigemId: { entidadeId: entidade.id, origem: "ERP", contaOrigemId: e.contaId } };
      if (e.planoCodigo === null) {
        await tx.finMapeamentoConta.deleteMany({ where: { entidadeId: entidade.id, origem: "ERP", contaOrigemId: e.contaId } });
      } else {
        await tx.finMapeamentoConta.upsert({
          where: key,
          create: { entidadeId: entidade.id, origem: "ERP", contaOrigemId: e.contaId, contaOrigemNome: e.contaNome.slice(0, 200), planoCodigo: e.planoCodigo, updatedByUserId: userId },
          update: { contaOrigemNome: e.contaNome.slice(0, 200), planoCodigo: e.planoCodigo, updatedByUserId: userId },
        });
      }
    }
  });
  const after = await loadSavedMapping(clinicId);
  await recordAudit({ clinicId, userId, action: "fin.mapping.save", entity: "FinMapeamentoConta", entityId: clinicId, before, after }).catch(() => {});
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
  return { ok: true as const, saved: entries.length };
}

/** Relatórios › DRE › Curva ABC (4b): gastos de 1, 3 ou 12 meses até `month` por conta do plano
 * (ponte + Conecta, as linhas da DRE, numa chamada à ponte só) e, à parte, por fornecedor — só
 * o lançado no Conecta, porque a ponte manda o total por conta, sem fornecedor. */
export async function getCurvaAbc(month: string, periodo: string | undefined, entidadeId?: string) {
  const { clinicId, userId } = await resolveFinClinic(entidadeId, "fin.ver");
  const safeMonth = /^\d{4}-\d{2}$/.test(month) ? month : new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);
  const n = ["1", "3", "12"].includes(periodo ?? "") ? Number(periodo) : 3;
  const lista = monthsEnding(safeMonth, n);

  const raw = await fetchBridgeDreLines(clinicId, monthRange(lista[0]).inicio, monthRange(safeMonth).fim);
  if (!raw.ok) return { month: safeMonth, periodo: n, ok: false as const, reason: raw.reason };
  let salvos: Record<string, string>;
  try {
    salvos = await loadSavedMapping(clinicId);
  } catch (e) {
    if (isMissingTable(e)) return { month: safeMonth, periodo: n, ok: false as const, reason: "migration" as const };
    throw e;
  }
  const { linhas, descartadas } = parseBridgeDreLines(raw.data.linhas ?? []);
  const [porMes, chart, fornecedores] = await Promise.all([titulosPorMes(clinicId, lista), chartDaClinica(clinicId), gastosPorFornecedor(clinicId, lista)]);
  const conecta = [...porMes.values()];
  const dre = buildDre(
    [...linhas, ...conecta.flatMap((c) => c.linhas)],
    Object.assign({}, salvos, ...conecta.map((c) => c.mapa)),
    chart,
  );
  await recordAudit({ clinicId, userId, action: "owner_panel.view", entity: "Clinic", entityId: clinicId, before: null, after: { month: safeMonth, aba: "dre", abc: n } }).catch(() => {});
  return {
    month: safeMonth,
    periodo: n,
    meses: lista,
    ok: true as const,
    descartadas,
    contasSemClassificacao: dre.naoClassificado.contas.length,
    contas: curvaAbc(gastosDaDre(dre.secoes)),
    fornecedores: curvaAbc(fornecedores),
  };
}

/** Contas a pagar do Conecta que estão na DRE (aprovadas em diante), por fornecedor. */
async function gastosPorFornecedor(clinicId: string, meses: string[]): Promise<ItemAbc[]> {
  try {
    const ent = await prisma.finEntidade.findUnique({ where: { clinicId }, select: { id: true } });
    if (!ent) return [];
    const aps = await prisma.finTituloApropriacao.findMany({
      where: { entidadeId: ent.id, competencia: { in: meses.map((m) => new Date(`${m}-01T00:00:00Z`)) }, rateio: { titulo: { natureza: "PAGAR" } } },
      select: { valorCentavos: true, rateio: { select: { titulo: { select: { etapa: true, contraparte: { select: { id: true, nome: true } } } } } } },
    });
    return aps
      .filter((a) => contaNaDre(a.rateio.titulo.etapa))
      .map((a) => {
        const c = a.rateio.titulo.contraparte;
        return { chave: c?.id ?? "-", nome: c?.nome ?? "Sem fornecedor informado", centavos: Number(a.valorCentavos) };
      });
  } catch (e) {
    if (isMissingTable(e)) return [];
    throw e;
  }
}
