/** Troca a foto de perfil do WhatsApp de TODOS os números pela imagem da marca.
 *
 * - Evolution: instância global (env) + cada WhatsappInstance de clínica → POST /chat/updateProfilePicture.
 * - API oficial: cada WhatsappCloudAccount ativa → upload (Resumable Upload) + whatsapp_business_profile.
 * Instâncias da clínica demo (demo.invalid) ficam de fora.
 *
 * Sem --confirmar só LISTA os números. Nada é alterado.
 *
 * Uso:
 *   npx tsx --conditions=react-server scripts/update-whatsapp-avatar.ts
 *   npx tsx --conditions=react-server scripts/update-whatsapp-avatar.ts --confirmar
 *   ... --imagem brand/logo/png/conecta-saude-avatar-whatsapp-640.jpg   (padrão)
 *   ... --somente "urolaser"   (só os números cujo rótulo contém o texto)
 */
import "dotenv/config";
import { readFileSync } from "fs";
import { PrismaClient } from "@prisma/client";
import { decryptToken } from "../src/lib/token-crypto";
import { uploadTemplateHeaderImage } from "../src/lib/whatsapp-cloud";
import { META_GRAPH_VERSION } from "../src/lib/meta-config";

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const CONFIRM = args.includes("--confirmar");
const iImg = args.indexOf("--imagem");
const IMAGE = iImg >= 0 ? args[iImg + 1] : "brand/logo/png/conecta-saude-avatar-whatsapp-640.jpg";
const MIME = IMAGE.endsWith(".png") ? "image/png" : "image/jpeg";
const iSo = args.indexOf("--somente");
const SOMENTE = iSo >= 0 ? args[iSo + 1].toLowerCase() : "";

type Alvo =
  | { tipo: "evolution"; rotulo: string; apiUrl: string; apiKey: string; instance: string }
  | { tipo: "cloud"; rotulo: string; phoneNumberId: string; token: string };

async function alvos(): Promise<Alvo[]> {
  const lista: Alvo[] = [];
  const gUrl = process.env.EVOLUTION_API_URL || process.env.WHATSAPP_API_URL || "https://evolution.tivdc.com.br";
  const gKey = process.env.EVOLUTION_API_KEY || process.env.WHATSAPP_API_KEY;
  const gInst = process.env.EVOLUTION_INSTANCE_NAME || process.env.WHATSAPP_INSTANCE_NAME || "TIVDC";
  if (gKey) lista.push({ tipo: "evolution", rotulo: `Evolution global (${gInst})`, apiUrl: gUrl, apiKey: gKey, instance: gInst });

  const inst = await prisma.whatsappInstance.findMany({ include: { clinic: { select: { tradeName: true } } } });
  for (const i of inst) {
    if (i.apiUrl.includes(".invalid")) continue; // clínica demo
    if (i.instanceName === gInst && i.apiUrl.replace(/\/$/, "") === gUrl.replace(/\/$/, "")) continue; // já na global
    lista.push({
      tipo: "evolution",
      rotulo: `Evolution ${i.clinic.tradeName} (${i.instanceName}, ${i.status})`,
      apiUrl: i.apiUrl,
      apiKey: decryptToken(i.apiKey),
      instance: i.instanceName,
    });
  }

  const cloud = await prisma.whatsappCloudAccount.findMany({
    where: { active: true },
    include: { clinic: { select: { tradeName: true } } },
  });
  for (const c of cloud) {
    // Coexistência: a foto é do app WhatsApp Business no celular; a Meta recusa pela API (#100).
    if (c.coexistence) {
      console.log(`  (pulado) API oficial ${c.clinic.tradeName}: coexistência, trocar a foto no app WhatsApp Business`);
      continue;
    }
    lista.push({
      tipo: "cloud",
      rotulo: `API oficial ${c.clinic.tradeName} (${c.displayPhoneNumber ?? c.phoneNumberId})`,
      phoneNumberId: c.phoneNumberId,
      token: decryptToken(c.accessToken),
    });
  }
  return lista;
}

async function trocarEvolution(a: Extract<Alvo, { tipo: "evolution" }>, bytes: Buffer) {
  const res = await fetch(`${a.apiUrl.replace(/\/$/, "")}/chat/updateProfilePicture/${a.instance}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: a.apiKey },
    body: JSON.stringify({ picture: bytes.toString("base64") }),
    signal: AbortSignal.timeout(30000),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${txt.slice(0, 200)}`);
}

async function trocarCloud(a: Extract<Alvo, { tipo: "cloud" }>, bytes: Buffer) {
  const up = await uploadTemplateHeaderImage(a.token, { bytes, mimeType: MIME, fileName: MIME === "image/png" ? "avatar.png" : "avatar.jpg" });
  if (!up.success) throw new Error(`upload: ${up.error}`);
  const res = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${a.phoneNumberId}/whatsapp_business_profile`, {
    method: "POST",
    headers: { Authorization: `Bearer ${a.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", profile_picture_handle: up.data.handle }),
    signal: AbortSignal.timeout(30000),
  });
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: { message?: string } };
  if (!res.ok || json.error) throw new Error(JSON.stringify(json.error ?? { status: res.status }));
}

async function main() {
  const bytes = readFileSync(IMAGE);
  const lista = (await alvos()).filter((a) => !SOMENTE || a.rotulo.toLowerCase().includes(SOMENTE));
  console.log(`Imagem: ${IMAGE} (${bytes.length} bytes)`);
  console.log(`${lista.length} número(s):`);
  for (const a of lista) console.log(`  - ${a.rotulo}`);
  if (!CONFIRM) {
    console.log("\nSimulação: nada foi alterado. Rode de novo com --confirmar para trocar as fotos.");
    return;
  }
  let falhas = 0;
  for (const a of lista) {
    try {
      if (a.tipo === "evolution") await trocarEvolution(a, bytes);
      else await trocarCloud(a, bytes);
      console.log(`OK     ${a.rotulo}`);
    } catch (e) {
      falhas++;
      console.log(`FALHOU ${a.rotulo}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (falhas) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
