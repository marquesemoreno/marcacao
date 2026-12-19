import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: {
    clinic: { findUnique: vi.fn() },
    tvDisplay: { findUnique: vi.fn(), update: vi.fn() },
    patientCall: { findMany: vi.fn() },
    tvMediaItem: { findFirst: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
  requireClinicPermission: vi.fn(),
  notifyTvCall: vi.fn(),
  approve: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tv-pairing", () => ({ approveTvPairing: m.approve }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/session", () => ({ requireClinicPermission: m.requireClinicPermission }));
vi.mock("@/lib/realtime-server", () => ({ notifyTvCall: m.notifyTvCall, tvTopicFor: (c: string) => `t:${c}` }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: (f: unknown) => f }));

import { GET } from "@/app/api/tv/[token]/state/route";
import { pairTv, showTvAlert } from "./tv-call";

const TOKEN = "a".repeat(43);
const get = () => GET(new Request("http://x"), { params: Promise.resolve({ token: TOKEN }) });

beforeEach(() => {
  vi.resetAllMocks();
  m.requireClinicPermission.mockResolvedValue({ clinicId: "c1", userId: "u1" });
  m.prisma.$transaction.mockImplementation((ops: unknown[]) => Promise.all(ops));
  m.prisma.tvMediaItem.create.mockResolvedValue({ id: "r1" });
  m.prisma.tvDisplay.findUnique.mockResolvedValue({ id: "tv1", clinicId: "c1", kind: "TV", revokedAt: null, lastSeenAt: new Date() });
  m.prisma.patientCall.findMany.mockResolvedValue([]);
});

describe("GET /api/tv/[token]/state", () => {
  it("lê chamadas e recado só da clínica do token", async () => {
    expect((await get()).status).toBe(200);
    expect(m.prisma.patientCall.findMany.mock.calls[0][0].where.clinicId).toBe("c1");
    expect(m.prisma.tvMediaItem.findFirst.mock.calls[0][0].where).toEqual({ clinicId: "c1", kind: "TV_ALERT" });
  });
  it("link desligado ou de totem responde 404 sem ler chamadas", async () => {
    m.prisma.tvDisplay.findUnique.mockResolvedValueOnce({ id: "tv1", clinicId: "c1", kind: "TV", revokedAt: new Date() });
    expect((await get()).status).toBe(404);
    m.prisma.tvDisplay.findUnique.mockResolvedValueOnce({ id: "tv1", clinicId: "c1", kind: "TOTEM", revokedAt: null, lastSeenAt: new Date() });
    expect((await get()).status).toBe(404);
    expect(m.prisma.patientCall.findMany).not.toHaveBeenCalled();
  });
});

describe("showTvAlert", () => {
  it("grava e avisa só a clínica do login", async () => {
    expect(await showTvAlert({ text: "  Atraso \n de 30 min ", minutes: 5 })).toMatchObject({ ok: true, alert: { text: "Atraso de 30 min" } });
    expect(m.prisma.tvMediaItem.deleteMany).toHaveBeenCalledWith({ where: { clinicId: "c1", kind: "TV_ALERT" } });
    expect(m.prisma.tvMediaItem.create.mock.calls[0][0].data).toMatchObject({ clinicId: "c1", durationSec: 300 });
    expect(m.notifyTvCall).toHaveBeenCalledWith("c1", "r1", "notice");
  });
  it.each([{ text: "  ", minutes: 5 }, { text: "x".repeat(141), minutes: 5 }, { text: "ok", minutes: 999 }])("recusa %j", async (i) => {
    expect((await showTvAlert(i)).ok).toBe(false);
    expect(m.prisma.tvMediaItem.create).not.toHaveBeenCalled();
  });
});

describe("pairTv", () => {
  it("aprova só para a clínica do login e recusa código malformado", async () => {
    m.approve.mockResolvedValueOnce({ id: "tv9" });
    expect(await pairTv({ code: "048 213", name: " " })).toEqual({ ok: true, id: "tv9", name: "TV da recepção" });
    expect(m.approve).toHaveBeenCalledWith("c1", "048213", "TV da recepção");
    expect((await pairTv({ code: "12", name: "x" })).ok).toBe(false);
    expect(m.approve).toHaveBeenCalledTimes(1);
  });
  it("para de aceitar depois de muitas tentativas", async () => {
    m.requireClinicPermission.mockResolvedValue({ clinicId: "c-chute", userId: "u" });
    m.approve.mockResolvedValue(null);
    for (let i = 0; i < 25; i++) await pairTv({ code: "000000", name: "" });
    expect(m.approve).toHaveBeenCalledTimes(20);
  });
});
