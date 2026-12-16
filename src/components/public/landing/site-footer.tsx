import Link from "next/link";
import { Mail, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { DEMO_PATH, LOGIN_PATH, salesWhatsappUrl } from "@/lib/site-links";

const productLinks = [
  { label: "Chat, confirmação e CRM", href: "/#produto" },
  { label: "Recepção, senhas e TV", href: "/#recepcao" },
  { label: "Implantação e jornada do paciente", href: "/#implantacao" },
  { label: "Planos", href: "/#planos" },
];

const legalLinks = [
  { label: "Termos de uso", href: "/termos" },
  { label: "Política de privacidade", href: "/privacidade" },
  { label: "Exclusão de dados", href: "/exclusao-de-dados" },
  { label: "Verificar atestado LGPD", href: "/verificar-atestado" },
];

/** Rodapé em Floresta com a versão branca do logo (brand/GUIA-DE-MARCA.md §7). */
export function SiteFooter() {
  return (
    <footer className="bg-[#0B2417] text-emerald-50/70 print:hidden">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-14 sm:px-6 md:grid-cols-4">
        <div className="md:col-span-2 flex flex-col gap-3">
          <Logo variant="white" size="md" className="self-start" />
          <p className="max-w-sm text-sm leading-relaxed">
            CRM de atendimento com WhatsApp e Instagram, IA e gestão de recepção para clínicas e consultórios.
          </p>
          <a href="mailto:suporte@tivdc.com.br" className="inline-flex items-center gap-2 text-sm hover:text-white">
            <Mail className="size-4 text-[#3DDC97]" /> suporte@tivdc.com.br
          </a>
          <span className="inline-flex items-center gap-2 text-sm">
            <ShieldCheck className="size-4 text-[#3DDC97]" /> Dados de saúde tratados conforme a LGPD
          </span>
        </div>

        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-white">Plataforma</h3>
          {productLinks.map((l) => (
            <Link key={l.href} href={l.href} className="text-sm hover:text-white">
              {l.label}
            </Link>
          ))}
          <Link href={DEMO_PATH} className="text-sm font-semibold text-[#3DDC97] hover:text-emerald-200">
            Solicitar demonstração
          </Link>
          <a href={salesWhatsappUrl("rodape")} target="_blank" rel="noopener noreferrer" className="text-sm hover:text-white">
            Falar com especialista
          </a>
          <Link href={LOGIN_PATH} className="text-sm hover:text-white">
            Acessar plataforma
          </Link>
        </div>

        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-white">Institucional</h3>
          {legalLinks.map((l) => (
            <Link key={l.href} href={l.href} className="text-sm hover:text-white">
              {l.label}
            </Link>
          ))}
        </div>
      </div>
      <div className="bg-black/20">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs sm:flex-row sm:px-6">
          <p>© {new Date().getFullYear()} Conecta Saúde. Todos os direitos reservados.</p>
          <p>
            Desenvolvido pela <span className="font-semibold text-white/90">TIVDC</span>.
          </p>
        </div>
      </div>
    </footer>
  );
}
