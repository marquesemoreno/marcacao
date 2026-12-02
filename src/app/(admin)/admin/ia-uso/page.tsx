import { getUsoIaAdmin } from "@/actions/admin-ai-uso";
import { AiUsoAdmin } from "@/components/admin/ai-uso-admin";

export const metadata = { title: "Consumo de IA" };
export const dynamic = "force-dynamic";

export default async function AdminAiUsoPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const d = await getUsoIaAdmin(mes);
  const [y, m] = d.mes.split("-").map(Number);
  const atual = new Date(Date.now() - 3 * 3600_000);
  const meses = Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(atual.getUTCFullYear(), atual.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  if (!meses.includes(d.mes)) meses.push(`${y}-${String(m).padStart(2, "0")}`);
  return <AiUsoAdmin {...d} meses={meses} />;
}
