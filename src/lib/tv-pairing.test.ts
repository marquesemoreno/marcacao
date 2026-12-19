import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: {
    clinic: { findMany: vi.fn() },
    tvDisplay: { findFirst: vi.fn(), delete: vi.fn() },
    tvPairing: { deleteMany: vi.fn(), count: vi.fn(), create: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
  },
  issue: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/tv-call-server", () => ({ issueTvDisplay: m.issue, recoverDisplayRaw: () => "tok" }));

import { hashPatientToken } from "./patient-token";
import { clinicSlug, parsePairCode } from "./tv-pair-code";
import { approveTvPairing, clinicIdForSlug, startTvPairing, tvPairingStatus } from "./tv-pairing";

const NOW = new Date("2026-12-18T12:00:00Z");
const SECRET = "s".repeat(43);

beforeEach(() => {
  vi.resetAllMocks();
  m.prisma.tvPairing.count.mockResolvedValue(0);
  m.issue.mockResolvedValue({ id: "tv1", raw: "tok" });
});

describe("código e endereço", () => {
  it("aceita o código com espaço e recusa tamanho errado", () => {
    expect(parsePairCode(" 048 213")).toBe("048213");
    expect(parsePairCode("48213")).toBeNull();
  });
  it("endereço sai do nome fantasia", () => expect(clinicSlug("Clínica São José & Filhos ")).toBe("clinica-sao-jose-filhos"));
  it("dois nomes iguais não viram endereço de ninguém", async () => {
    m.prisma.clinic.findMany.mockResolvedValue([{ id: "a", tradeName: "Vida", name: "" }, { id: "b", tradeName: "Vída", name: "" }, { id: "c", tradeName: "Urolaser", name: "" }]);
    expect(await clinicIdForSlug("vida")).toBeNull();
    expect(await clinicIdForSlug("urolaser")).toBe("c");
  });
});

describe("startTvPairing", () => {
  it("guarda só o hash do segredo, vale 10 min e sorteia outro se o código repetir", async () => {
    m.prisma.tvPairing.create.mockRejectedValueOnce({ code: "P2002" });
    const p = (await startTvPairing("c1", NOW))!;
    const { data } = m.prisma.tvPairing.create.mock.calls[1][0];
    expect(data).toEqual({ code: p.code, secretHash: hashPatientToken(p.secret), clinicId: "c1", expiresAt: new Date("2026-12-18T12:10:00Z") });
    expect(p.code).toMatch(/^\d{6}$/);
  });
  it("para de criar com a fila cheia", async () => {
    m.prisma.tvPairing.count.mockResolvedValue(300);
    expect(await startTvPairing(null, NOW)).toBeNull();
    expect(m.prisma.tvPairing.create).not.toHaveBeenCalled();
  });
});

describe("tvPairingStatus", () => {
  const row = (o: object) => m.prisma.tvPairing.findUnique.mockResolvedValue({ displayId: null, expiresAt: new Date("2026-12-18T12:05:00Z"), ...o });
  it("só entrega o link depois de aprovado, e só a quem tem o segredo", async () => {
    row({});
    expect(await tvPairingStatus(SECRET, NOW)).toEqual({ state: "waiting" });
    row({ displayId: "tv1" });
    m.prisma.tvDisplay.findFirst.mockResolvedValue({ id: "tv1" });
    expect(await tvPairingStatus(SECRET, NOW)).toEqual({ state: "ready", token: "tok" });
    expect(await tvPairingStatus("048213", NOW)).toEqual({ state: "expired" });
  });
  it("vencido não entrega", async () => {
    row({ displayId: "tv1", expiresAt: new Date("2026-12-18T11:59:00Z") });
    expect(await tvPairingStatus(SECRET, NOW)).toEqual({ state: "expired" });
  });
});

describe("approveTvPairing", () => {
  it("procura só código aberto, sem clínica ou da própria clínica", async () => {
    m.prisma.tvPairing.findFirst.mockResolvedValue({ id: "p" });
    m.prisma.tvPairing.updateMany.mockResolvedValue({ count: 1 });
    expect(await approveTvPairing("c1", "048213", "TV", NOW)).toEqual({ id: "tv1" });
    const where = { code: "048213", displayId: null, expiresAt: { gte: NOW }, OR: [{ clinicId: null }, { clinicId: "c1" }] };
    expect(m.prisma.tvPairing.updateMany).toHaveBeenCalledWith({ where, data: { clinicId: "c1", displayId: "tv1" } });
  });
  it("código errado não cria TV; aprovação dupla desfaz a segunda", async () => {
    m.prisma.tvPairing.findFirst.mockResolvedValueOnce(null);
    expect(await approveTvPairing("c1", "000000", "TV", NOW)).toBeNull();
    expect(m.issue).not.toHaveBeenCalled();
    m.prisma.tvPairing.findFirst.mockResolvedValueOnce({ id: "p" });
    m.prisma.tvPairing.updateMany.mockResolvedValue({ count: 0 });
    expect(await approveTvPairing("c1", "048213", "TV", NOW)).toBeNull();
    expect(m.prisma.tvDisplay.delete).toHaveBeenCalledWith({ where: { id: "tv1" } });
  });
});
