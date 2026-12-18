import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ shortLink: { findUnique: vi.fn(), update: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { GET } from "./route";

const PHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 Instagram 300.0";
const hit = (slug: string, ua: string | null = PHONE_UA) =>
  GET(new Request(`https://x/r/${slug}`, { headers: ua ? { "user-agent": ua } : {} }), { params: Promise.resolve({ slug }) });
const LINK = { id: "l1", source: "ig", campaign: "bio", clinic: { whatsapp: "77999990000", active: true } };

describe("/r/[slug]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.shortLink.findUnique.mockResolvedValue(LINK);
    db.shortLink.update.mockResolvedValue({});
  });

  it("conta o clique e manda para o WhatsApp com o código da campanha", async () => {
    const res = await hit("abc234");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("wa.me/5577999990000");
    expect(decodeURIComponent(res.headers.get("location")!)).toContain("#ig-bio");
    expect(db.shortLink.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ clicks: { increment: 1 } }) }));
  });

  it("prévia do WhatsApp redireciona mas não conta", async () => {
    const res = await hit("abc234", "WhatsApp/2.23.20.0 A");
    expect(res.status).toBe(302);
    expect(db.shortLink.update).not.toHaveBeenCalled();
  });

  it("código inválido nem consulta o banco; link de clínica inativa é 404", async () => {
    expect((await hit("../x")).status).toBe(404);
    expect(db.shortLink.findUnique).not.toHaveBeenCalled();
    db.shortLink.findUnique.mockResolvedValue({ ...LINK, clinic: { whatsapp: "77999990000", active: false } });
    expect((await hit("abc234")).status).toBe(404);
  });
});
