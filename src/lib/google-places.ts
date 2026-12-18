/**
 * Presença no Google: nota e avaliações da clínica comparadas com 3 vizinhas da mesma
 * especialidade, pela Places API (New) oficial — sem raspagem do Maps.
 *
 * Custo (tabela conferida em 18/12/2026): nota e avaliações são campos "Enterprise" — 1.000
 * chamadas grátis por mês em cada tipo (Text Search e Place Details). A busca de candidatas é
 * "Pro" (5.000 grátis). Regras do Google: só o placeId pode ser guardado; nota e avaliações são
 * lidas a cada clique, sem cache (src/actions/google-presence.ts).
 *
 * Inspirado no motor "google" do Rastro do Central (github.com/matheusmongarde/central,
 * MIT, © 2026 Matheus Mongarde). Ver NOTICE.
 */

const BASE = "https://places.googleapis.com/v1";

type FetchLike = (url: string, init: RequestInit & { headers: Record<string, string> }) => Promise<Response>;

export type PlaceCandidate = { placeId: string; name: string; address: string };
export type PresencePlace = { placeId: string; name: string; rating: number | null; reviewCount: number; mapsUrl: string };
export type Presence = { own: PresencePlace; neighbors: PresencePlace[] };

type RawPlace = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
};

export function isValidPlaceId(id: string): boolean {
  return /^[A-Za-z0-9_-]{10,300}$/.test(id);
}

async function call(fetchImpl: FetchLike, url: string, apiKey: string, fieldMask: string, body?: unknown): Promise<unknown> {
  const res = await fetchImpl(url, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": fieldMask },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Google Places respondeu ${res.status}`);
  return res.json();
}

const searchText = (fetchImpl: FetchLike, apiKey: string, textQuery: string, fieldMask: string) =>
  call(fetchImpl, `${BASE}/places:searchText`, apiKey, fieldMask, { textQuery, languageCode: "pt-BR", regionCode: "BR", pageSize: 10 }).then(
    (r) => ((r as { places?: RawPlace[] }).places ?? []).filter((p) => p.id && isValidPlaceId(p.id)),
  );

const toPresence = (p: RawPlace): PresencePlace => ({
  placeId: p.id!,
  name: p.displayName?.text ?? "Sem nome",
  rating: typeof p.rating === "number" ? p.rating : null,
  reviewCount: p.userRatingCount ?? 0,
  // Vai para um href: só https (nada de javascript:).
  mapsUrl: p.googleMapsUri?.startsWith("https://") ? p.googleMapsUri : "",
});

/** Para a gestão apontar qual é a clínica no Maps (campos Pro: id, nome, endereço). */
export async function findPlaceCandidates(query: string, apiKey: string, fetchImpl: FetchLike = fetch): Promise<PlaceCandidate[]> {
  const places = await searchText(fetchImpl, apiKey, query, "places.id,places.displayName,places.formattedAddress");
  return places.slice(0, 5).map((p) => ({ placeId: p.id!, name: p.displayName?.text ?? "Sem nome", address: p.formattedAddress ?? "" }));
}

/** 2 chamadas Enterprise: a clínica pelo id e a busca da especialidade na cidade. */
export async function fetchPresence(
  input: { placeId: string; searchTerm: string; city: string },
  apiKey: string,
  fetchImpl: FetchLike = fetch,
): Promise<Presence> {
  const fields = "id,displayName,rating,userRatingCount,googleMapsUri";
  const own = (await call(fetchImpl, `${BASE}/places/${encodeURIComponent(input.placeId)}?languageCode=pt-BR`, apiKey, fields)) as RawPlace;
  const nearby = await searchText(fetchImpl, apiKey, `${input.searchTerm} em ${input.city}`, fields.split(",").map((f) => `places.${f}`).join(","));
  return {
    own: toPresence({ ...own, id: input.placeId }),
    neighbors: nearby.filter((p) => p.id !== input.placeId).slice(0, 3).map(toPresence),
  };
}

const fmtRating = (r: number) => r.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Texto fixo, sem IA: só números vindos do Google. */
export function presenceSummary(own: PresencePlace, neighbors: PresencePlace[]): string {
  const first = own.rating === null || own.reviewCount === 0
    ? "A clínica ainda não tem avaliações no Google."
    : `A clínica tem nota ${fmtRating(own.rating)} com ${own.reviewCount} avaliações.`;
  if (!neighbors.length) return `${first} Nenhuma vizinha encontrada para comparar.`;
  const leader = neighbors.reduce((a, b) => (b.reviewCount > a.reviewCount ? b : a));
  if (leader.reviewCount <= own.reviewCount) return `${first} É a que tem mais avaliações entre as vizinhas comparadas.`;
  const leaderRating = leader.rating === null ? "sem nota" : `com nota ${fmtRating(leader.rating)}`;
  const gap = leader.rating !== null && (own.rating === null || leader.rating > own.rating)
    ? "Ela tem mais avaliações e nota maior."
    : "A diferença está no volume de avaliações.";
  return `${first} A vizinha com mais avaliações (${leader.name}) tem ${leader.reviewCount}, ${leaderRating}. ${gap}`;
}
