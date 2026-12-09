import { IndicationsApp } from "@/components/clinic/indications-app";

export const metadata = { title: "Indicações" };
export const dynamic = "force-dynamic";

/** Funil clínico: exames, procedimentos e cirurgias indicados que o paciente ainda não fez. */
export default function IndicationsPage() {
  return <IndicationsApp />;
}
