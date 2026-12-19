/** Aviso que a pessoa precisa ler (dado inválido, sistema da clínica fora do ar). A server
 * action devolve como valor: em produção o Next esconde o texto das exceções. Qualquer outro
 * erro (banco, permissão) continua exceção e a tela mostra a frase genérica. */
export class NoticeError extends Error {}

export type NoticeResult<T> = { ok: true; data: T } | { ok: false; error: string };

export async function withNotices<T>(fn: () => Promise<T>): Promise<NoticeResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof NoticeError) return { ok: false, error: e.message };
    throw e;
  }
}
