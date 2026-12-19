import "server-only";
import { randomBytes, randomInt } from "crypto";
import { prisma } from "@/lib/prisma";
import { hashPatientToken } from "@/lib/patient-token";
import { issueTvDisplay, recoverDisplayRaw } from "@/lib/tv-call-server";
import { clinicSlug, TV_PAIR_MINUTES } from "@/lib/tv-pair-code";

/** Teto de TVs esperando ao mesmo tempo, somando todas as clínicas: acima disso é script. */
const MAX_WAITING = 300;

/** Clínica do endereço /tv/<clinica>; null se não existir ou se duas tiverem o mesmo endereço. */
export async function clinicIdForSlug(slug: string): Promise<string | null> {
  if (!/^[a-z0-9-]{3,80}$/.test(slug)) return null;
  const rows = await prisma.clinic.findMany({ where: { active: true }, select: { id: true, name: true, tradeName: true } });
  const hits = rows.filter((c) => clinicSlug(c.tradeName || c.name) === slug);
  return hits.length === 1 ? hits[0].id : null;
}

/** A TV pede um código. null = fila de espera cheia. */
export async function startTvPairing(clinicId: string | null, now = new Date()): Promise<{ code: string; secret: string } | null> {
  await prisma.tvPairing.deleteMany({ where: { expiresAt: { lt: now } } });
  if ((await prisma.tvPairing.count()) >= MAX_WAITING) return null;
  const secret = randomBytes(32).toString("base64url");
  for (let i = 0; ; i++) {
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    try {
      await prisma.tvPairing.create({ data: { code, secretHash: hashPatientToken(secret), clinicId, expiresAt: new Date(now.getTime() + TV_PAIR_MINUTES * 60_000) } });
      return { code, secret };
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002" || i >= 4) throw e; // código repetido: sorteia outro
    }
  }
}

/** A TV pergunta, com o segredo dela, se já foi aprovada. */
export async function tvPairingStatus(secret: string, now = new Date()): Promise<{ state: "waiting" | "expired" } | { state: "ready"; token: string }> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) return { state: "expired" };
  const row = await prisma.tvPairing.findUnique({ where: { secretHash: hashPatientToken(secret) } });
  if (!row || row.expiresAt < now) return { state: "expired" };
  if (!row.displayId) return { state: "waiting" };
  const tv = await prisma.tvDisplay.findFirst({ where: { id: row.displayId, revokedAt: null } });
  const token = tv && recoverDisplayRaw(tv);
  return token ? { state: "ready", token } : { state: "expired" };
}

/** A clínica logada aprova o código que está na TV. null = código errado, vencido, já usado ou de outra clínica. */
export async function approveTvPairing(clinicId: string, code: string, name: string, now = new Date()): Promise<{ id: string } | null> {
  const open = { code, displayId: null, expiresAt: { gte: now }, OR: [{ clinicId: null }, { clinicId }] };
  if (!(await prisma.tvPairing.findFirst({ where: open, select: { id: true } }))) return null;
  const { id } = await issueTvDisplay(clinicId, name);
  const { count } = await prisma.tvPairing.updateMany({ where: open, data: { clinicId, displayId: id } });
  if (count) return { id };
  await prisma.tvDisplay.delete({ where: { id } }); // outra pessoa aprovou no mesmo instante
  return null;
}
