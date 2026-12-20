/** Textos técnicos em inglês que o Next entrega no lugar do erro da server action: em
 * produção ele esconde a mensagem original. */
const NEXT_TEXT = /^(An error occurred in the Server Components render|An unexpected response was received from the server|Server Action .* was not found)/;

/** Marca do aviso que veio do servidor num NoticeError (ver src/lib/notice.ts). */
export const NOTICE_DIGEST = "AVISO:";

/** Texto para mostrar à pessoa num catch de tela: o aviso do servidor (NoticeError), o erro
 * lançado no navegador ou, sem motivo legível, a frase da tela. */
export function errorMessage(error: unknown, fallback: string): string {
  const digest = (error as { digest?: unknown } | null)?.digest;
  if (typeof digest === "string" && digest.startsWith(NOTICE_DIGEST)) return digest.slice(NOTICE_DIGEST.length) || fallback;
  // TypeError = falha de rede do fetch ("Failed to fetch") ou bug: nunca é aviso nosso.
  if (!(error instanceof Error) || error instanceof TypeError || !error.message) return fallback;
  return NEXT_TEXT.test(error.message) ? fallback : error.message;
}
