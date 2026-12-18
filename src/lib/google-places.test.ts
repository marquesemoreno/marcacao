import { describe, expect, it, vi } from "vitest";
import {
  findPlaceCandidates,
  fetchPresence,
  isValidPlaceId,
  presenceSummary,
  type PresencePlace,
} from "./google-places";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
const place = (id: string, name: string, rating?: number, count?: number) => ({
  id,
  displayName: { text: name },
  rating,
  userRatingCount: count,
  googleMapsUri: `https://maps.google.com/?cid=${id}`,
  formattedAddress: `Rua ${name}`,
});

describe("isValidPlaceId", () => {
  it("aceita só o formato de id do Google", () => {
    expect(isValidPlaceId("ChIJN1t_tDeuEmsRUsoyG83frY4")).toBe(true);
    expect(isValidPlaceId("../etc")).toBe(false);
    expect(isValidPlaceId("")).toBe(false);
  });
});

describe("findPlaceCandidates", () => {
  it("busca pelo nome na cidade só com os campos baratos e devolve até 5", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok({ places: Array.from({ length: 7 }, (_, i) => place(`id${i}xxxxxxxx`, `Clínica ${i}`)) }));
    const out = await findPlaceCandidates("Urolaser Vitória da Conquista", "KEY", fetchMock);
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({ placeId: "id0xxxxxxxx", name: "Clínica 0", address: "Rua Clínica 0" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://places.googleapis.com/v1/places:searchText");
    expect(init.headers["X-Goog-Api-Key"]).toBe("KEY");
    expect(init.headers["X-Goog-FieldMask"]).toBe("places.id,places.displayName,places.formattedAddress");
    expect(JSON.parse(init.body)).toMatchObject({ textQuery: "Urolaser Vitória da Conquista", languageCode: "pt-BR", regionCode: "BR" });
  });

  it("erro do Google vira exceção sem a chave na mensagem", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({}) } as Response);
    await expect(findPlaceCandidates("x", "SEGREDO", fetchMock)).rejects.toThrow("Google Places respondeu 403");
    await expect(findPlaceCandidates("x", "SEGREDO", fetchMock)).rejects.not.toThrow(/SEGREDO/);
  });
});

describe("fetchPresence", () => {
  it("lê a clínica pelo id e 3 vizinhas pela busca, sem repetir a clínica", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(place("ownxxxxxxxxx", "Urolaser", 4.8, 85)))
      .mockResolvedValueOnce(
        ok({ places: [place("ownxxxxxxxxx", "Urolaser", 4.8, 85), place("aaaaaaaaaaaa", "A", 4.5, 310), place("bbbbbbbbbbbb", "B", 4.9, 40), place("cccccccccccc", "C"), place("dddddddddddd", "D", 4, 12)] }),
      );
    const out = await fetchPresence({ placeId: "ownxxxxxxxxx", searchTerm: "urologista", city: "Vitória da Conquista" }, "KEY", fetchMock);
    expect(out.own).toEqual({ placeId: "ownxxxxxxxxx", name: "Urolaser", rating: 4.8, reviewCount: 85, mapsUrl: "https://maps.google.com/?cid=ownxxxxxxxxx" });
    expect(out.neighbors.map((n) => n.name)).toEqual(["A", "B", "C"]);
    expect(out.neighbors[2]).toMatchObject({ rating: null, reviewCount: 0 });
    expect(fetchMock.mock.calls[0][0]).toBe("https://places.googleapis.com/v1/places/ownxxxxxxxxx?languageCode=pt-BR");
    expect(fetchMock.mock.calls[0][1].headers["X-Goog-FieldMask"]).toBe("id,displayName,rating,userRatingCount,googleMapsUri");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).textQuery).toBe("urologista em Vitória da Conquista");
  });
});

describe("link do Maps", () => {
  it("descarta link que não é https", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ ...place("ownxxxxxxxxx", "U", 4, 1), googleMapsUri: "javascript:alert(1)" }))
      .mockResolvedValueOnce(ok({ places: [] }));
    const out = await fetchPresence({ placeId: "ownxxxxxxxxx", searchTerm: "x", city: "y" }, "KEY", fetchMock);
    expect(out.own.mapsUrl).toBe("");
  });
});

describe("presenceSummary", () => {
  const own: PresencePlace = { placeId: "o", name: "Urolaser", rating: 4.8, reviewCount: 85, mapsUrl: "" };
  const n = (name: string, rating: number | null, reviewCount: number): PresencePlace => ({ placeId: name, name, rating, reviewCount, mapsUrl: "" });

  it("compara volume e nota com a vizinha que tem mais avaliações", () => {
    expect(presenceSummary(own, [n("A", 4.5, 310), n("B", 4.9, 40)])).toBe(
      "A clínica tem nota 4,8 com 85 avaliações. A vizinha com mais avaliações (A) tem 310, com nota 4,5. A diferença está no volume de avaliações.",
    );
  });

  it("vizinha na frente em volume e em nota", () => {
    expect(presenceSummary(own, [n("A", 4.9, 310)])).toBe(
      "A clínica tem nota 4,8 com 85 avaliações. A vizinha com mais avaliações (A) tem 310, com nota 4,9. Ela tem mais avaliações e nota maior.",
    );
  });

  it("clínica na frente em volume", () => {
    expect(presenceSummary(own, [n("B", 4.9, 40)])).toBe(
      "A clínica tem nota 4,8 com 85 avaliações. É a que tem mais avaliações entre as vizinhas comparadas.",
    );
  });

  it("sem avaliação ou sem vizinhas", () => {
    expect(presenceSummary({ ...own, rating: null, reviewCount: 0 }, [])).toBe(
      "A clínica ainda não tem avaliações no Google. Nenhuma vizinha encontrada para comparar.",
    );
  });
});
