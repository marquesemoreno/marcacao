import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  clinic: { findUnique: vi.fn() },
  clinicGooglePlace: { upsert: vi.fn() },
}));
const session = vi.hoisted(() => ({ requireClinicPermission: vi.fn() }));
const places = vi.hoisted(() => ({ findPlaceCandidates: vi.fn(), fetchPresence: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/session", () => session);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/google-places", async (orig) => ({ ...(await orig<typeof import("@/lib/google-places")>()), ...places }));

import { findClinicOnGoogle, getGooglePresenceSetup, loadGooglePresence, saveClinicGooglePlace } from "./google-presence";

const PLACE = "ChIJN1t_tDeuEmsRUsoyG83frY4";
const own = { placeId: PLACE, name: "U", rating: 4.8, reviewCount: 85, mapsUrl: "" };
const withPlace = { tradeName: "U", city: "VC", googlePlace: { placeId: PLACE, searchTerm: "urologista" } };
let n = 0;
let clinicId = "";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("GOOGLE_PLACES_API_KEY", "KEY");
  clinicId = `clinic-${++n}`; // o limite de uso é por clínica: cada teste começa zerado
  session.requireClinicPermission.mockResolvedValue({ clinicId, userId: "u1" });
  db.clinic.findUnique.mockResolvedValue({ tradeName: "Urolaser", city: "Vitória da Conquista", googlePlace: null });
  places.fetchPresence.mockResolvedValue({ own, neighbors: [] });
  places.findPlaceCandidates.mockResolvedValue([]);
});

describe("presença no Google", () => {
  it("sem chave, o cartão não aparece e nada chama o Google", async () => {
    vi.stubEnv("GOOGLE_PLACES_API_KEY", "");
    expect(await getGooglePresenceSetup()).toBeNull();
    expect(await loadGooglePresence()).toMatchObject({ ok: false });
    expect(await findClinicOnGoogle("Urolaser")).toMatchObject({ ok: false });
    expect(places.findPlaceCandidates).not.toHaveBeenCalled();
    expect(places.fetchPresence).not.toHaveBeenCalled();
  });

  it("abrir a página não chama o Google", async () => {
    expect(await getGooglePresenceSetup()).toEqual({ suggestedQuery: "Urolaser Vitória da Conquista", searchTerm: null });
    db.clinic.findUnique.mockResolvedValue(withPlace);
    expect(await getGooglePresenceSetup()).toEqual({ suggestedQuery: "U VC", searchTerm: "urologista" });
    expect(session.requireClinicPermission).toHaveBeenCalledWith("relatorios");
    expect(db.clinic.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: clinicId } }));
    expect(places.fetchPresence).not.toHaveBeenCalled();
  });

  it("cada clique busca de novo no Google: nota e avaliações não são guardadas", async () => {
    db.clinic.findUnique.mockResolvedValue(withPlace);
    const out = await loadGooglePresence();
    await loadGooglePresence();
    expect(places.fetchPresence).toHaveBeenCalledTimes(2);
    expect(places.fetchPresence).toHaveBeenCalledWith({ placeId: PLACE, searchTerm: "urologista", city: "VC" }, "KEY");
    expect(out).toMatchObject({ ok: true, own, neighbors: [] });
  });

  it("falha do Google volta como aviso em português, sem exceção", async () => {
    db.clinic.findUnique.mockResolvedValue(withPlace);
    places.fetchPresence.mockRejectedValue(new Error("Google Places respondeu 429"));
    places.findPlaceCandidates.mockRejectedValue(new Error("Google Places respondeu 500"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const error = "Não foi possível ler o Google agora. Tente mais tarde.";
    expect(await loadGooglePresence()).toEqual({ ok: false, error });
    expect(await findClinicOnGoogle("Urolaser")).toEqual({ ok: false, error });
  });

  it("passa de 20 consultas por hora na clínica: para de chamar o Google", async () => {
    for (let i = 0; i < 20; i++) expect((await findClinicOnGoogle("Urolaser")).ok).toBe(true);
    expect(await findClinicOnGoogle("Urolaser")).toMatchObject({ ok: false, error: expect.stringContaining("Muitas consultas") });
    expect(places.findPlaceCandidates).toHaveBeenCalledTimes(20);
    session.requireClinicPermission.mockResolvedValue({ clinicId: "outra-clinica", userId: "u2" });
    expect((await findClinicOnGoogle("Outra")).ok).toBe(true);
  });

  it("salva só id válido e termo curto, na clínica da sessão", async () => {
    expect(await saveClinicGooglePlace({ placeId: PLACE, searchTerm: " urologista " })).toEqual({ ok: true });
    expect(db.clinicGooglePlace.upsert).toHaveBeenCalledWith({
      where: { clinicId },
      update: { placeId: PLACE, searchTerm: "urologista" },
      create: { clinicId, placeId: PLACE, searchTerm: "urologista" },
    });
    expect(await saveClinicGooglePlace({ placeId: "../x", searchTerm: "urologista" })).toEqual({ ok: false, error: "Escolha a clínica na lista." });
    expect(await saveClinicGooglePlace({ placeId: PLACE, searchTerm: "" })).toMatchObject({ ok: false, error: expect.stringContaining("especialidade") });
    expect(await saveClinicGooglePlace({ placeId: PLACE, searchTerm: "x".repeat(61) })).toMatchObject({ ok: false });
    expect(db.clinicGooglePlace.upsert).toHaveBeenCalledOnce();
  });

  it("sem permissão de relatórios, nada acontece", async () => {
    session.requireClinicPermission.mockRejectedValue(new Error("Acesso restrito"));
    await expect(getGooglePresenceSetup()).rejects.toThrow("Acesso restrito");
    await expect(loadGooglePresence()).rejects.toThrow("Acesso restrito");
    await expect(saveClinicGooglePlace({ placeId: PLACE, searchTerm: "urologista" })).rejects.toThrow("Acesso restrito");
    await expect(findClinicOnGoogle("Urolaser")).rejects.toThrow("Acesso restrito");
    expect(db.clinicGooglePlace.upsert).not.toHaveBeenCalled();
    expect(places.findPlaceCandidates).not.toHaveBeenCalled();
  });
});
