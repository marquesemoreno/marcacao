import "server-only";
import { getEvolutionConfig } from "@/lib/whatsapp";

/** Checagens de uma conexão — usadas pelo cron health-check (a cada 15 min) e pelo botão
 * "Testar" de Configurações › Conexões. Nunca devolvem token nem dado de paciente. */
export type CheckResult = { healthy: boolean; detail: string };

const TIMEOUT = 10000;

export async function checkEvolutionWhatsapp(clinicId: string): Promise<CheckResult> {
  const { apiUrl, apiKey, instanceName } = await getEvolutionConfig(clinicId);
  try {
    const res = await fetch(`${apiUrl!.replace(/\/$/, "")}/instance/connectionState/${instanceName}`, {
      headers: { apikey: apiKey! },
      signal: AbortSignal.timeout(TIMEOUT),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as { instance?: { state?: string } } | null;
    const state = data?.instance?.state ?? `HTTP ${res.status}`;
    return { healthy: state === "open", detail: `conexão: ${state}` };
  } catch {
    return { healthy: false, detail: "servidor da Evolution não respondeu" };
  }
}

export async function checkBridge(apiUrl: string): Promise<CheckResult> {
  try {
    const res = await fetch(`${apiUrl.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(TIMEOUT), cache: "no-store" });
    return { healthy: res.ok, detail: res.ok ? "online" : `HTTP ${res.status}` };
  } catch {
    return { healthy: false, detail: "sem resposta" };
  }
}

export async function checkInstagram(accessToken: string, expiresAt: Date | null): Promise<CheckResult> {
  if (expiresAt && expiresAt.getTime() - Date.now() < 7 * 86_400_000) {
    return { healthy: false, detail: `token vence em ${expiresAt.toLocaleDateString("pt-BR")} e não foi renovado` };
  }
  try {
    const res = await fetch("https://graph.instagram.com/v23.0/me?fields=user_id", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    return { healthy: res.ok, detail: res.ok ? "token válido" : `Meta recusou o token (HTTP ${res.status})` };
  } catch {
    return { healthy: false, detail: "Meta não respondeu" };
  }
}
