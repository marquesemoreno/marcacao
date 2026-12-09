import { messagingWindowState } from "@/lib/messaging-window";

/** Modelo "retomar_conversa" da API oficial (criado na Urolaser e Santa Clara em 09/12/2026):
 * reabre a janela de 24 h quando o paciente não escreve há mais tempo e a Meta recusa texto
 * livre (erro 131047). Se mudar o texto na Meta, mude aqui também (é o que aparece no Chat). */
export const REOPEN_TEMPLATE_NAME = "retomar_conversa";

/** Texto livre pela API oficial só até 24 h da última mensagem do paciente (mesma regra
 * usada no Chat e no envio). Sem mensagem dele = fechada. */
export function whatsappWindowOpen(lastInboundAt: Date | null, now: Date = new Date()): boolean {
  return messagingWindowState(lastInboundAt, now) === "OPEN";
}

/** {{1}} do modelo: primeiro nome; sem nome de verdade, "tudo bem" ("Olá, tudo bem!"). */
export function reopenTemplateParam(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || /\d/.test(first) || first.startsWith("+")) return "tudo bem";
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

export function reopenTemplateText(param: string): string {
  return `Olá, ${param}! Aqui é da recepção. Podemos continuar o seu atendimento? É só responder esta mensagem.`;
}
