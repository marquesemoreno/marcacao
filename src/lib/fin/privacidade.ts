/** Modo privacidade do Financeiro: um botão borra os valores na tela (o BPO abre o sistema na
 * frente do cliente ou numa reunião). Vale por navegador (localStorage); nada muda no servidor. */

export const CHAVE_PRIVACIDADE = "fin.privacidade";
/** Atributo no <html> que o CSS lê (globals.css: html[data-fin-privacidade="on"] .fin-area …). */
export const ATRIBUTO_PRIVACIDADE = "data-fin-privacidade";
/** O que borra: números (valores, totais) e o que a tela marcou como valor. */
export const SELETOR_VALORES = ".tabular-nums, [data-valor], .recharts-cartesian-axis-tick-value, .recharts-tooltip-wrapper, .recharts-label";

export const lerPrivacidade = (raw: string | null): boolean => raw === "1";
export const gravarPrivacidade = (ligado: boolean): string => (ligado ? "1" : "0");
