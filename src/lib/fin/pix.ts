/** Pix "copia e cola" (BR Code estático do Banco Central) das contas a receber. Só gera o código:
 * não fala com banco e não sabe se foi pago. Escrito do zero, inspirado no
 * server/pix.mjs do ZapFlow (MIT, ver NOTICE). */
import { isValidCpf } from "@/lib/cpf";
import { validarCnpj } from "./cadastros";

const campo = (id: string, v: string) => `${id}${String(v.length).padStart(2, "0")}${v}`;

const ascii = (s: string, max: number) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9 .\-]/g, "").trim().slice(0, max).trim();

/** CRC16-CCITT (0x1021, início 0xFFFF), exigido no fim do código. */
function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** `chave` já normalizada (lerChavePix). `centavos` null = quem paga digita o valor. */
export function codigoPix(i: { chave: string; nome: string; cidade: string; centavos: number | null; txid: string }): string {
  const valor = i.centavos === null ? "" : campo("54", `${Math.floor(i.centavos / 100)}.${String(i.centavos % 100).padStart(2, "0")}`);
  const txid = i.txid === "***" ? i.txid : i.txid.replace(/[^a-zA-Z0-9]/g, "").slice(0, 25) || "***";
  const corpo =
    campo("00", "01") +
    campo("26", campo("00", "br.gov.bcb.pix") + campo("01", i.chave)) +
    campo("52", "0000") +
    campo("53", "986") +
    valor +
    campo("58", "BR") +
    campo("59", ascii(i.nome, 25) || "RECEBEDOR") +
    campo("60", ascii(i.cidade, 15) || "BRASIL") +
    campo("62", campo("05", txid)) +
    "6304";
  return corpo + crc16(corpo);
}

/** Chave no formato do Banco Central. CPF não entra: apareceria na mensagem mandada a quem paga. */
export function lerChavePix(entrada: string): { ok: true; chave: string } | { ok: false; error: string } {
  const s = entrada.trim();
  const CPF = "CPF não é aceito, porque apareceria na mensagem. Use CNPJ, celular, e-mail ou chave aleatória.";
  if (s.includes("@")) {
    const e = s.toLowerCase();
    return e.length <= 77 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? { ok: true, chave: e } : { ok: false, error: "E-mail inválido." };
  }
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s)) return { ok: true, chave: s.toLowerCase() };
  const doc = s.toUpperCase().replace(/[.\-/\s]/g, "");
  if (doc.length === 14 && validarCnpj(doc)) return { ok: true, chave: doc };
  let d = s.replace(/\D/g, "");
  const comoTelefone = /[+()]/.test(s);
  if (/^[\d\s+().-]+$/.test(s)) {
    if (d.length === 13 && d.startsWith("55")) d = d.slice(2);
    else if (d.length === 11 && !comoTelefone && isValidCpf(d)) {
      const ambiguo = /^[1-9]{2}9/.test(d) && !/^\d{3}\./.test(s);
      return { ok: false, error: ambiguo ? "Este número também é um CPF válido. Se for celular, escreva com (DDD)." : CPF };
    }
    if (/^[1-9]{2}9\d{8}$/.test(d)) return { ok: true, chave: `+55${d}` };
  }
  return { ok: false, error: "Chave inválida: use CNPJ, celular com DDD, e-mail ou chave aleatória." };
}

export type RecebedorPix = { chave: string; nome: string; cidade: string };

/** Recebedor a partir da empresa; null sem chave cadastrada. */
export const recebedorPix = (e: { pixChave: string | null; pixNome: string | null; nome: string; clinic: { city: string } | null } | null): RecebedorPix | null =>
  e?.pixChave ? { chave: e.pixChave, nome: e.pixNome ?? e.nome, cidade: e.clinic?.city ?? "" } : null;

/** Código com o que falta receber (sem juros nem multa); null sem chave ou fora de aberto. O txid é
 * o id da conta, que não diz nada de quem paga. */
export function pixDaConta(i: { etapa: string; faltaCentavos: number; tituloId: string; recebedor: RecebedorPix | null }): string | null {
  if (!i.recebedor || i.etapa !== "APROVADO" || i.faltaCentavos <= 0) return null;
  return codigoPix({ ...i.recebedor, centavos: i.faltaCentavos, txid: i.tituloId });
}
