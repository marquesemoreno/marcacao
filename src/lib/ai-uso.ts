/** Consumo de IA por clínica (Prioridade 3, item 15): uso do mês por função e por dia, contra o
 * limite mensal de tokens. O limite só avisa (não bloqueia a IA). Regras puras. */

export type LinhaUso = { dia: string; feature: string; chamadas: number; tokensEntrada: number; tokensSaida: number };
export type SituacaoLimite = "OK" | "PERTO" | "PASSOU";

export const ROTULO_FUNCAO: Record<string, string> = {
  atendente: "Atendente virtual",
  "atendente-encerramento": "Encerramento de conversa",
  copiloto: "Sugestões de resposta",
  "copiloto-recepcao": "Copiloto da Recepção",
  qualidade: "Qualidade da IA",
  lembrete: "Respostas aos lembretes",
  "pedido-marcacao": "Marcação fora do horário",
  "nota-fiscal": "Nota fiscal",
  documento: "Leitura de documento",
  transcricao: "Transcrição de áudio",
  "resumo-relatorio": "Resumo do relatório",
  processos: "Processos",
  prospeccao: "Prospecção",
  intencao: "Intenção da mensagem",
  escriba: "Escriba",
  "financeiro-documento": "Documento do financeiro",
  marketing: "Assistente de Marketing",
};

/** A partir de quando dá para projetar o mês pelo ritmo (antes disso, inventaria número). */
const DIA_MIN_PROJECAO = 7;
const PERTO_BP = 8_000;

const diasDoMes = (mes: string) => {
  const [y, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

export function resumoUsoMes(linhas: LinhaUso[], opts: { mes: string; hoje: string; limiteTokens: number | null }) {
  const doMes = linhas.filter((x) => x.dia.startsWith(opts.mes));
  const tok = (x: LinhaUso) => x.tokensEntrada + x.tokensSaida;
  const tokens = doMes.reduce((s, x) => s + tok(x), 0);
  const chamadas = doMes.reduce((s, x) => s + x.chamadas, 0);

  const porF = new Map<string, { tokens: number; chamadas: number }>();
  for (const x of doMes) {
    const a = porF.get(x.feature) ?? { tokens: 0, chamadas: 0 };
    a.tokens += tok(x);
    a.chamadas += x.chamadas;
    porF.set(x.feature, a);
  }
  const porFuncao = [...porF]
    .map(([feature, a]) => ({ feature, rotulo: ROTULO_FUNCAO[feature] ?? feature, ...a, pctBp: tokens > 0 ? Math.round((a.tokens / tokens) * 10_000) : 0 }))
    .sort((a, b) => b.tokens - a.tokens || b.chamadas - a.chamadas);

  const corrente = opts.hoje.startsWith(opts.mes);
  const total = diasDoMes(opts.mes);
  const ate = corrente ? Number(opts.hoje.slice(8, 10)) : total;
  const porDiaMap = new Map<string, number>();
  for (const x of doMes) porDiaMap.set(x.dia, (porDiaMap.get(x.dia) ?? 0) + tok(x));
  const porDia = Array.from({ length: ate }, (_, i) => {
    const dia = `${opts.mes}-${String(i + 1).padStart(2, "0")}`;
    return { dia, tokens: porDiaMap.get(dia) ?? 0 };
  });

  let limite: { limiteTokens: number; pctBp: number; situacao: SituacaoLimite; projecaoTokens: number | null } | null = null;
  if (opts.limiteTokens && opts.limiteTokens > 0) {
    const pctBp = Math.round((tokens / opts.limiteTokens) * 10_000);
    const situacao: SituacaoLimite = tokens > opts.limiteTokens ? "PASSOU" : pctBp >= PERTO_BP ? "PERTO" : "OK";
    const projecaoTokens = corrente && ate >= DIA_MIN_PROJECAO && ate < total ? Math.round((tokens * total) / ate) : null;
    limite = { limiteTokens: opts.limiteTokens, pctBp, situacao, projecaoTokens };
  }
  return { mes: opts.mes, tokens, chamadas, porFuncao, porDia, limite };
}
