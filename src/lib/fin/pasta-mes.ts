import { TAMANHO_MAX_DOC } from "./caixa";

/** Pasta do mês (3c): provas do fechamento (extratos, guias, folha, relatórios) guardadas por
 * competência. Só guarda: não trava lançamento nenhum. */

const EXT = /\.(pdf|jpe?g|png|webp|heic|heif|ofx|xml|csv|xlsx?|ods)$/;
const MIME_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf" };

export function arquivoPasta(f: { name: string; type: string; size: number }): { ok: true; ext: string } | { ok: false; erro: string } {
  if (f.size <= 0) return { ok: false, erro: "Arquivo vazio." };
  if (f.size > TAMANHO_MAX_DOC) return { ok: false, erro: "Arquivo maior que 15 MB." };
  const ext = EXT.exec(f.name.toLowerCase())?.[1] ?? MIME_EXT[f.type];
  if (!ext) return { ok: false, erro: "Envie PDF, imagem, OFX, XML, CSV ou planilha." };
  return { ok: true, ext: ext === "jpeg" ? "jpg" : ext };
}

export const mesValido = (m: string) => /^(20\d\d)-(0[1-9]|1[0-2])$/.test(m);

/** A tela abre no mês que se fecha: o anterior ao de hoje. */
export function mesAnterior(hoje: string): string {
  const [a, m] = hoje.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

/** Envia e apaga: o escritório, ou a gestão quando não há escritório (como na Caixa de entrada). */
export const mexeNaPasta = (papel: string, semEscritorio: boolean) => papel === "SOCIO" || papel === "ANALISTA" || (papel === "GESTOR" && semEscritorio);
