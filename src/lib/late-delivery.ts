/** Mensagem que chega com horas de atraso: o número da clínica estava desconectado (ou a
 * Meta reenviou o webhook) e a fila foi descarregada de uma vez. Responder sozinho a isso
 * — boas-vindas, IA, endereço, confirmação de lembrete — soa estranho pro paciente e pode
 * agir sobre consulta que já passou. A mensagem entra no Chat normalmente, mas fica com a
 * equipe. Relatório de open-source em saúde, ponto aberto da Fase 1.5. */

export const LATE_DELIVERY_HOURS = 12;

/** Horas de atraso (arredondadas para baixo) quando passa do limite; null = chegou normal.
 * O carimbo vem em segundos (Evolution/Baileys: número, texto ou { low, high }) ou ms. */
export function lateDeliveryHours(messageTimestamp: unknown, now: Date): number | null {
  const raw =
    messageTimestamp && typeof messageTimestamp === "object" && "low" in messageTimestamp
      ? (messageTimestamp as { low: unknown }).low
      : messageTimestamp;
  let stampMs = Number(raw);
  if (!Number.isFinite(stampMs) || stampMs <= 0) return null;
  if (stampMs < 1e12) stampMs *= 1000;
  const hours = (now.getTime() - stampMs) / 3_600_000;
  return hours >= LATE_DELIVERY_HOURS ? Math.floor(hours) : null;
}

/** Nota interna que aparece na conversa para a equipe. */
export function lateDeliveryNote(hours: number): string {
  const delay = hours >= 48 ? `${Math.floor(hours / 24)} dias` : `${hours} horas`;
  return `⏰ Esta mensagem chegou com ${delay} de atraso (o WhatsApp da clínica estava desconectado). Nenhuma resposta automática foi enviada — responda manualmente.`;
}
