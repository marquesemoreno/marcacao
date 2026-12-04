import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Bot,
  CalendarDays,
  ClipboardList,
  FileLock2,
  Camera,
  KanbanSquare,
  Landmark,
  Megaphone,
  MessageCircle,
  MonitorPlay,
  Receipt,
  Repeat,
  ShieldCheck,
  Sparkles,
  Ticket,
  type LucideIcon,
} from "lucide-react";
import { DEMO_PATH, LOGIN_PATH, salesWhatsappUrl } from "@/lib/site-links";

/** Vitrine SaaS B2B (dez/2026): fala só com donos, gestores e consultórios. O marketplace de
 * pacientes (busca, catálogo, clínicas credenciadas) saiu do ar — ver next.config.mjs. */
export const metadata = {
  title: "Conecta Saúde | CRM de atendimento, IA e gestão para clínicas",
  description:
    "WhatsApp, Instagram, IA, recepção com senhas e TV, disparos e financeiro/BPO em uma só plataforma para clínicas e consultórios.",
};

type Feature = { icon: LucideIcon; title: string; text: string };

const pillars: { id: string; eyebrow: string; title: string; text: string; features: Feature[] }[] = [
  {
    id: "atendimento",
    eyebrow: "CRM de atendimento omnichannel",
    title: "Toda conversa da clínica em uma só caixa de entrada.",
    text: "WhatsApp oficial e Instagram Direct chegam juntos, com a agenda e o histórico do paciente ao lado. A equipe vê quem atende quem, e nenhum contato fica sem resposta.",
    features: [
      { icon: MessageCircle, title: "Chat da equipe toda", text: "Vários atendentes no mesmo número, com respostas rápidas, transferência e fila de espera." },
      { icon: Camera, title: "Instagram Direct", text: "As mensagens do perfil da clínica entram no mesmo chat do WhatsApp." },
      { icon: KanbanSquare, title: "Funil e etiquetas", text: "Do primeiro contato ao agendamento, com motivos de perda e acompanhamento de orçamentos." },
    ],
  },
  {
    id: "recepcao",
    eyebrow: "Gestão de recepção",
    title: "Do lembrete à sala do médico, sem fila no balcão.",
    text: "A agenda interna conversa com o sistema da clínica. O paciente confirma, preenche a ficha em casa, avisa que chegou e acompanha a senha pelo celular.",
    features: [
      { icon: CalendarDays, title: "Agenda e confirmações", text: "Lembretes na véspera, confirmação em um toque e remarcação entendida pela IA." },
      { icon: Ticket, title: "Senhas e totem", text: "Fila por serviço, chegada por QR code e posição da senha no celular do paciente." },
      { icon: MonitorPlay, title: "Painel de chamada na TV", text: "Qualquer TV vira painel com voz e aviso sonoro, sem equipamento extra." },
    ],
  },
  {
    id: "ia",
    eyebrow: "Automação com IA e marketing",
    title: "A IA cuida do repetitivo. A equipe cuida das pessoas.",
    text: "Respostas fora do horário, leitura das confirmações, copiloto da recepção e assistentes de anúncios — sempre com travas para não dar diagnóstico nem prometer resultado.",
    features: [
      { icon: Bot, title: "Copiloto da recepção", text: "Pergunte em português e ele consulta a agenda, sugere a resposta e só age com sua confirmação." },
      { icon: Repeat, title: "Régua automática", text: "Pós-consulta, retorno, reativação e aniversário, respeitando o consentimento de cada paciente." },
      { icon: Megaphone, title: "Assistente de anúncios", text: "Campanhas de Google Ads e Meta Ads montadas com o perfil da clínica, dentro das regras do CFM." },
    ],
  },
  {
    id: "financeiro",
    eyebrow: "Financeiro e BPO — rumo ao ERP de saúde",
    title: "O dono entende o caixa sem precisar ser contador.",
    text: "Contas a pagar e a receber, conciliação bancária, DRE e caixa dos próximos 30 dias, com a opção de terceirizar a rotina para um BPO financeiro.",
    features: [
      { icon: Landmark, title: "Contas e conciliação", text: "Lançamentos com rateio por centro de custo e conciliação do extrato." },
      { icon: BarChart3, title: "BI para o dono", text: "DRE em cascata, ponto de equilíbrio, faturamento e ocupação de salas." },
      { icon: Receipt, title: "Precificação e impostos", text: "Preço de consultas e procedimentos considerando o regime tributário da clínica." },
    ],
  },
];

const security: Feature[] = [
  { icon: ShieldCheck, title: "Isolamento por clínica", text: "Cada clínica vê só os seus pacientes, com perfis de gestão e recepção." },
  { icon: ClipboardList, title: "Registro de acessos", text: "Quem abriu qual conversa, ficha ou cadastro, e quando." },
  { icon: FileLock2, title: "Consentimento e exclusão", text: "Consentimento de marketing por canal e atendimento aos pedidos do titular." },
];

function FeatureCard({ icon: Icon, title, text }: Feature) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white p-6 dark:bg-slate-900">
      <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
        <Icon className="size-5" />
      </span>
      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>
    </div>
  );
}

function Ctas({ origin }: { origin: string }) {
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row">
      <Link
        href={DEMO_PATH}
        className="inline-flex h-12 items-center gap-2 rounded-full bg-emerald-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
      >
        Solicitar demonstração <ArrowRight className="size-4" />
      </Link>
      <a
        href={salesWhatsappUrl(origin)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-12 items-center rounded-full bg-white px-6 text-sm font-semibold text-slate-900 ring-1 ring-slate-300 transition-colors hover:bg-slate-50"
      >
        Falar com especialista
      </a>
      <Link href={LOGIN_PATH} className="px-2 text-sm font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline">
        Acessar plataforma
      </Link>
    </div>
  );
}

export default function HomePage() {
  return (
    <main className="flex flex-col bg-slate-100 dark:bg-slate-950">
      <section className="bg-white dark:bg-slate-900">
        <div className="mx-auto flex max-w-4xl flex-col items-center gap-6 px-4 py-20 text-center sm:px-6 sm:py-28">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-4 py-1.5 text-sm font-medium text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
            <Sparkles className="size-4" /> Para donos de clínicas, gestores e consultórios
          </span>
          <h1 className="text-4xl font-semibold tracking-tight text-slate-900 text-balance sm:text-6xl dark:text-slate-100">
            Atendimento, recepção e financeiro da sua clínica em uma só plataforma.
          </h1>
          <p className="max-w-2xl text-lg text-slate-600 text-balance dark:text-slate-400">
            CRM omnichannel com WhatsApp e Instagram, automação com IA, senhas e painel de chamada, disparos e gestão
            financeira — feito para quem atende gente o dia inteiro.
          </p>
          <Ctas origin="hero" />
        </div>
      </section>

      {pillars.map((p) => (
        <section key={p.id} id={p.id} className="scroll-mt-20">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{p.eyebrow}</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 text-balance dark:text-slate-100">{p.title}</h2>
              <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-slate-400">{p.text}</p>
            </div>
            <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
              {p.features.map((f) => (
                <FeatureCard key={f.title} {...f} />
              ))}
            </div>
          </div>
        </section>
      ))}

      <section id="seguranca" className="scroll-mt-20 bg-white dark:bg-slate-900">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Segurança e LGPD</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">Dado de saúde tratado como dado de saúde.</h2>
          </div>
          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3 [&>div]:bg-slate-100 dark:[&>div]:bg-slate-800">
            {security.map((f) => (
              <FeatureCard key={f.title} {...f} />
            ))}
          </div>
        </div>
      </section>

      <section>
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-6 px-4 py-20 text-center sm:px-6">
          <h2 className="text-3xl font-semibold tracking-tight text-slate-900 text-balance dark:text-slate-100">
            Veja a plataforma funcionando com a rotina da sua clínica.
          </h2>
          <p className="text-base text-slate-600 dark:text-slate-400">
            Um especialista mostra o sistema em uma conversa de 30 minutos e monta com você o plano de implantação.
          </p>
          <Ctas origin="rodape-cta" />
        </div>
      </section>
    </main>
  );
}
