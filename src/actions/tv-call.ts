"use server";

import { NoticeError } from "@/lib/notice";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireClinicPermission } from "@/lib/session";
import { notifyTvCall, tvTopicFor } from "@/lib/realtime-server";
import { createMemoryRateLimit } from "@/lib/memory-rate-limit";
import { clinicSlug, parsePairCode } from "@/lib/tv-pair-code";
import { approveTvPairing } from "@/lib/tv-pairing";
import { createPatientCall, issueTvDisplay, recentCalls, recoverDisplayRaw, resolveTvDisplay } from "@/lib/tv-call-server";
import { activeTvAlert, doctorKey, TV_ALERT_MAX_CHARS, TV_ALERT_MINUTES, TV_PREVIEW_TOKEN, type TvAlert, type TvCall, type TvState } from "@/lib/tv-call";
import { getBaseUrl } from "@/lib/format";
import { getSupabaseServerClient, WHATSAPP_MEDIA_BUCKET } from "@/lib/supabase-server";
import { checkTvLogoUpload, checkTvUpload, parseSpotifyUrl, parseYoutubeUrl, youtubeOembedUrl, TV_LOGO_KIND, TV_MEDIA_KINDS, type TvMediaKind } from "@/lib/tv-media";
import { unstable_cache } from "next/cache";
import { buildTickerItems, normalizeNotices, parseRssTitles, TICKER_NEWS_FEED, type TickerItem } from "@/lib/tv-ticker";
import { parseTvBackground, TV_BACKGROUND_KIND, type TvBackground } from "@/lib/tv-background";

/** Recepção/gestão chama um paciente na TV (o status "Em atendimento" é marcado à parte,
 * pelo setAgendaStatus de sempre). */
export async function callPatientOnTv(input: {
  source: "BRIDGE" | "LOCAL";
  externalId: string;
  patientName: string;
  doctor: string | null;
  room?: string | null;
}): Promise<TvCall> {
  const { clinicId, userId } = await requireClinicPermission("chamar");
  return createPatientCall(clinicId, userId, input);
}

/** Salas fixas + TVs da clínica (tela Configurações › TV da sala de espera). */
export async function getTvSettings() {
  const { clinicId } = await requireClinicPermission("tv");
  const [clinic, rooms, displays] = await Promise.all([
    prisma.clinic.findUnique({ where: { id: clinicId }, select: { name: true, tradeName: true } }),
    prisma.doctorRoom.findMany({ where: { clinicId }, orderBy: { doctor: "asc" } }),
    prisma.tvDisplay.findMany({ where: { clinicId, revokedAt: null }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    pairUrl: `${getBaseUrl()}/tv/${clinicSlug(clinic?.tradeName || clinic?.name || "") || "parear"}`,
    rooms: rooms.map((r) => ({ doctor: r.doctor, room: r.room })),
    displays: displays.map((d) => ({ id: d.id, name: d.name, kind: d.kind, lastSeenAt: d.lastSeenAt?.toISOString() ?? null, fixed: !!recoverDisplayRaw(d) })),
  };
}

export async function saveDoctorRoom(input: { doctor: string; room: string }) {
  const { clinicId } = await requireClinicPermission("tv");
  const doctor = input.doctor.trim();
  const room = input.room.trim().slice(0, 40);
  if (!doctor) throw new NoticeError("Escolha o médico.");
  const key = doctorKey(doctor);
  if (!room) {
    await prisma.doctorRoom.deleteMany({ where: { clinicId, doctorKey: key } });
  } else {
    await prisma.doctorRoom.upsert({
      where: { clinicId_doctorKey: { clinicId, doctorKey: key } },
      update: { room, doctor },
      create: { clinicId, doctorKey: key, doctor, room },
    });
  }
  revalidatePath("/clinic/tv");
  return { success: true as const };
}

/** Gera o link da TV, totem ou QR (dá pra copiar de novo depois pelo getDisplayUrl). */
export async function createTvLink(name: string, kind: "TV" | "TOTEM" | "QR" = "TV"): Promise<{ id: string; url: string }> {
  const { clinicId } = await requireClinicPermission("tv");
  const k = kind === "TOTEM" || kind === "QR" ? kind : "TV";
  const { id, raw } = await issueTvDisplay(clinicId, name, k);
  revalidatePath("/clinic/tv");
  return { id, url: displayUrl(k, raw) };
}

// São 1 milhão de códigos: 20 tentativas por 10 min não chegam a lugar nenhum.
const pairAttempts = createMemoryRateLimit(20, 10 * 60_000);

/** Liga a TV que está mostrando este código em /tv/parear (app ou navegador da TV). */
export async function pairTv(input: { code: string; name: string }): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }> {
  const { clinicId } = await requireClinicPermission("tv");
  const code = parsePairCode(String(input.code ?? ""));
  if (!code) return { ok: false, error: "O código tem 6 números." };
  if (pairAttempts.limited(clinicId)) return { ok: false, error: "Muitas tentativas. Espere 10 minutos." };
  const name = String(input.name ?? "").trim().slice(0, 60) || "TV da recepção";
  const tv = await approveTvPairing(clinicId, code, name);
  if (!tv) return { ok: false, error: "Código não encontrado. Confira os números na TV: ele muda a cada 10 minutos." };
  revalidatePath("/clinic/tv");
  return { ok: true, id: tv.id, name };
}

function displayUrl(kind: string, raw: string) {
  return `${getBaseUrl()}/${kind === "TOTEM" ? "totem" : kind === "QR" ? "chegada" : "tv"}/${raw}`;
}

export async function revokeTvLink(id: string) {
  const { clinicId } = await requireClinicPermission("tv");
  await prisma.tvDisplay.updateMany({ where: { id, clinicId, revokedAt: null }, data: { revokedAt: new Date() } });
  revalidatePath("/clinic/tv");
  return { success: true as const };
}

/** Link de uma tela já gerada, sem trocá-lo (a TV ligada e os cartazes continuam valendo). */
export async function getDisplayUrl(id: string): Promise<{ url: string }> {
  const { clinicId } = await requireClinicPermission("tv");
  const row = await prisma.tvDisplay.findFirst({ where: { id, clinicId, revokedAt: null } });
  const raw = row && recoverDisplayRaw(row);
  if (!row || !raw) throw new NoticeError("Este link foi gerado antes de 15/12 e não dá pra mostrar de novo. Use “Novo link” uma vez; depois ele fica fixo.");
  return { url: displayUrl(row.kind, raw) };
}

/** Link perdido: desliga o antigo e gera outro com o mesmo nome e tipo. */
export async function rotateTvLink(id: string): Promise<{ id: string; url: string }> {
  const { clinicId } = await requireClinicPermission("tv");
  const old = await prisma.tvDisplay.findFirst({ where: { id, clinicId, revokedAt: null } });
  if (!old) throw new NoticeError("Link não encontrado — recarregue a página.");
  await prisma.tvDisplay.update({ where: { id }, data: { revokedAt: new Date() } });
  return createTvLink(old.name, old.kind === "TOTEM" || old.kind === "QR" ? old.kind : "TV");
}

/** Salas fixas pra quem chama (recepção/médico) mostrar a sugestão e trocar na hora. */
export async function getDoctorRooms(): Promise<{ doctor: string; room: string }[]> {
  const { clinicId } = await requireClinicPermission("chamar");
  const rows = await prisma.doctorRoom.findMany({ where: { clinicId }, select: { doctor: true, room: true } });
  return rows;
}

// ── Lado da TV (sem login, só o token do link) ──────────────────────────────────

/** Clínica da TV pelo token do link, ou pela sessão quando é a prévia (/tv/previa). */
async function tvForToken(token: string): Promise<{ clinicId: string; preview: boolean } | null> {
  if (token === TV_PREVIEW_TOKEN) {
    const ctx = await requireClinicPermission("tv").catch(() => null);
    return ctx ? { clinicId: ctx.clinicId, preview: true } : null;
  }
  const tv = await resolveTvDisplay(token);
  return tv && tv.kind === "TV" ? { clinicId: tv.clinicId, preview: false } : null;
}

export async function getTvState(token: string): Promise<TvState | null> {
  const tv = await tvForToken(token);
  if (!tv) return null;
  const [clinic, alert, calls] = await Promise.all([
    prisma.clinic.findUnique({ where: { id: tv.clinicId }, select: { name: true, tradeName: true } }),
    currentAlert(tv.clinicId),
    tv.preview ? [] : recentCalls(tv.clinicId),
  ]);
  const name = clinic?.tradeName || clinic?.name || "";
  const now = new Date().toISOString();
  // Prévia: sem chamadas reais nem canal ao vivo (não fala nomes de pacientes no computador da recepção).
  if (tv.preview) return { clinicName: name, topic: null, calls, alert, now };
  return { clinicName: name, topic: tvTopicFor(tv.clinicId), calls, alert, now };
}

/** Lado da TV: logo da clínica (só ao abrir a página — a TV recarrega às 4 h; 12 h cobre o dia). */
export async function getTvLogo(token: string): Promise<string | null> {
  const tv = await tvForToken(token);
  if (!tv) return null;
  return tvLogoUrl(tv.clinicId, 12);
}

// ── Logo da clínica no topo da TV ───────────────────────────────────────────────

async function tvLogoUrl(clinicId: string, signHours: number): Promise<string | null> {
  const row = await prisma.tvMediaItem.findFirst({ where: { clinicId, kind: TV_LOGO_KIND } });
  if (!row) return null;
  const { data } = (await getSupabaseServerClient()?.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUrl(row.source, signHours * 3600)) ?? {};
  return data?.signedUrl ?? null;
}

export async function getTvLogoSetting(): Promise<string | null> {
  const { clinicId } = await requireClinicPermission("tv");
  return tvLogoUrl(clinicId, 1);
}

/** 1º passo: URL assinada pro navegador subir a logo direto ao Storage. */
export async function startTvLogoUpload(file: { type: string; size: number }): Promise<{ path: string; token: string }> {
  const { clinicId } = await requireClinicPermission("tv");
  const check = checkTvLogoUpload(file);
  if (!check.ok) throw new NoticeError(check.error);
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new NoticeError("Armazenamento não configurado.");
  const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") ?? "png";
  const path = `tv/${clinicId}/logo-${Date.now()}.${ext}`;
  const { data, error } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new NoticeError("Não deu pra preparar o envio. Tente de novo.");
  return { path, token: data.token };
}

/** 2º passo: troca a logo (apaga o arquivo antigo). path = null remove a logo. */
export async function saveTvLogo(path: string | null): Promise<{ url: string | null }> {
  const { clinicId } = await requireClinicPermission("tv");
  if (path !== null && (!path.startsWith(`tv/${clinicId}/logo-`) || path.includes(".."))) throw new NoticeError("Arquivo inválido.");
  const old = await prisma.tvMediaItem.findMany({ where: { clinicId, kind: TV_LOGO_KIND } });
  await prisma.$transaction([
    prisma.tvMediaItem.deleteMany({ where: { clinicId, kind: TV_LOGO_KIND } }),
    ...(path ? [prisma.tvMediaItem.create({ data: { clinicId, kind: TV_LOGO_KIND, source: path, title: "Logo da clínica", position: 0 } })] : []),
  ]);
  const stale = old.map((o) => o.source).filter((s) => s !== path);
  if (stale.length) await getSupabaseServerClient()?.storage.from(WHATSAPP_MEDIA_BUCKET).remove(stale);
  revalidatePath("/clinic/tv");
  return { url: path ? await tvLogoUrl(clinicId, 1) : null };
}

// ── Recado instantâneo ──────────────────────────────────────────────────────────

const ALERT_KIND = "TV_ALERT";

async function currentAlert(clinicId: string): Promise<TvAlert | null> {
  return activeTvAlert(await prisma.tvMediaItem.findFirst({ where: { clinicId, kind: ALERT_KIND }, orderBy: { createdAt: "desc" } }), new Date());
}

export async function getTvAlertSetting(): Promise<TvAlert | null> {
  const { clinicId } = await requireClinicPermission("tv");
  return currentAlert(clinicId);
}

/** Mostra o recado em todas as TVs da clínica; um novo substitui o anterior. */
export async function showTvAlert(input: { text: string; minutes: number }): Promise<{ ok: true; alert: TvAlert } | { ok: false; error: string }> {
  const { clinicId } = await requireClinicPermission("tv");
  const text = String(input.text ?? "").replace(/\s+/g, " ").trim();
  if (!text) return { ok: false, error: "Escreva o recado." };
  if (text.length > TV_ALERT_MAX_CHARS) return { ok: false, error: `O recado passa de ${TV_ALERT_MAX_CHARS} caracteres.` };
  if (!TV_ALERT_MINUTES.includes(input.minutes)) return { ok: false, error: "Escolha por quanto tempo mostrar." };
  const [, row] = await prisma.$transaction([
    prisma.tvMediaItem.deleteMany({ where: { clinicId, kind: ALERT_KIND } }),
    prisma.tvMediaItem.create({ data: { clinicId, kind: ALERT_KIND, source: text, title: "Recado na TV", durationSec: input.minutes * 60 } }),
  ]);
  await notifyTvCall(clinicId, row.id, "notice");
  return { ok: true, alert: { id: row.id, text, remainingMs: input.minutes * 60_000 } };
}

export async function clearTvAlert() {
  const { clinicId } = await requireClinicPermission("tv");
  await prisma.tvMediaItem.deleteMany({ where: { clinicId, kind: ALERT_KIND } });
  await notifyTvCall(clinicId, "", "notice");
  return { success: true as const };
}

// ── Mídia da TV (vídeos, propaganda, música) ────────────────────────────────────

export type TvMediaView = { id: string; kind: TvMediaKind; title: string; source: string; durationSec: number; active: boolean; url: string | null };

async function mediaView(rows: { id: string; kind: string; title: string; source: string; durationSec: number; active: boolean }[], signHours: number): Promise<TvMediaView[]> {
  const supabase = getSupabaseServerClient();
  return Promise.all(
    rows.map(async (r) => {
      let url: string | null = null;
      if (r.kind === "YOUTUBE" || r.kind === "SPOTIFY") url = r.source;
      else if (supabase) {
        const { data } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUrl(r.source, signHours * 3600);
        url = data?.signedUrl ?? null;
      }
      return { id: r.id, kind: r.kind as TvMediaKind, title: r.title, source: r.source, durationSec: r.durationSec, active: r.active, url };
    }),
  );
}

export async function listTvMedia(): Promise<TvMediaView[]> {
  const { clinicId } = await requireClinicPermission("tv");
  const rows = await prisma.tvMediaItem.findMany({ where: { clinicId, kind: { in: TV_MEDIA_KINDS } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  return mediaView(rows, 1);
}

/** Link do YouTube ou Spotify. */
export async function addTvMediaLink(input: { kind: "YOUTUBE" | "SPOTIFY"; url: string; title?: string }) {
  const { clinicId } = await requireClinicPermission("tv");
  let source: string;
  let title = input.title?.trim();
  if (input.kind === "YOUTUBE") {
    const yt = parseYoutubeUrl(input.url);
    if (!yt) throw new NoticeError("Link do YouTube inválido. (Globoplay e outros streamings não permitem exibição em outro site.)");
    // Sem nome digitado, usa o título do próprio YouTube pra diferenciar os vídeos na lista.
    if (!title) title = await fetchYoutubeTitle(youtubeOembedUrl(yt));
    source = `https://www.youtube.com/watch?${yt.videoId ? `v=${yt.videoId}` : ""}${yt.videoId && yt.playlistId ? "&" : ""}${yt.playlistId ? `list=${yt.playlistId}` : ""}`;
  } else {
    const sp = parseSpotifyUrl(input.url);
    if (!sp) throw new NoticeError("Link do Spotify inválido. Use o link de uma playlist, álbum ou faixa.");
    source = sp;
    // Uma música de fundo por vez.
    await prisma.tvMediaItem.deleteMany({ where: { clinicId, kind: "SPOTIFY" } });
  }
  const last = await prisma.tvMediaItem.aggregate({ where: { clinicId }, _max: { position: true } });
  await prisma.tvMediaItem.create({
    data: { clinicId, kind: input.kind, source, title: (title || (input.kind === "YOUTUBE" ? "Vídeo do YouTube" : "Música (Spotify)")).slice(0, 80), position: (last._max.position ?? 0) + 1 },
  });
  revalidatePath("/clinic/tv");
  return { success: true as const };
}

async function fetchYoutubeTitle(oembed: string): Promise<string | undefined> {
  try {
    const res = await fetch(oembed, { signal: AbortSignal.timeout(4000), cache: "no-store" });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { title?: unknown };
    return typeof data.title === "string" ? data.title.trim() || undefined : undefined;
  } catch {
    return undefined;
  }
}

/** 1º passo do upload: URL assinada pro navegador subir direto ao Storage (vídeo grande não
 * passa pelo limite de 20 MB das server actions). */
export async function startTvMediaUpload(file: { name: string; type: string; size: number }): Promise<{ path: string; token: string; kind: "VIDEO" | "IMAGE" }> {
  const { clinicId } = await requireClinicPermission("tv");
  const check = checkTvUpload(file);
  if (!check.ok) throw new NoticeError(check.error);
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new NoticeError("Armazenamento não configurado.");
  const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") ?? "bin";
  const path = `tv/${clinicId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { data, error } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new NoticeError("Não deu pra preparar o envio. Tente de novo.");
  return { path, token: data.token, kind: check.kind };
}

/** 2º passo: registra o arquivo já enviado. */
export async function finishTvMediaUpload(input: { path: string; kind: "VIDEO" | "IMAGE"; title: string; durationSec?: number }) {
  const { clinicId } = await requireClinicPermission("tv");
  if (!input.path.startsWith(`tv/${clinicId}/`) || input.path.includes("..")) throw new NoticeError("Arquivo inválido.");
  const last = await prisma.tvMediaItem.aggregate({ where: { clinicId }, _max: { position: true } });
  await prisma.tvMediaItem.create({
    data: {
      clinicId,
      kind: input.kind,
      source: input.path,
      title: input.title.trim().slice(0, 80) || (input.kind === "VIDEO" ? "Vídeo" : "Imagem"),
      durationSec: Math.min(Math.max(Math.round(input.durationSec ?? 15), 5), 120),
      position: (last._max.position ?? 0) + 1,
    },
  });
  revalidatePath("/clinic/tv");
  return { success: true as const };
}

export async function updateTvMedia(id: string, patch: { active?: boolean; move?: -1 | 1; durationSec?: number; title?: string }) {
  const { clinicId } = await requireClinicPermission("tv");
  const item = await prisma.tvMediaItem.findFirst({ where: { id, clinicId } });
  if (!item) throw new NoticeError("Item não encontrado.");
  if (patch.move) {
    const all = await prisma.tvMediaItem.findMany({ where: { clinicId, kind: { in: ["YOUTUBE", "VIDEO", "IMAGE"] } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true } });
    const i = all.findIndex((x) => x.id === id);
    const j = i + patch.move;
    if (i >= 0 && j >= 0 && j < all.length) {
      [all[i], all[j]] = [all[j], all[i]];
      await prisma.$transaction(all.map((x, k) => prisma.tvMediaItem.update({ where: { id: x.id }, data: { position: k + 1 } })));
    }
  }
  const title = patch.title?.trim().slice(0, 80);
  if (patch.title !== undefined && !title) throw new NoticeError("O nome não pode ficar vazio.");
  if (patch.active !== undefined || patch.durationSec !== undefined || title) {
    await prisma.tvMediaItem.update({
      where: { id },
      data: {
        ...(patch.active !== undefined ? { active: patch.active } : {}),
        ...(patch.durationSec !== undefined ? { durationSec: Math.min(Math.max(Math.round(patch.durationSec), 5), 120) } : {}),
        ...(title ? { title } : {}),
      },
    });
  }
  revalidatePath("/clinic/tv");
  return { success: true as const };
}

export async function deleteTvMedia(id: string) {
  const { clinicId } = await requireClinicPermission("tv");
  const item = await prisma.tvMediaItem.findFirst({ where: { id, clinicId } });
  if (!item) return { success: true as const };
  await prisma.tvMediaItem.delete({ where: { id } });
  if (item.kind === "VIDEO" || item.kind === "IMAGE") {
    await getSupabaseServerClient()?.storage.from(WHATSAPP_MEDIA_BUCKET).remove([item.source]);
  }
  revalidatePath("/clinic/tv");
  return { success: true as const };
}

/** Lado da TV: só itens ativos, URLs assinadas por 12 h (a TV recarrega às 4 h). */
export async function getTvMedia(token: string): Promise<TvMediaView[] | null> {
  const tv = await tvForToken(token);
  if (!tv) return null;
  const rows = await prisma.tvMediaItem.findMany({ where: { clinicId: tv.clinicId, active: true, kind: { in: TV_MEDIA_KINDS } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  return mediaView(rows, 12);
}

// ---------- Letreiro (avisos da clínica + notícias de saúde) ----------

const NOTICE_KIND = "TICKER_NOTICE";
const NEWS_KIND = "TICKER_NEWS";

/** Manchetes de Saúde da Agência Brasil, guardadas 30 min (todas as TVs dividem a mesma leitura). */
const healthHeadlines = unstable_cache(
  async () => {
    try {
      const res = await fetch(TICKER_NEWS_FEED, { headers: { "user-agent": "ConectaSaude-TV/1.0" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
      if (!res.ok) return [];
      return parseRssTitles(await res.text()).slice(0, 20);
    } catch {
      return [];
    }
  },
  ["tv-ticker-health-news"],
  { revalidate: 1800 }
);

export async function getTickerSettings(): Promise<{ notices: string; news: boolean }> {
  const { clinicId } = await requireClinicPermission("tv");
  const rows = await prisma.tvMediaItem.findMany({ where: { clinicId, kind: { in: [NOTICE_KIND, NEWS_KIND] } }, orderBy: { position: "asc" } });
  return {
    notices: rows.filter((r) => r.kind === NOTICE_KIND).map((r) => r.source).join("\n"),
    news: rows.some((r) => r.kind === NEWS_KIND && r.active),
  };
}

export async function saveTickerSettings(input: { notices: string; news: boolean }) {
  const { clinicId } = await requireClinicPermission("tv");
  const notices = normalizeNotices(input.notices ?? "");
  await prisma.$transaction([
    prisma.tvMediaItem.deleteMany({ where: { clinicId, kind: { in: [NOTICE_KIND, NEWS_KIND] } } }),
    prisma.tvMediaItem.createMany({
      data: [
        ...notices.map((text, i) => ({ clinicId, kind: NOTICE_KIND, source: text, title: text.slice(0, 80), position: i })),
        ...(input.news ? [{ clinicId, kind: NEWS_KIND, source: "SAUDE", title: "Notícias de saúde (Agência Brasil)", position: 99 }] : []),
      ],
    }),
  ]);
  revalidatePath("/clinic/tv");
  return { success: true as const, notices: notices.length };
}

/** Lado da TV: avisos + manchetes (se ligadas). Vazio = sem letreiro. */
export async function getTvTicker(token: string): Promise<TickerItem[] | null> {
  const tv = await tvForToken(token);
  if (!tv) return null;
  const rows = await prisma.tvMediaItem.findMany({ where: { clinicId: tv.clinicId, kind: { in: [NOTICE_KIND, NEWS_KIND] } }, orderBy: { position: "asc" } });
  const notices = rows.filter((r) => r.kind === NOTICE_KIND && r.active).map((r) => r.source);
  const news = rows.some((r) => r.kind === NEWS_KIND && r.active) ? await healthHeadlines() : [];
  return buildTickerItems(notices, news);
}

// ---------- Fundo do painel (Liso / Arte suave / Paisagens) ----------

export async function getTvBackgroundSetting(): Promise<TvBackground> {
  const { clinicId } = await requireClinicPermission("tv");
  const row = await prisma.tvMediaItem.findFirst({ where: { clinicId, kind: TV_BACKGROUND_KIND } });
  return parseTvBackground(row?.source);
}

export async function saveTvBackgroundSetting(value: TvBackground) {
  const { clinicId } = await requireClinicPermission("tv");
  const bg = parseTvBackground(value);
  await prisma.$transaction([
    prisma.tvMediaItem.deleteMany({ where: { clinicId, kind: TV_BACKGROUND_KIND } }),
    ...(bg === "LISO" ? [] : [prisma.tvMediaItem.create({ data: { clinicId, kind: TV_BACKGROUND_KIND, source: bg, title: "Fundo do painel", position: 0 } })]),
  ]);
  revalidatePath("/clinic/tv");
  return { success: true as const };
}

/** Lado da TV. */
export async function getTvBackground(token: string): Promise<TvBackground | null> {
  const tv = await tvForToken(token);
  if (!tv) return null;
  const row = await prisma.tvMediaItem.findFirst({ where: { clinicId: tv.clinicId, kind: TV_BACKGROUND_KIND } });
  return parseTvBackground(row?.source);
}
