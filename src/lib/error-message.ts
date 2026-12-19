/** Textos técnicos em inglês que o Next entrega no lugar do erro da server action: em
 * produção ele esconde a mensagem original. */
const NEXT_TEXT = /^(An error occurred in the Server Components render|An unexpected response was received from the server|Server Action .* was not found)/;

/** Texto para mostrar à pessoa num catch de tela. Só vale para erro lançado no navegador;
 * motivo que vem do servidor tem que voltar como valor (ver src/lib/notice.ts). */
export function errorMessage(error: unknown, fallback: string): string {
  // TypeError = falha de rede do fetch ("Failed to fetch") ou bug: nunca é aviso nosso.
  if (!(error instanceof Error) || error instanceof TypeError || !error.message) return fallback;
  return NEXT_TEXT.test(error.message) ? fallback : error.message;
}
