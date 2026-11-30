/** Rascunho da consulta (escriba): o médico grava a consulta em pedaços, cada pedaço é
 * transcrito e descartado (o áudio nunca é guardado), e a IA organiza a transcrição num
 * rascunho que o médico revisa e copia para o prontuário dele. Nada do conteúdo fica no
 * banco — só o registro de uso na auditoria. Ideia do OpenScribe/Phlox (awesome-healthcare,
 * MIT); nenhum código deles é usado. Puro — servidor em src/actions/scribe.ts. */

/** Pedaço de ~3 min em opus fica bem abaixo disso; o teto é o limite de corpo da Vercel (4,5 MB). */
export const SCRIBE_CHUNK_MAX_BYTES = 4 * 1024 * 1024;
/** Duração de cada pedaço gravado no navegador. */
export const SCRIBE_CHUNK_SECONDS = 180;
/** 20 pedaços × 3 min = 1 hora de consulta. */
export const SCRIBE_MAX_CHUNKS = 20;
const MIN_CHUNK_BYTES = 1024;
const MIN_WORDS = 15;
const MAX_TRANSCRIPT_CHARS = 60_000;

export const SCRIBE_SECTIONS = [
  { key: "queixaPrincipal", label: "Queixa principal" },
  { key: "historia", label: "História da doença atual" },
  { key: "antecedentes", label: "Antecedentes, medicações e alergias citados" },
  { key: "exameFisico", label: "Exame físico relatado" },
  { key: "avaliacao", label: "Avaliação dita pelo médico" },
  { key: "conduta", label: "Conduta e plano" },
  { key: "orientacoes", label: "Orientações dadas ao paciente" },
] as const;

export type ScribeSectionKey = (typeof SCRIBE_SECTIONS)[number]["key"];
export type ScribeDraft = Record<ScribeSectionKey, string>;
export type AudioKind = "webm" | "ogg" | "mp4" | "mp3" | "wav";

function startsWith(b: Uint8Array, sig: number[], offset = 0) {
  return sig.every((v, i) => b[offset + i] === v);
}
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** Tipo do áudio pelos primeiros bytes (a extensão e o Content-Type vêm do cliente). */
export function sniffAudio(b: Uint8Array): AudioKind | null {
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return "webm";
  if (startsWith(b, ascii("OggS"))) return "ogg";
  if (startsWith(b, ascii("ftyp"), 4)) return "mp4";
  if (startsWith(b, ascii("ID3")) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "mp3";
  if (startsWith(b, ascii("RIFF")) && startsWith(b, ascii("WAVE"), 8)) return "wav";
  return null;
}

export function checkScribeChunk(input: { bytes: Uint8Array; index: number }): { ok: true; extension: AudioKind } | { ok: false; error: string } {
  if (!Number.isInteger(input.index) || input.index < 0 || input.index >= SCRIBE_MAX_CHUNKS) {
    return { ok: false, error: "A gravação passou do limite de 1 hora." };
  }
  if (input.bytes.length < MIN_CHUNK_BYTES) return { ok: false, error: "Trecho de áudio vazio." };
  if (input.bytes.length > SCRIBE_CHUNK_MAX_BYTES) return { ok: false, error: "Trecho de áudio grande demais." };
  const kind = sniffAudio(input.bytes);
  if (!kind) return { ok: false, error: "O arquivo enviado não é um áudio." };
  return { ok: true, extension: kind };
}

/** null = dá para gerar o rascunho; senão, o motivo para o médico. */
export function scribeTranscriptProblem(transcript: string): string | null {
  const text = transcript.trim();
  if (text.split(/\s+/).filter(Boolean).length < MIN_WORDS) return "A gravação ficou curta demais para um rascunho.";
  if (text.length > MAX_TRANSCRIPT_CHARS) return "A gravação ficou longa demais (mais de 1 hora).";
  return null;
}

export function buildScribeMessages(transcript: string, ctx: { specialty?: string | null } = {}) {
  const keys = SCRIBE_SECTIONS.map((s) => `"${s.key}" (${s.label})`).join(", ");
  const system = [
    "Você organiza a transcrição de uma consulta médica num rascunho de evolução para o próprio médico revisar.",
    ctx.specialty ? `Especialidade: ${ctx.specialty}.` : "",
    "Regras:",
    "- Use SOMENTE o que foi dito na transcrição. Não invente sintomas, exames, doses, diagnósticos nem condutas.",
    '- Se um campo não foi falado, devolva "" (string vazia). Não escreva "não mencionado".',
    "- Diagnóstico ou hipótese só se o médico disse em voz alta; registre como ele disse.",
    "- Doses e nomes de remédios exatamente como falados; se ficou ambíguo, escreva [conferir].",
    "- Texto curto, objetivo, em português do Brasil, terceira pessoa, sem cumprimentos.",
    "- A transcrição pode ter erros de reconhecimento e falas misturadas de médico e paciente.",
    `Responda só um JSON com as chaves: ${keys}.`,
  ]
    .filter(Boolean)
    .join("\n");
  return [
    { role: "system" as const, content: system },
    { role: "user" as const, content: `Transcrição da consulta:\n"""\n${transcript.trim()}\n"""` },
  ];
}

const EMPTY_MARKERS = /^(n[aã]o (foi )?mencionad[oa]s?|n\/?a|nenhum[a]?|-+|—)\.?$/i;

/** Lê a resposta (JSON) do modelo. Lança erro se não for JSON. */
export function parseScribeDraft(raw: string): ScribeDraft {
  const data = JSON.parse(raw) as Record<string, unknown>;
  const draft = {} as ScribeDraft;
  for (const { key } of SCRIBE_SECTIONS) {
    const v = typeof data?.[key] === "string" ? (data[key] as string).trim().slice(0, 4000) : "";
    draft[key] = EMPTY_MARKERS.test(v) ? "" : v;
  }
  return draft;
}

/** Texto para colar no prontuário: só as seções preenchidas. */
export function formatScribeDraft(draft: ScribeDraft): string {
  return SCRIBE_SECTIONS.filter((s) => draft[s.key]?.trim())
    .map((s) => `${s.label}:\n${draft[s.key].trim()}`)
    .join("\n\n");
}
