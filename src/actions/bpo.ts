"use server";

import { prisma } from "@/lib/prisma";
import { fetchBridgeDreLines, fetchBridgeOpenItems } from "@/lib/hospital-bridge";
import { buildDre, parseBridgeDreLines } from "@/lib/fin/dre";
import { agingBuckets } from "@/lib/fin/aging";
import { addDays, parseBridgeOpenItems } from "@/lib/fin/open-items";
import { listPortfolioEntities, requireBpoSession, requireFinEntityAccess } from "@/lib/fin/fin-access";
import { portfolioHealth, type HealthAlert, type HealthColor } from "@/lib/fin/portfolio-health";
import { resumoTarefasPorEntidade } from "@/lib/fin/tarefas-server";
import { chartDe } from "@/lib/fin/plano-entidade";

export type PortfolioRow = {
  id: string;
  nome: string;
  escritorio: string | null;
  fonte: string;
  cor: HealthColor;
  alertas: HealthAlert[];
  /** Mês fechado analisado (o anterior ao atual). */
  mes: string;
  receitaCentavos: number | null;
  resultadoCentavos: number | null;
  vencidoReceberCentavos: number | null;
  vencidoPagarCentavos: number | null;
  ultimaBaixa: string | null;
};

const hojeBr = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const mesAnterior = (hoje: string) => {
  const [y, m] = hoje.split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};
const fimDoMes = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
const soma = (faixas: { centavos: number }[]) => faixas.reduce((s, f) => s + f.centavos, 0);

async function readClient(e: { id: string; nome: string; clinicId: string | null; fonteLancamentos: string; escritorio: { nome: string } | null }, hoje: string, mes: string): Promise<PortfolioRow> {
  const row: PortfolioRow = {
    id: e.id,
    nome: e.nome,
    escritorio: e.escritorio?.nome ?? null,
    fonte: e.fonteLancamentos,
    cor: "cinza",
    alertas: [],
    mes,
    receitaCentavos: null,
    resultadoCentavos: null,
    vencidoReceberCentavos: null,
    vencidoPagarCentavos: null,
    ultimaBaixa: null,
  };
  if (!e.clinicId) {
    row.alertas = [{ nivel: "cinza", texto: `Fonte ${e.fonteLancamentos === "NIBO" ? "Nibo" : "Conecta"} ainda não é lida pela carteira` }];
    return row;
  }

  const [dreRaw, abertosRaw, mapa, chart] = await Promise.all([
    fetchBridgeDreLines(e.clinicId, `${mes}-01`, fimDoMes(mes)),
    fetchBridgeOpenItems(e.clinicId, addDays(hoje, -730), hoje),
    prisma.finMapeamentoConta.findMany({ where: { entidadeId: e.id, origem: "ERP" }, select: { contaOrigemId: true, planoCodigo: true } }),
    chartDe(e.id),
  ]);
  if (!dreRaw.ok || !abertosRaw.ok) {
    const unavailable = (!dreRaw.ok && dreRaw.reason === "unavailable") || (!abertosRaw.ok && abertosRaw.reason === "unavailable");
    const h = portfolioHealth({ hoje, ponte: unavailable ? "unavailable" : "error", ultimaBaixa: null, mes, contasSemClassificacao: 0, receitaCentavos: 0, resultadoCentavos: 0, vencidoPagarCentavos: 0 });
    return { ...row, ...h };
  }

  const dre = buildDre(parseBridgeDreLines(dreRaw.data.linhas ?? []).linhas, Object.fromEntries(mapa.map((m) => [m.contaOrigemId, m.planoCodigo])), chart);
  const aging = agingBuckets(parseBridgeOpenItems(abertosRaw.data.abertos ?? []).itens, hoje);
  const vencidoPagar = soma(aging.pagar);
  const h = portfolioHealth({
    hoje,
    ponte: "ok",
    ultimaBaixa: abertosRaw.data.ultimaBaixa,
    mes,
    contasSemClassificacao: new Set(dre.naoClassificado.contas.map((c) => c.contaId)).size,
    receitaCentavos: dre.subtotais.receitaBruta,
    resultadoCentavos: dre.subtotais.resultadoLiquido,
    vencidoPagarCentavos: vencidoPagar,
  });
  return {
    ...row,
    ...h,
    receitaCentavos: dre.subtotais.receitaBruta,
    resultadoCentavos: dre.subtotais.resultadoLiquido,
    vencidoReceberCentavos: soma(aging.receber),
    vencidoPagarCentavos: vencidoPagar,
    ultimaBaixa: abertosRaw.data.ultimaBaixa,
  };
}

const ORDEM: Record<HealthColor, number> = { vermelho: 0, amarelo: 1, cinza: 2, verde: 3 };

/** /bpo: um cliente por linha, os que pedem atenção primeiro. Cada cliente é lido na hora
 * do sistema dele (pela ponte); um cliente fora do ar não derruba os outros. */
export async function getPortfolio() {
  const s = await requireBpoSession();
  const entidades = await listPortfolioEntities(s);
  const hoje = hojeBr();
  const mes = mesAnterior(hoje);
  const rows = await Promise.all(
    entidades.map((e) =>
      readClient(e, hoje, mes).catch(
        (): PortfolioRow => ({
          id: e.id,
          nome: e.nome,
          escritorio: e.escritorio?.nome ?? null,
          fonte: e.fonteLancamentos,
          cor: "vermelho",
          alertas: [{ nivel: "vermelho", texto: "Erro ao ler este cliente" }],
          mes,
          receitaCentavos: null,
          resultadoCentavos: null,
          vencidoReceberCentavos: null,
          vencidoPagarCentavos: null,
          ultimaBaixa: null,
        }),
      ),
    ),
  );
  // Tarefas do BPO (item 13): atrasada pede atenção; vence hoje só avisa.
  const tarefas = await resumoTarefasPorEntidade(rows.map((r) => r.id), hoje);
  for (const r of rows) {
    const t = tarefas.get(r.id);
    if (!t) continue;
    if (t.atrasadas) {
      r.alertas.push({ nivel: "amarelo", texto: t.atrasadas === 1 ? "1 tarefa atrasada" : `${t.atrasadas} tarefas atrasadas` });
      if (r.cor === "verde") r.cor = "amarelo";
    }
    if (t.hoje) r.alertas.push({ nivel: "cinza", texto: t.hoje === 1 ? "1 tarefa vence hoje" : `${t.hoje} tarefas vencem hoje` });
  }
  rows.sort((a, b) => ORDEM[a.cor] - ORDEM[b.cor] || a.nome.localeCompare(b.nome, "pt-BR"));
  return { hoje, mes, isAdmin: s.isAdmin, rows };
}

/** Cabeçalho da página de um cliente da carteira (o acesso é conferido aqui). */
export async function getPortfolioClient(entidadeId: string) {
  const { entidade, role } = await requireFinEntityAccess(entidadeId, "fin.ver");
  return { id: entidade.id, nome: entidade.nome, temSistema: !!entidade.clinicId, role };
}
