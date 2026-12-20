import { NOTICE_DIGEST } from "@/lib/error-message";

/** Aviso que a pessoa precisa ler (dado inválido, sistema da clínica fora do ar). Em produção o
 * Next esconde o texto das exceções de server action, mas preserva o `digest`: o aviso viaja nele
 * e errorMessage() mostra na tela. Só texto escrito por nós, nunca detalhe técnico. Qualquer
 * outro erro (banco, permissão) é Error comum e a tela mostra a frase genérica. */
export class NoticeError extends Error {
  digest: string;
  constructor(message: string) {
    super(message);
    this.digest = NOTICE_DIGEST + message;
  }
}

export type NoticeResult<T> = { ok: true; data: T } | { ok: false; error: string };

export async function withNotices<T>(fn: () => Promise<T>): Promise<NoticeResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof NoticeError) return { ok: false, error: e.message };
    throw e;
  }
}
