import { listChatAutomations } from "@/actions/chat-automations";
import { prisma } from "@/lib/prisma";
import { AutomationsManagement } from "@/components/admin/automations-management";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminAutomationsPage() {
  const automations = await listChatAutomations();
  const clinics = await prisma.clinic.findMany({ select: { id: true, tradeName: true }, orderBy: { tradeName: "asc" } });

  return <AutomationsManagement automations={automations} clinics={clinics} />;
}
