/** Régua de cobrança das contas a receber: a fila do dia e a mensagem pronta. Nada sai sozinho:
 * quem cobra revisa e envia com um clique (WhatsApp do próprio celular ou e-mail). */
import { formatBRL } from "./money";
import { addDays, daysBetween } from "./open-items";

/** Dias em relação ao vencimento: lembrete 3 dias antes, depois 1, 7 e 15 dias de atraso. */
export const PASSOS_COBRANCA = [-3, 1, 7, 15] as const;

/** O passo a fazer hoje (só o mais recente que chegou; os anteriores ficam para trás) ou null.
 * Vencimento no fim de semana vale na segunda. shortcut: feriado não conta, só fim de semana. */
export function passoDevido(i: { vencimento: string; hoje: string; feitos: number[] }): { passo: number; dias: number } | null {
  const semana = new Date(`${i.vencimento}T00:00:00Z`).getUTCDay();
  const venc = addDays(i.vencimento, semana === 6 ? 2 : semana === 0 ? 1 : 0);
  const dias = daysBetween(venc, i.hoje);
  if (dias === 0) return null; // vence hoje: o lembrete já passou e ainda não atrasou
  const passo = [...PASSOS_COBRANCA].reverse().find((p) => dias >= p);
  return passo === undefined || i.feitos.includes(passo) ? null : { passo, dias };
}

export function mensagemCobranca(i: { passo: number; descricao: string; faltaCentavos: number; vencimento: string; clinica: string }): string {
  const oi = `Olá! Aqui é da ${i.clinica}.`;
  const conta = `${i.descricao}, de ${formatBRL(i.faltaCentavos)}`;
  const data = i.vencimento.split("-").reverse().join("/");
  if (i.passo < 0) return `${oi} Lembrando que ${conta}, vence em ${data}. Qualquer dúvida, é só responder.`;
  if (i.passo === PASSOS_COBRANCA[1]) return `${oi} ${conta}, venceu em ${data} e ainda não identificamos o pagamento. Pode nos dizer quando consegue pagar?`;
  return `${oi} ${conta}, venceu em ${data} e segue em aberto. Pode nos dizer quando consegue pagar? Se já pagou, desconsidere esta mensagem.`;
}

/** Link que abre o WhatsApp de quem cobra com a mensagem escrita; telefone sem DDD não dá link. */
export function linkWhatsapp(telefone: string | null, texto: string): string | null {
  let d = (telefone ?? "").replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? `https://wa.me/55${d}?text=${encodeURIComponent(texto)}` : null;
}
