/** Mensagem que chega com horas de atraso: o número da clínica estava desconectado (ou a
 * Meta reenviou o webhook) e a fila foi descarregada de uma vez. Responder sozinho a isso
 * — boas-vindas, IA, endereço, confirmação de lembrete — soa estranho pro paciente e pode
 * agir sobre consulta que já passou. A mensagem entra no Chat normalmente, mas fica com a
 * equipe. Relatório de open-source em saúde, ponto aberto da Fase 1.5. */

export const LATE_DELIVERY_HOURS = 12;

/** Horas de atraso (arredondadas para baixo) quando passa do limite; null = chegou normal.
 * O carimbo vem em segundos (Evolution/Baileys: número, texto ou { low, high }) ou ms. */
export function lateDeliveryHours(messageTimestamp: unknown, now: Date): number | null {
  const stampMs = toMs(messageTimestamp);
  if (stampMs === null) return null;
  const hours = (now.getTime() - stampMs) / 3_600_000;
  return hours >= LATE_DELIVERY_HOURS ? Math.floor(hours) : null;
}

/** Hora a gravar na mensagem recebida que chegou atrasada (5 min+): a do envio pelo paciente,
 * senão o Chat acha a janela de 24 h aberta e a Meta recusa a resposta (131047, parada de
 * 22–23/12). undefined = chegada normal, fica a hora do servidor. */
export function delayedSentAt(messageTimestamp: unknown, now: Date): Date | undefined {
  const stampMs = toMs(messageTimestamp);
  return stampMs !== null && now.getTime() - stampMs >= 5 * 60_000 ? new Date(stampMs) : undefined;
}

function toMs(messageTimestamp: unknown): number | null {
  const raw =
    messageTimestamp && typeof messageTimestamp === "object" && "low" in messageTimestamp
      ? (messageTimestamp as { low: unknown }).low
      : messageTimestamp;
  let stampMs = Number(raw);
  if (!Number.isFinite(stampMs) || stampMs <= 0) return null;
  if (stampMs < 1e12) stampMs *= 1000;
  return stampMs;
}

/** Nota interna que aparece na conversa para a equipe. */
export function lateDeliveryNote(hours: number): string {
  const delay = hours >= 48 ? `${Math.floor(hours / 24)} dias` : `${hours} horas`;
  return `⏰ Esta mensagem chegou com ${delay} de atraso (a entrega ficou parada entre o WhatsApp e o sistema). Nenhuma resposta automática foi enviada — responda manualmente.`;
}
