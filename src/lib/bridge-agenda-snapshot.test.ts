import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  live: vi.fn(),
  findSnapshot: vi.fn(),
  upsert: vi.fn(),
  integrations: vi.fn(),
  clinics: vi.fn(),
  log: vi.fn(),
  send: vi.fn(),
}));
vi.mock("@/lib/hospital-bridge", () => ({ fetchBridgeDailyAgenda: vi.fn(), fetchBridgeDailyAgendaOrNull: m.live }));
vi.mock("@/lib/clinic-closures-server", () => ({ getClinicClosedDays: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/whatsapp-cloud-send", () => ({ cloudReminderSetup: vi.fn(), cloudSendTemplate: m.send }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    bridgeAgendaSnapshot: { findUnique: m.findSnapshot, upsert: m.upsert },
    hospitalIntegration: { findMany: m.integrations },
    clinic: { findMany: m.clinics },
    bridgeReminderLog: { findUnique: m.log },
  },
}));

import { agendaForReminders, nextReminderDays, refreshAgendaSnapshots } from "./bridge-agenda-snapshot";
import { dispatchBridgeReminders } from "./bridge-reminders";

const item = { numero: 7, paciente: "Ana", telefone: "77999990000", hora: "08:00", procedimento: null, medico: null };
const copia = { ...item, numero: 8 };
const at = (iso: string) => new Date(`${iso}:00-03:00`);

beforeEach(() => {
  vi.resetAllMocks();
  m.findSnapshot.mockResolvedValue({ items: [copia], takenAt: at("2026-12-15T17:25") });
});

describe("agendaForReminders", () => {
  it("ponte no ar: usa a agenda real e nem olha a cópia", async () => {
    m.live.mockResolvedValue([item]);
    expect(await agendaForReminders("c1", "2026-12-17", at("2026-12-16T11:00"))).toEqual([item]);
    expect(m.findSnapshot).not.toHaveBeenCalled();
  });
  it("agenda vazia de verdade: não usa a cópia", async () => {
    m.live.mockResolvedValue([]);
    expect(await agendaForReminders("c1", "2026-12-17", at("2026-12-16T11:00"))).toEqual([]);
  });
  it("ponte fora antes das 10h: espera", async () => {
    m.live.mockResolvedValue(null);
    expect(await agendaForReminders("c1", "2026-12-17", at("2026-12-16T09:59"))).toEqual([]);
  });
  it("ponte fora a partir das 10h: usa a cópia do mesmo dia e clínica", async () => {
    m.live.mockResolvedValue(null);
    expect(await agendaForReminders("c1", "2026-12-17", at("2026-12-16T10:00"))).toEqual([copia]);
    expect(m.findSnapshot).toHaveBeenCalledWith({ where: { clinicId_date: { clinicId: "c1", date: "2026-12-17" } } });
  });
  it("cópia de sexta serve na segunda; com mais de 3 dias, não", async () => {
    m.live.mockResolvedValue(null);
    m.findSnapshot.mockResolvedValue({ items: [copia], takenAt: at("2026-12-11T17:25") });
    expect(await agendaForReminders("c1", "2026-12-15", at("2026-12-14T10:00"))).toEqual([copia]);
    expect(await agendaForReminders("c1", "2026-12-15", at("2026-12-14T17:26"))).toEqual([]);
  });
  it("sem cópia guardada: nada a enviar", async () => {
    m.live.mockResolvedValue(null);
    m.findSnapshot.mockResolvedValue(null);
    expect(await agendaForReminders("c1", "2026-12-17", at("2026-12-16T11:00"))).toEqual([]);
  });
});

describe("refreshAgendaSnapshots", () => {
  it("os 3 próximos dias de atendimento pulam fim de semana e dia fechado", () => {
    expect(nextReminderDays(at("2026-12-17T10:00"), true, ["2026-12-21"])).toEqual(["2026-12-18", "2026-12-22", "2026-12-23"]);
  });
  it("guarda os dias lidos; ponte fora não apaga a cópia e não derruba a outra clínica", async () => {
    m.integrations.mockResolvedValue([
      { clinicId: "fora", skipWeekendReminders: true },
      { clinicId: "ok", skipWeekendReminders: true },
    ]);
    m.live.mockImplementation(async (clinicId: string) => (clinicId === "ok" ? [item] : null));
    const now = at("2026-12-16T10:25");
    expect(await refreshAgendaSnapshots(now)).toEqual({ saved: 3, unavailable: 1 });
    expect(m.upsert).toHaveBeenCalledTimes(3);
    expect(m.upsert).toHaveBeenCalledWith({
      where: { clinicId_date: { clinicId: "ok", date: "2026-12-17" } },
      create: { clinicId: "ok", date: "2026-12-17", items: [item], takenAt: now },
      update: { items: [item], takenAt: now },
    });
  });
  it("fora do expediente não consulta a ponte", async () => {
    expect(await refreshAgendaSnapshots(at("2026-12-16T22:25"))).toEqual({ saved: 0, unavailable: 0 });
    expect(m.integrations).not.toHaveBeenCalled();
  });
});

describe("ponte voltando no meio do dia", () => {
  it("quem já recebeu pela cópia não recebe de novo pela agenda real", async () => {
    m.clinics.mockResolvedValue([{ id: "c1", tradeName: "X", name: "X", hospitalIntegration: { skipWeekendReminders: false } }]);
    m.live.mockResolvedValue([item]);
    m.log.mockResolvedValue({ id: "log" });
    expect(await dispatchBridgeReminders({ dateIso: "2026-12-17" })).toEqual({ sent: 0, skipped: 1, failed: 0 });
    expect(m.log).toHaveBeenCalledWith({ where: { clinicId_bridgeNumero: { clinicId: "c1", bridgeNumero: 7 } } });
    expect(m.send).not.toHaveBeenCalled();
  });
});
