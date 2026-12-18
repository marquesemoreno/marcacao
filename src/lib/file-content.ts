/** Confere o arquivo pelo CONTEÚDO (primeiros bytes), não só pelo tipo que o navegador ou o
 * WhatsApp declararam. Relatório de open-source em saúde, Fase 1.4: o HCW@Home passa anexo por
 * file-type + ClamAV; ClamAV não roda na Vercel, mas a conferência de conteúdo roda.
 * Funções puras — o upload fica em whatsapp-media.ts. */

const DOWNLOAD = "application/octet-stream";

/** Tipos que o navegador executa ou renderiza como página: nunca guardar com esse tipo. */
const RISKY_DECLARED = /^(text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/xml|application\/xml|text\/javascript|application\/javascript|application\/x-msdownload)$/;
/** Conteúdo perigoso, venha com o tipo que vier. */
const DANGEROUS_SNIFF = new Set(["text/markup", "application/x-msdownload"]);
const AUDIO_VIDEO_SNIFF = new Set(["video/webm", "audio/ogg", "video/mp4", "audio/mpeg", "audio/wav", "audio/amr"]);

const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));
const startsWith = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);

const baseType = (mime: string) => mime.split(";")[0].trim().toLowerCase();

/** Tipo real pelo conteúdo; "text/markup" = HTML/SVG/XML. null = não reconhecido. */
export function sniffFileType(b: Uint8Array): string | null {
  if (b.length < 3) return null;
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (ascii(b, 0, 4) === "GIF8") return "image/gif";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "image/webp";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WAVE") return "audio/wav";
  if (ascii(b, 0, 5) === "%PDF-") return "application/pdf";
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04])) return "application/zip";
  if (startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return "application/x-ole-storage";
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm";
  if (ascii(b, 0, 4) === "OggS") return "audio/ogg";
  if (ascii(b, 4, 4) === "ftyp") return "video/mp4";
  if (ascii(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  if (ascii(b, 0, 5) === "#!AMR") return "audio/amr";
  if (ascii(b, 0, 2) === "MZ" || startsWith(b, [0x7f, 0x45, 0x4c, 0x46])) return "application/x-msdownload";
  // HTML/SVG/XML: primeiro caractere visível (depois de BOM e espaços) é "<".
  let i = startsWith(b, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  while (i < b.length && i < 512 && (b[i] === 0x20 || b[i] === 0x09 || b[i] === 0x0a || b[i] === 0x0d)) i++;
  if (b[i] === 0x3c) return "text/markup";
  return null;
}

export type FileContentCheck = { ok: true; contentType: string } | { ok: false; error: string };

const MISMATCH = "O arquivo não parece ser do tipo indicado (o conteúdo não bate com a extensão). Gere o arquivo de novo e tente outra vez.";
const BLOCKED = "Esse tipo de arquivo não pode ser enviado (página da web, script ou programa).";

/** Arquivo que a EQUIPE envia (Chat, Disparos, feedback): recusa quando o conteúdo não é o que
 * o tipo diz. Devolve o tipo para guardar (o real, quando a imagem veio com extensão trocada). */
export function checkFileContent(declaredMime: string, b: Uint8Array): FileContentCheck {
  const declared = baseType(declaredMime);
  const real = sniffFileType(b);
  if (RISKY_DECLARED.test(declared) || (real && DANGEROUS_SNIFF.has(real))) return { ok: false, error: BLOCKED };
  if (declared.startsWith("image/")) {
    return real?.startsWith("image/") ? { ok: true, contentType: real } : { ok: false, error: MISMATCH };
  }
  if (declared === "application/pdf") return real === "application/pdf" ? { ok: true, contentType: declared } : { ok: false, error: MISMATCH };
  if (declared.includes("openxmlformats")) return real === "application/zip" ? { ok: true, contentType: declared } : { ok: false, error: MISMATCH };
  if (/^application\/(msword|vnd\.ms-excel|vnd\.ms-powerpoint)$/.test(declared)) {
    return real === "application/x-ole-storage" ? { ok: true, contentType: declared } : { ok: false, error: MISMATCH };
  }
  if (declared.startsWith("audio/") || declared.startsWith("video/")) {
    return real && AUDIO_VIDEO_SNIFF.has(real) ? { ok: true, contentType: declared } : { ok: false, error: MISMATCH };
  }
  return { ok: true, contentType: declared || DOWNLOAD };
}

/** Arquivo que CHEGA do paciente (WhatsApp/Instagram): nunca recusa — a mensagem precisa
 * aparecer —, mas o que o navegador executaria (HTML, SVG, programa) é guardado como download. */
export function storedContentType(declaredMime: string, b: Uint8Array): string {
  const declared = baseType(declaredMime);
  const real = sniffFileType(b);
  if (!declared || RISKY_DECLARED.test(declared) || (real && DANGEROUS_SNIFF.has(real))) return DOWNLOAD;
  return declared;
}

/** Teto do que se baixa de mídia recebida (exame, foto, áudio): o WhatsApp aceita documento
 * de até 100 MB, mas a função da Vercel guarda tudo em memória. */
export const MAX_INCOMING_MEDIA_BYTES = 32 * 1024 * 1024;

/** Lê o corpo da resposta parando assim que passa de `maxBytes` (confere o Content-Length
 * antes e conta os bytes de verdade durante). Ideia do midia-recebida.mjs do ZapFlow OS
 * (MIT © 2026 Matheus Mongarde). */
export async function readLimited(res: Response, maxBytes: number): Promise<Uint8Array> {
  const tooBig = () => new Error(`Arquivo maior que o limite de ${Math.round(maxBytes / 1024 / 1024)} MB`);
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw tooBig();
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooBig();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}
