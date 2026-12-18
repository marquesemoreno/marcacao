/** Resposta automática por palavra-chave (ChatAutomation), sempre de uma clínica só.
 * Inspirado na ordem de respostas do inbound.mjs do ZapFlow OS (MIT © 2026 Matheus Mongarde):
 * não responde por cima do atendente e não repete o mesmo aviso ao mesmo paciente. */

/** Janela em que a mesma resposta não sai de novo para a mesma conversa. */
export const CHAT_AUTOMATION_COOLDOWN_MS = 12 * 60 * 60 * 1000;

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const words = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);

export function pickChatAutomation<A extends { keyword: string; responseText: string }>(input: {
  text: string;
  automations: A[];
  /** Conversa já tem atendente: quem responde é a pessoa. */
  assigned: boolean;
  /** Textos enviados a esta conversa dentro de CHAT_AUTOMATION_COOLDOWN_MS. */
  recentOutbound: string[];
}): A | null {
  if (input.assigned || !input.text.trim()) return null;
  const msg = ` ${words(input.text).join(" ")} `;
  const hit = input.automations.find((a) => {
    const kw = words(a.keyword).join(" ");
    return kw.length > 0 && msg.includes(` ${kw} `);
  });
  if (!hit || input.recentOutbound.includes(hit.responseText)) return null;
  return hit;
}
