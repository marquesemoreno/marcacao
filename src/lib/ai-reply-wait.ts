/**
 * A IA espera o paciente terminar de escrever: quem manda "oi", "quero marcar" e "urologista"
 * em sequência recebe uma resposta só, à última mensagem (generateAiReply já lê o histórico).
 * Inspirado no ZapFlow OS (server/inbound.mjs), MIT, © 2026 Matheus Mongarde — ver NOTICE.
 * Lá a espera é um temporizador em memória; aqui, depois da espera, o banco diz se veio outra.
 */

/** Tempo sem mensagem nova antes de a IA responder. Fica bem abaixo do maxDuration do webhook. */
export const AI_REPLY_WAIT_MS = 8_000;

/** latestKeyId: id no WhatsApp da última mensagem da conversa, de qualquer lado (nota interna fora). */
export function shouldAiReplyAfterWait(input: {
  keyId: string | null;
  latestKeyId: string | null | undefined;
  aiEnabled: boolean;
}): boolean {
  if (!input.aiEnabled) return false;
  return !input.keyId || input.latestKeyId === input.keyId;
}
