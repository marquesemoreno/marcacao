import Link from "next/link";
import { Mail, ShieldCheck } from "lucide-react";
import { DEMO_PATH, LOGIN_PATH, salesWhatsappUrl } from "@/lib/site-links";

const productLinks = [
  { label: "Atendimento omnichannel", href: "/#atendimento" },
  { label: "Recepção, senhas e TV", href: "/#recepcao" },
  { label: "IA e marketing", href: "/#ia" },
  { label: "Financeiro e BPO", href: "/#financeiro" },
];

const legalLinks = [
  { label: "Termos de uso", href: "/termos" },
  { label: "Política de privacidade", href: "/privacidade" },
  { label: "Exclusão de dados", href: "/exclusao-de-dados" },
  { label: "Verificar atestado LGPD", href: "/verificar-atestado" },
];

export function SiteFooter() {
  return (
    <footer className="bg-slate-900 text-slate-400 print:hidden">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-14 sm:px-6 md:grid-cols-4">
        <div className="md:col-span-2 flex flex-col gap-3">
          <span className="text-xl font-semibold tracking-tight text-white">
            Conecta <span className="text-emerald-400">Saúde</span>
          </span>
          <p className="max-w-sm text-sm leading-relaxed">
            CRM de atendimento omnichannel, automação com IA, gestão de recepção e financeiro para clínicas e consultórios.
          </p>
          <a href="mailto:suporte@tivdc.com.br" className="inline-flex items-center gap-2 text-sm hover:text-white">
            <Mail className="size-4 text-emerald-400" /> suporte@tivdc.com.br
          </a>
          <span className="inline-flex items-center gap-2 text-sm">
            <ShieldCheck className="size-4 text-emerald-400" /> Dados de saúde tratados conforme a LGPD
          </span>
        </div>

        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-white">Plataforma</h3>
          {productLinks.map((l) => (
            <Link key={l.href} href={l.href} className="text-sm hover:text-white">
              {l.label}
            </Link>
          ))}
          <Link href={DEMO_PATH} className="text-sm font-semibold text-emerald-400 hover:text-emerald-300">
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
      <div className="border-t border-slate-800">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs sm:flex-row sm:px-6">
          <p>© {new Date().getFullYear()} Conecta Saúde. Todos os direitos reservados.</p>
          <p>
            Desenvolvido pela <span className="font-semibold text-slate-300">TIVDC</span>.
          </p>
        </div>
      </div>
    </footer>
  );
}
