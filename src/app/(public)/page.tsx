import Image from "next/image";
import Link from "next/link";
import { CalendarCheck, Check, ClipboardList, FileLock2, MessageCircle, ShieldCheck, type LucideIcon } from "lucide-react";
import { Depth, Reveal } from "@/components/public/landing/motion";
import { layer } from "@/components/public/landing/motion-layer";
import { PreviewVideo } from "@/components/public/landing/preview-video";
import { ProductTour } from "@/components/public/landing/product-tour";
import { VideoFacade } from "@/components/public/landing/video-facade";
import { DEMO_PATH, LOGIN_PATH, salesWhatsappUrl } from "@/lib/site-links";

/** Vitrine SaaS B2B (redesenho de 05/12/2026, regras da skill hallmark adaptadas ao DESIGN.md).
 * Fala só com donos e gestores de clínica; o marketplace de pacientes está desligado.
 * Imagens e vídeos vêm da clínica demo (scripts/site-media.sh). Sem números de resultado
 * até haver dado real autorizado; preços aprovados em site/index.html. */
export const metadata = {
  title: "Conecta Saúde | CRM com WhatsApp e IA para clínicas",
  description:
    "WhatsApp oficial, Instagram, IA, confirmação de consultas, senhas e painel na TV para clínicas. Valor fixo por clínica, sem cobrança por usuário.",
  alternates: { canonical: "/" },
};

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600";

function Ctas({ origin, center = true }: { origin: string; center?: boolean }) {
  return (
    <div className={`flex flex-col gap-3 sm:flex-row sm:items-center ${center ? "items-center justify-center" : "items-start"}`}>
      <Link
        href={DEMO_PATH}
        className={`inline-flex h-12 items-center rounded-full bg-emerald-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 ${FOCUS}`}
      >
        Solicitar demonstração
      </Link>
      <a
        href={salesWhatsappUrl(origin)}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex h-12 items-center rounded-full bg-slate-100 px-6 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 ${FOCUS}`}
      >
        Falar com especialista
      </a>
      <Link
        href={LOGIN_PATH}
        className={`rounded-full px-2 text-sm font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-white ${FOCUS}`}
      >
        Acessar plataforma
      </Link>
    </div>
  );
}

function SectionHead({ title, text, id }: { title: string; text?: string; id: string }) {
  return (
    <Reveal className="flex max-w-2xl flex-col gap-3">
      <h2 id={id} className="text-3xl font-semibold tracking-tight text-slate-900 text-balance sm:text-4xl dark:text-slate-100">
        {title}
      </h2>
      {text && <p className="text-lg leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>}
    </Reveal>
  );
}

const day = [
  {
    src: "/site/img/dia-confirma.webp",
    w: 1280,
    h: 720,
    alt: "Conversa no Chat: lembrete da consulta enviado na véspera e o paciente respondendo que confirma",
    title: "Na véspera",
    text: "O paciente recebe o lembrete e confirma pelo WhatsApp.",
  },
  {
    src: "/site/img/dia-cheguei.webp",
    w: 420,
    h: 911,
    alt: "Tela do celular do paciente com o botão Cheguei e a ficha antes da consulta",
    title: "Na chegada",
    text: "Avisa pelo celular que chegou e preenche a ficha antes de entrar.",
  },
  {
    src: "/site/img/dia-tv.webp",
    w: 1280,
    h: 720,
    alt: "Painel de chamada na TV da sala de espera mostrando o nome do paciente, o consultório e as últimas chamadas",
    title: "Na chamada",
    text: "A recepção chama e a TV da sala de espera mostra o nome e a sala.",
  },
];

const services = [
  "Site da clínica",
  "Google Ads",
  "Meta Ads (Facebook e Instagram)",
  "Google Meu Negócio",
  "Instagram da clínica",
  "WhatsApp oficial e ligação com o sistema da clínica",
];

const journey = [
  { title: "Origem", text: "Anúncio, site, Google, Instagram ou indicação: cada contato chega marcado com a sua origem." },
  { title: "Conversa", text: "WhatsApp ou Direct na mesma fila, com o histórico do paciente ao lado." },
  { title: "Consulta", text: "Agendamento, lembrete, chegada e chamada, tudo registrado." },
  { title: "Retorno", text: "Régua de retorno e relatório por campanha mostram o que trouxe cada paciente." },
];

const security: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: ShieldCheck, title: "Isolamento por clínica", text: "Cada clínica vê só os seus pacientes, com perfis de gestão e de recepção." },
  { icon: ClipboardList, title: "Registro de acessos", text: "Quem abriu qual conversa, ficha ou cadastro, e quando." },
  { icon: FileLock2, title: "Consentimento e titular", text: "Consentimento de marketing por canal, exportação e exclusão dos dados a pedido do paciente." },
];

const plans = [
  {
    name: "Essencial",
    for: "Para organizar o atendimento.",
    price: "R$ 497",
    unit: "/mês por clínica",
    origin: "planos-essencial",
    items: [
      "Chat do WhatsApp para a equipe toda",
      "CRM com etapas e etiquetas",
      "Agenda ligada ao sistema da clínica",
      "Lembretes e confirmação de consulta",
      "Relatórios de atendimento",
      "1.000 respostas de IA por mês inclusas",
    ],
  },
  {
    name: "Completo",
    for: "Para cuidar da jornada inteira do paciente.",
    price: "R$ 797",
    unit: "/mês por clínica",
    origin: "planos-completo",
    items: [
      "Tudo do Essencial",
      "Ficha prévia, chegada por QR e senhas",
      "Painel de chamada na TV",
      "Régua de retorno, aniversário e reativação",
      "Acompanhamento de orçamentos",
      "Disparos e Instagram Direct",
      "3.000 respostas de IA por mês inclusas",
    ],
  },
  {
    name: "Rede",
    for: "Para grupos com várias unidades.",
    price: "Sob consulta",
    unit: "valor por unidade com desconto",
    origin: "planos-rede",
    items: ["Tudo do Completo", "Relatórios consolidados da rede", "Implantação acompanhada em cada unidade", "Franquia de IA compartilhada"],
  },
];

const faq = [
  {
    q: "Preciso trocar o sistema da minha clínica?",
    a: "Não. O Conecta Saúde trabalha junto do sistema de agenda que a clínica já usa. A ligação entre os dois é avaliada e feita na implantação.",
  },
  {
    q: "Usa o WhatsApp oficial?",
    a: "Sim, a API oficial do WhatsApp, da Meta. As mensagens cobradas pela Meta, assim como SMS e e-mail, são pagas só pelo que a clínica usar.",
  },
  {
    q: "A IA responde sozinha os pacientes?",
    a: "Ela sugere respostas à equipe, entende as confirmações e pode atender fora do horário. Tem travas para não dar diagnóstico, indicar remédio nem prometer resultado.",
  },
  {
    q: "Quanto custa a implantação?",
    a: "Depende do que a clínica precisa: só a configuração do sistema, ou também site, anúncios no Google e na Meta, Google Meu Negócio e Instagram. O valor é combinado na demonstração.",
  },
  {
    q: "Como fica a LGPD?",
    a: "Os dados de cada clínica ficam isolados, todo acesso a conversa e ficha é registrado, o consentimento de marketing é guardado por canal e o paciente pode pedir a cópia ou a exclusão dos seus dados.",
  },
  {
    q: "Pago por usuário?",
    a: "Não. O valor é fixo por clínica, e toda a equipe da recepção usa o sistema sem custo extra.",
  },
];

const jsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Conecta Saúde",
    url: "https://conectasaudevc.com.br",
    logo: "https://conectasaudevc.com.br/icon.svg",
    email: "suporte@tivdc.com.br",
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Conecta Saúde",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description: metadata.description,
    offers: [
      { "@type": "Offer", name: "Essencial", price: "497", priceCurrency: "BRL" },
      { "@type": "Offer", name: "Completo", price: "797", priceCurrency: "BRL" },
    ],
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  },
];

export default function HomePage() {
  return (
    <main className="flex flex-col overflow-x-clip bg-slate-100 dark:bg-slate-950">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* Abertura */}
      <section aria-labelledby="titulo" className="bg-white dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-10 px-4 pb-16 pt-14 sm:px-6 sm:pt-20">
          <div className="flex max-w-3xl flex-col items-center gap-5 text-center">
            <h1
              id="titulo"
              className="min-w-0 text-5xl font-semibold tracking-tight text-slate-900 text-balance [overflow-wrap:break-word] sm:text-7xl dark:text-slate-100"
            >
              Sua recepção, sem paciente esquecido.
            </h1>
            <p className="max-w-xl text-lg text-slate-600 text-balance sm:text-xl dark:text-slate-400">
              WhatsApp, Instagram, agenda e IA da sua clínica num só lugar.
            </p>
            <Ctas origin="hero" />
          </div>
          <Depth tilt={5} scrollTilt={9} className="relative isolate w-full max-w-5xl">
            <div
              aria-hidden="true"
              style={layer(-12, 24)}
              className="pointer-events-none absolute -inset-x-10 -bottom-10 top-10 -z-10 rounded-[3rem] bg-emerald-400/25 blur-3xl dark:bg-emerald-500/15"
            />
            <PreviewVideo
              name="hero"
              priority
              alt="Chat do Conecta Saúde: fila de atendimento com conversas de WhatsApp e Instagram, conversa aberta e ficha do paciente"
              sizes="(min-width: 1024px) 1024px, 100vw"
            />
            <div
              aria-hidden="true"
              style={layer(14, -40)}
              className="pointer-events-none absolute -left-10 top-1/3 hidden items-center gap-3 rounded-2xl bg-white/90 px-4 py-3 shadow-xl shadow-slate-900/15 ring-1 ring-slate-900/5 backdrop-blur lg:flex dark:bg-slate-800/90 dark:ring-white/10"
            >
              <span className="flex size-9 items-center justify-center rounded-full bg-emerald-600 text-white">
                <CalendarCheck className="size-4" />
              </span>
              <span className="text-left">
                <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">Consulta confirmada</span>
                <span className="block text-xs text-slate-600 dark:text-slate-300">Carolina respondeu ao lembrete</span>
              </span>
            </div>
            <div
              aria-hidden="true"
              style={layer(22, -70)}
              className="pointer-events-none absolute -right-8 bottom-16 hidden items-center gap-3 rounded-2xl bg-white/90 px-4 py-3 shadow-xl shadow-slate-900/15 ring-1 ring-slate-900/5 backdrop-blur lg:flex dark:bg-slate-800/90 dark:ring-white/10"
            >
              <span className="flex size-9 items-center justify-center rounded-full bg-slate-900 text-white dark:bg-white dark:text-slate-900">
                <MessageCircle className="size-4" />
              </span>
              <span className="text-left">
                <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">2 esperando você</span>
                <span className="block text-xs text-slate-600 dark:text-slate-300">WhatsApp e Instagram na mesma fila</span>
              </span>
            </div>
          </Depth>
        </div>
      </section>

      {/* Tour do produto */}
      <section id="produto" aria-labelledby="produto-titulo" className="scroll-mt-20">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-20 sm:px-6">
          <SectionHead
            id="produto-titulo"
            title="O que a sua equipe usa todo dia."
            text="Telas reais do sistema, gravadas na clínica de demonstração."
          />
          <Reveal>
            <ProductTour />
          </Reveal>
        </div>
      </section>

      {/* Um dia na recepção */}
      <section id="recepcao" aria-labelledby="recepcao-titulo" className="scroll-mt-20 bg-white dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-20 sm:px-6">
          <SectionHead
            id="recepcao-titulo"
            title="Do lembrete à sala do médico."
            text="O caminho do paciente no dia da consulta, sem fila no balcão."
          />
          <Reveal>
          <ol className="grid grid-cols-1 items-center gap-8 md:grid-cols-[minmax(0,1.6fr)_minmax(0,0.7fr)_minmax(0,1.6fr)]">
            {day.map((d) => (
              <li key={d.title} className="flex flex-col gap-4">
                <Depth tilt={5} scrollTilt={6} className={d.w < d.h ? "mx-auto w-full max-w-[16rem]" : "w-full"}>
                  <Image
                    src={d.src}
                    width={d.w}
                    height={d.h}
                    alt={d.alt}
                    sizes="(min-width: 768px) 40vw, 100vw"
                    className="w-full rounded-[1.25rem] bg-slate-900 shadow-xl shadow-slate-900/15"
                  />
                </Depth>
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{d.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{d.text}</p>
                </div>
              </li>
            ))}
          </ol>
          </Reveal>
        </div>
      </section>

      {/* Implantação e jornada */}
      <section id="implantacao" aria-labelledby="implantacao-titulo" className="scroll-mt-20">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2">
          <div className="flex flex-col gap-6">
            <SectionHead
              id="implantacao-titulo"
              title="Implantação sob medida, da primeira busca à consulta."
              text="Montamos o que faltar para o paciente encontrar a sua clínica e acompanhamos cada um, venha de onde vier."
            />
            <ul className="flex flex-wrap gap-2">
              {services.map((s) => (
                <li key={s} className="rounded-full bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-xs dark:bg-slate-900 dark:text-slate-200">
                  {s}
                </li>
              ))}
            </ul>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              O valor da implantação depende do que a clínica precisa e é combinado na demonstração.
            </p>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              A gestão da clínica pode conectar a própria conta do Google Ads e da Meta Ads ao painel para ver impressões,
              cliques e investimento por campanha e informar às plataformas quais cliques viraram agendamento — só o
              identificador do clique, nunca dado do paciente. Detalhes na{" "}
              <a href="/privacidade" className="underline">
                política de privacidade
              </a>
              .
            </p>
            <a
              href={salesWhatsappUrl("implantacao", "Olá! Quero saber da implantação do Conecta Saúde para a minha clínica.")}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex h-12 w-fit items-center rounded-full bg-emerald-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 ${FOCUS}`}
            >
              Falar com especialista
            </a>
          </div>
          <Reveal>
          <ol className="flex flex-col gap-3">
            {journey.map((j, i) => (
              <li key={j.title}>
              <Depth tilt={3} className="flex gap-4 rounded-2xl bg-white p-5 shadow-xs dark:bg-slate-900">
                <span className="flex size-9 flex-none items-center justify-center rounded-full bg-emerald-600 text-sm font-semibold text-white">
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{j.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{j.text}</p>
                </div>
              </Depth>
              </li>
            ))}
          </ol>
          </Reveal>
        </div>
      </section>

      {/* Segurança e LGPD */}
      <section id="seguranca" aria-labelledby="seguranca-titulo" className="scroll-mt-20 bg-white dark:bg-slate-900">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <Depth tilt={4} scrollTilt={7}>
          <Image
            src="/site/img/acessos.webp"
            width={1600}
            height={900}
            alt="Tela Acessos a pacientes: lista de quem abriu cada conversa e ficha, com data, hora e ação"
            sizes="(min-width: 1024px) 640px, 100vw"
            className="w-full rounded-[1.25rem] bg-slate-900 shadow-xl shadow-slate-900/15"
          />
          </Depth>
          <div className="flex flex-col gap-8">
            <SectionHead id="seguranca-titulo" title="Dado de saúde tratado como dado de saúde." />
            <ul className="flex flex-col gap-5">
              {security.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex gap-4">
                  <span className="flex size-10 flex-none items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Apresentação narrada */}
      <section id="apresentacao" aria-labelledby="apresentacao-titulo" className="scroll-mt-20 bg-slate-950">
        <div className="mx-auto flex max-w-5xl flex-col items-center gap-10 px-4 py-20 text-center sm:px-6">
          <div className="flex max-w-2xl flex-col gap-3">
            <h2 id="apresentacao-titulo" className="text-3xl font-semibold tracking-tight text-white text-balance sm:text-4xl">
              O Conecta Saúde em 1 minuto.
            </h2>
            <p className="text-lg text-slate-400">Com narração e legenda.</p>
          </div>
          <Depth tilt={3} scrollTilt={7} className="w-full">
            <VideoFacade />
          </Depth>
        </div>
      </section>

      {/* Planos */}
      <section id="planos" aria-labelledby="planos-titulo" className="scroll-mt-20">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-20 sm:px-6">
          <SectionHead
            id="planos-titulo"
            title="Um valor fixo por clínica."
            text="Sem cobrança por usuário: toda a equipe da recepção usa o sistema sem custo extra."
          />
          <Reveal className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {plans.map((p) => (
              <Depth key={p.name} tilt={3} className="flex flex-col gap-6 rounded-[1.75rem] bg-white p-7 shadow-xs dark:bg-slate-900">
                <div>
                  <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100">{p.name}</h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{p.for}</p>
                </div>
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{p.price}</span>
                  <span className="text-sm text-slate-600 dark:text-slate-400">{p.unit}</span>
                </p>
                <ul className="flex flex-1 flex-col gap-2.5">
                  {p.items.map((it) => (
                    <li key={it} className="flex gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                      <Check className="mt-0.5 size-4 flex-none text-emerald-600" aria-hidden="true" />
                      {it}
                    </li>
                  ))}
                </ul>
                <a
                  href={salesWhatsappUrl(p.origin, `Olá! Quero saber do plano ${p.name} do Conecta Saúde.`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex h-11 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 ${FOCUS}`}
                >
                  Falar sobre o {p.name}
                </a>
              </Depth>
            ))}
          </Reveal>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Implantação sob medida, orçada conforme o que a clínica precisa (veja{" "}
            <a href="#implantacao" className={`rounded font-medium text-emerald-700 underline underline-offset-4 dark:text-emerald-400 ${FOCUS}`}>
              implantação
            </a>
            ). Envios de terceiros (WhatsApp oficial, SMS e e-mail) são cobrados só pelo que a clínica usar.
          </p>
        </div>
      </section>

      {/* Perguntas e chamada final */}
      <section id="perguntas" aria-labelledby="perguntas-titulo" className="scroll-mt-20 bg-white dark:bg-slate-900">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <SectionHead id="perguntas-titulo" title="Perguntas de quem está avaliando." />
          <div className="flex flex-col gap-2">
            {faq.map((f) => (
              <details key={f.q} className="group rounded-2xl bg-slate-100 dark:bg-slate-800">
                <summary className={`flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 text-base font-semibold text-slate-900 dark:text-slate-100 [&::-webkit-details-marker]:hidden ${FOCUS}`}>
                  {f.q}
                  <span aria-hidden="true" className="text-xl leading-none text-slate-500 transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none">
                    +
                  </span>
                </summary>
                <p className="px-5 pb-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="final-titulo">
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-6 px-4 py-20 text-center sm:px-6">
          <h2 id="final-titulo" className="text-3xl font-semibold tracking-tight text-slate-900 text-balance sm:text-4xl dark:text-slate-100">
            Veja com a rotina da sua clínica.
          </h2>
          <p className="text-base text-slate-600 dark:text-slate-400">
            Um especialista mostra o sistema em 30 minutos e monta com você o plano de implantação.
          </p>
          <Ctas origin="rodape-cta" />
        </div>
      </section>
    </main>
  );
}
