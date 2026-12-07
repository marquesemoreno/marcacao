import Image from "next/image";
import { BarChart3, MessageCircle, Ticket } from "lucide-react";
import { PartnerLeadForm } from "@/components/public/partner-lead-form";
import { salesWhatsappUrl } from "@/lib/site-links";

/** Formulário "Solicitar demonstração" (antes /seja-parceiro). Grava em PartnerLead, que o
 * admin vê em /admin/leads ("Leads B2B"). O campo `neighborhood` guarda a cidade. */
export const metadata = {
  title: "Solicitar demonstração | Conecta Saúde",
  description: "Agende uma demonstração do CRM de atendimento, IA e gestão para clínicas Conecta Saúde.",
};

const highlights = [
  { icon: MessageCircle, text: "Chat de WhatsApp e Instagram para a equipe toda" },
  { icon: Ticket, text: "Recepção com confirmações, senhas e painel na TV" },
  { icon: BarChart3, text: "Relatórios, disparos e a origem de cada paciente" },
];

export default function DemoRequestPage() {
  return (
    <main className="bg-slate-100 dark:bg-slate-950">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          <h1 className="text-4xl font-semibold tracking-tight text-slate-900 text-balance dark:text-slate-100">
            Veja o Conecta Saúde com a rotina da sua clínica.
          </h1>
          <p className="text-base leading-relaxed text-slate-600 dark:text-slate-400">
            A demonstração é gratuita. Conte um pouco sobre a clínica: um especialista entra em contato pelo WhatsApp ou e-mail para marcar uma
            conversa de 30 minutos.
          </p>
          <ul className="flex flex-col gap-3">
            {highlights.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300">
                <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
          <Image
            src="/site/img/hero-poster.webp"
            width={1280}
            height={720}
            alt="Chat do Conecta Saúde com a fila de conversas e a ficha do paciente"
            sizes="(min-width: 1024px) 560px, 100vw"
            className="w-full rounded-[1.25rem] bg-slate-900 shadow-xl shadow-slate-900/15"
          />
          <a
            href={salesWhatsappUrl("demonstracao")}
            target="_blank"
            rel="noopener noreferrer"
            className="w-fit rounded text-sm font-semibold text-emerald-700 underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:text-emerald-400"
          >
            Prefere falar agora? Fale com um especialista no WhatsApp
          </a>
        </div>
        <PartnerLeadForm />
      </div>
    </main>
  );
}
