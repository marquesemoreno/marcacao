/** Contas obrigatórias da empresa (aluguel, luz, água, internet, contador, folha, pró-labore,
 * Simples…), com o valor médio. Servem para dois avisos: "faltou lançar X este mês" e a DRE
 * "arbitrada" do mês aberto, que soma a média do que ainda não chegou. Regras puras. */
import type { SourceLine } from "./dre";

export type Obrigatoria = {
  id: string;
  nome: string;
  /** Conta do plano (FinPlanoConta.id) em que ela é lançada. */
  contaId: string;
  /** Com fornecedor, ele identifica a conta; sem, o nome tem de estar na descrição. */
  contraparteId: string | null;
  valorMedioCentavos: number;
  diaVencimento: number | null;
};

/** O que já foi lançado com competência no mês (um item por linha de rateio). `previsto`: rascunho,
 * aguardando aprovação ou rejeitado, que a DRE deixa fora do total. */
export type LancadoMes = { contaId: string; contraparteId: string | null; descricao: string; previsto?: boolean };

const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const palavras = (s: string) => normalizar(s).split(/[^a-z0-9]+/).filter((p) => p.length >= 3);

function bate(o: Obrigatoria, l: LancadoMes): boolean {
  if (l.contaId !== o.contaId) return false;
  if (o.contraparteId) return l.contraparteId === o.contraparteId;
  const desc = normalizar(l.descricao);
  const ps = palavras(o.nome);
  return ps.length > 0 && ps.every((p) => desc.includes(p));
}

export function faltantesDoMes(obrigatorias: Obrigatoria[], lancados: LancadoMes[]): Obrigatoria[] {
  return obrigatorias.filter((o) => !lancados.some((l) => bate(o, l)));
}

/** Situação do mês: `faltantes` não têm nada lançado; `emAprovacao` só têm conta prevista (fora da
 * DRE até aprovar), então continuam no aviso e na DRE arbitrada, mas não são lançadas de novo. */
export function situacaoDoMes(obrigatorias: Obrigatoria[], lancados: LancadoMes[]): { faltantes: Obrigatoria[]; emAprovacao: Obrigatoria[] } {
  const faltantes = faltantesDoMes(obrigatorias, lancados);
  const semAprovada = faltantesDoMes(obrigatorias, lancados.filter((l) => !l.previsto));
  const falta = new Set(faltantes.map((o) => o.id));
  return { faltantes, emAprovacao: semAprovada.filter((o) => !falta.has(o.id)) };
}

/** Vencimento no mês AAAA-MM; dia que não existe vira o último (sem dia: 10). */
export function vencimentoNoMes(mes: string, dia: number | null): string {
  const [y, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${mes}-${String(Math.min(dia ?? 10, ultimo)).padStart(2, "0")}`;
}

/** Das que faltam, as que já deviam ter chegado: mês passado, todas; mês corrente, as que
 * passaram do dia de vencimento; mês futuro, nenhuma. */
export function atrasadas(faltantes: Obrigatoria[], mes: string, hoje: string): Obrigatoria[] {
  const atual = hoje.slice(0, 7);
  if (mes > atual) return [];
  if (mes < atual) return faltantes;
  return faltantes.filter((o) => vencimentoNoMes(mes, o.diaVencimento) < hoje);
}

/** As faltantes como despesa na DRE ("arbitrado"), na conta do plano de cada uma. */
export function linhasArbitradas(faltantes: Obrigatoria[], codigoPorConta: Record<string, string>): { linhas: SourceLine[]; mapa: Record<string, string>; totalCentavos: number } {
  const linhas: SourceLine[] = [];
  const mapa: Record<string, string> = {};
  for (const o of faltantes) {
    const codigo = codigoPorConta[o.contaId];
    if (!codigo || o.valorMedioCentavos <= 0) continue;
    const contaId = `arb:${o.id}`;
    linhas.push({ contaId, contaNome: `${o.nome} (arbitrado)`, tipo: "P", centavos: o.valorMedioCentavos });
    mapa[contaId] = codigo;
  }
  return { linhas, mapa, totalCentavos: linhas.reduce((s, l) => s + l.centavos, 0) };
}

/** Sugestão de valor médio: média dos últimos 3 meses que tiveram valor (lista em ordem de mês). */
export function sugerirMedia(valoresPorMes: number[]): number | null {
  const ult = valoresPorMes.filter((v) => v > 0).slice(-3);
  return ult.length ? Math.round(ult.reduce((s, v) => s + v, 0) / ult.length) : null;
}
