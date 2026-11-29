import { getBpoAdmin } from "@/actions/fin-admin";
import { BpoAdmin } from "@/components/admin/bpo-admin";

export const metadata = { title: "BPO financeiro" };
export const dynamic = "force-dynamic";

export default async function AdminBpoPage() {
  return <BpoAdmin data={await getBpoAdmin()} />;
}
