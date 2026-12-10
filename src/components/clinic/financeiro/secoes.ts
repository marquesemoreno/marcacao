/** Endereço e seções do módulo Financeiro (servidor e navegador usam). */
export const FIN_BASE = "/clinic/financeiro";

export const SECOES_FIN = ["inicio", "caixa", "pagar", "receber", "conciliacao", "fluxo", "dre", "cruzamento", "convenios", "precificacao", "balanco", "notas", "fiscal", "cadastros"] as const;
export type SecaoFin = (typeof SECOES_FIN)[number];
