import { ticketSpoken } from "@/lib/queue-ticket";

/** Painel de chamada da TV da sala de espera — funções puras (ver src/actions/tv-call.ts).
 * A tela é pública: mostra só primeiro nome + inicial; a voz fala primeiro + último nome. */

const PARTICLES = new Set(["da", "de", "do", "das", "dos", "e"]);

function words(name: string): string[] {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
}

/** "LUCAS MARQUES MORENO" → "Lucas M." */
export function tvDisplayName(name: string): string {
  const w = words(name).filter((x, i) => i === 0 || !PARTICLES.has(x.toLowerCase()));
  if (w.length === 0) return "Paciente";
  return w.length === 1 ? w[0] : `${w[0]} ${w[w.length - 1][0]}.`;
}

/** "LUCAS MARQUES MORENO" → "Lucas Moreno" (o que a voz anuncia). */
export function tvSpokenName(name: string): string {
  const w = words(name).filter((x, i) => i === 0 || !PARTICLES.has(x.toLowerCase()));
  if (w.length === 0) return "Paciente";
  return w.length === 1 ? w[0] : `${w[0]} ${w[w.length - 1]}`;
}

/** Frase da chamada. "Sala"/"recepção" pedem "à"; consultório etc., "ao". */
export function tvSpokenText(call: { spokenName: string; room: string | null; ticketCode?: string | null }): string {
  const room = call.room?.trim();
  const where = !room ? "à recepção" : /^(sala|recepç|recepc)/i.test(room) ? `à ${room}` : `ao ${room}`;
  const who = call.ticketCode ? ticketSpoken(call.ticketCode) : `Paciente ${call.spokenName}`;
  return `${who}, favor dirigir-se ${where}.`;
}

/** Chave do médico pra sala fixa: o nome vem livre da ponte (caixa/acentos variam). */
export function doctorKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Sala da chamada: a escolhida na hora > a fixa do médico > nenhuma (vai pra recepção). */
export function resolveRoom(rooms: Map<string, string>, doctor: string | null, override: string | null): string | null {
  const o = override?.trim();
  if (o) return o;
  if (!doctor) return null;
  return rooms.get(doctorKey(doctor)) ?? null;
}

/** Histórico do rodapé: mais recente primeiro, sem repetir, no máximo `max`. */
export function pushCallHistory<T extends { id: string }>(list: T[], call: T, max = 5): T[] {
  return [call, ...list.filter((c) => c.id !== call.id)].slice(0, max);
}

/** Só anuncia chamada recente: depois de uma queda de internet, quem já foi atendido não é chamado
 * de novo. Compara com a hora do servidor, porque o relógio de TV Box costuma estar errado. */
export const TV_CALL_FRESH_MS = 2 * 60_000;
export function isFreshCall(call: { calledAt: string }, serverNow: string): boolean {
  return Date.parse(serverNow) - Date.parse(call.calledAt) <= TV_CALL_FRESH_MS;
}

/** Chamadas que entram caladas no histórico, na ordem do horário (mais recente primeiro). */
export function mergeCallHistory<T extends { id: string; calledAt: string }>(list: T[], calls: T[], max = 5): T[] {
  const known = new Set(list.map((c) => c.id));
  return [...list, ...calls.filter((c) => !known.has(c.id))].sort((a, b) => Date.parse(b.calledAt) - Date.parse(a.calledAt)).slice(0, max);
}

/** Próxima conferência: 20 s com tudo certo; em falha 5, 10, 20, 40 e no máximo 60 s. */
export function tvSyncDelayMs(failures: number): number {
  return failures === 0 ? 20_000 : Math.min(60_000, 5_000 * 2 ** (failures - 1));
}

// ── Recado instantâneo (aparece na hora em todas as TVs da clínica) ─────────────
export const TV_ALERT_MAX_CHARS = 140;
export const TV_ALERT_MINUTES = [1, 5, 15, 60];
export type TvAlert = { id: string; text: string; remainingMs: number };

/** Recado ainda no ar, ou null se o tempo acabou. */
export function activeTvAlert(row: { id: string; source: string; durationSec: number; createdAt: Date } | null, now: Date): TvAlert | null {
  if (!row) return null;
  const remainingMs = row.createdAt.getTime() + row.durationSec * 1000 - now.getTime();
  return remainingMs > 0 ? { id: row.id, text: row.source, remainingMs } : null;
}

/** Resposta de /api/tv/<token>/state. */
export type TvState = { clinicName: string; topic: string | null; calls: TvCall[]; alert: TvAlert | null; now: string };

/** O que a TV recebe ao buscar a chamada. */
export type TvCall = {
  id: string;
  displayName: string;
  spokenName: string;
  doctor: string | null;
  room: string | null;
  calledAt: string;
  attempt: number;
  /** Chamada de senha do totem (ex.: "N012"); a TV mostra a senha em destaque. */
  ticketCode?: string | null;
};

/** Token da prévia (/tv/previa): só vale com login da clínica; mais curto que os tokens reais,
 * então nunca colide com um link de TV. */
export const TV_PREVIEW_TOKEN = "previa";
