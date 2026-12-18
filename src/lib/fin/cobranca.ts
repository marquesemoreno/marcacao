/** Régua de cobrança das contas a receber: a fila do dia e a mensagem pronta. Nada sai sozinho:
 * quem cobra revisa e envia com um clique (WhatsApp do próprio celular ou e-mail). */
import { formatBRL } from "./money";
import { addDays, daysBetween } from "./open-items";

/** Dias em relação ao vencimento: lembrete 3 dias antes, depois 1, 7 e 15 dias de atraso. */
export const PASSOS_COBRANCA = [-3, 1, 7, 15] as const;

/** Quem cobra (e troca a chave Pix): o escritório; a gestão só quando não há escritório. */
export const podeCobrar = (ctx: { papel: string; escritorioId: string | null }) => ctx.papel === "SOCIO" || ctx.papel === "ANALISTA" || (ctx.papel === "GESTOR" && !ctx.escritorioId);
export const NAO_COBRA = "A cobrança desta empresa é feita pelo escritório.";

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

/** O passo de hoje de uma conta a receber, com a mensagem e os canais; null fora da fila
 * (não está em aberto, recebida toda, sem vencimento ou passo já feito). O Pix vai sozinho na
 * última linha, para copiar inteiro. */
export function devidoDaConta(i: { etapa: string; faltaCentavos: number; vencimento: string | null; descricao: string; telefone: string | null; email: string | null; feitos: number[]; clinica: string; hoje: string; pix?: string | null }) {
  const d = i.etapa === "APROVADO" && i.faltaCentavos > 0 && i.vencimento ? passoDevido({ vencimento: i.vencimento, hoje: i.hoje, feitos: i.feitos }) : null;
  if (!d || !i.vencimento) return null;
  const texto = mensagemCobranca({ passo: d.passo, descricao: i.descricao, faltaCentavos: i.faltaCentavos, vencimento: i.vencimento, clinica: i.clinica });
  const mensagem = i.pix ? `${texto}\n\nPix copia e cola:\n${i.pix}` : texto;
  return { ...d, mensagem, whatsapp: linkWhatsapp(i.telefone, mensagem), email: i.email };
}

/** Link que abre o WhatsApp de quem cobra com a mensagem escrita; telefone sem DDD não dá link. */
export function linkWhatsapp(telefone: string | null, texto: string): string | null {
  let d = (telefone ?? "").replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? `https://wa.me/55${d}?text=${encodeURIComponent(texto)}` : null;
}

const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** E-mail do passo: a mesma mensagem do WhatsApp, assinada com o nome e o contato da clínica
 * (o endereço de envio não é lido por ninguém). */
export function emailCobranca(i: { passo: number; descricao: string; mensagem: string; clinica: string; contato: string | null }) {
  const assinatura = [i.clinica, i.contato].filter(Boolean).join(" · ");
  return {
    subject: `${i.passo < 0 ? "Lembrete de vencimento" : "Conta em aberto"}: ${i.descricao}`,
    text: `${i.mensagem}\n\n${assinatura}`,
    html: `<p>${escapar(i.mensagem).replace(/\n/g, "<br>")}</p><p style="color:#64748b;font-size:13px">${escapar(assinatura)}</p>`,
  };
}

/** "Nome da clínica" <endereço do BROADCAST_EMAIL_FROM>; null sem endereço configurado. */
export function remetenteCobranca(from: string, clinica: string): string | null {
  const endereco = /<([^>]+)>/.exec(from)?.[1] ?? from.trim();
  return endereco ? `"${clinica.replace(/["<>]/g, "")}" <${endereco}>` : null;
}
