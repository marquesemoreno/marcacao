import Image from "next/image";
import Link from "next/link";
import { CalendarCheck, Check, ClipboardList, FileLock2, KeyRound, Lock, MessageCircle, ShieldCheck, Sparkles, type LucideIcon } from "lucide-react";
import { Depth, Reveal } from "@/components/public/landing/motion";
import { DayJourney } from "@/components/public/landing/day-journey";
import { HeroStage } from "@/components/public/landing/hero-stage";
import { ProductTour } from "@/components/public/landing/product-tour";
import { Scene } from "@/components/public/landing/scene3d";
import { Token3D } from "@/components/public/landing/token3d";
import { VideoFacade } from "@/components/public/landing/video-facade";
import { DEMO_PATH, LOGIN_PATH, salesWhatsappUrl } from "@/lib/site-links";
import { SITE_URL } from "@/lib/site-url";

/** Vitrine SaaS B2B (redesenho de 05/12/2026, regras da skill hallmark adaptadas ao DESIGN.md).
 * Fala só com donos e gestores de clínica; o marketplace de pacientes está desligado.
 * Imagens e vídeos vêm da clínica demo (scripts/site-media.sh). Sem números de resultado
 * até haver dado real autorizado; preços aprovados em site/index.html.
 * 16/12/2026: marca nova (Floresta, Verde Conecta, Coral só em detalhe; títulos em Geist), mídia
 * do design novo (vídeos de 15/12) e cenas 3D que reagem ao scroll e ao mouse (scene3d.tsx). */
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
        className={`inline-flex h-12 items-center rounded-full bg-slate-100 px-6 text-sm font-semibold text-[#0B2417] transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 ${FOCUS}`}
      >
        Falar com especialista
      </a>
      <Link
        href={LOGIN_PATH}
        className={`rounded-full px-2 text-sm font-medium text-slate-600 underline-offset-4 hover:text-[#0B2417] hover:underline dark:text-slate-400 dark:hover:text-white ${FOCUS}`}
      >
        Acessar plataforma
      </Link>
    </div>
  );
}

function SectionHead({ title, text, id }: { title: string; text?: string; id: string }) {
  return (
    <Reveal className="flex max-w-2xl flex-col gap-3">
      <h2 id={id} className="font-display text-3xl font-semibold tracking-tight text-[#0B2417] text-balance sm:text-4xl dark:text-slate-100">
        {title}
      </h2>
      {text && <p className="text-lg leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>}
    </Reveal>
  );
}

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
    url: SITE_URL,
    logo: `${SITE_URL}/icon.svg`,
    email: "suporte@tivdc.com.br",
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Conecta Saúde",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description: metadata.description,
    url: SITE_URL,
    inLanguage: "pt-BR",
    audience: { "@type": "BusinessAudience", audienceType: "Clínicas e consultórios" },
    publisher: { "@type": "Organization", name: "Conecta Saúde", url: SITE_URL },
    offers: [
      { name: "Essencial", price: 497 },
      { name: "Completo", price: 797 },
    ].map((o) => ({
      "@type": "Offer",
      name: o.name,
      price: String(o.price),
      priceCurrency: "BRL",
      url: `${SITE_URL}/#planos`,
      // Valor mensal por clínica: sem isso buscadores e IAs citam "R$ 497" sem o "/mês".
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price: o.price,
        priceCurrency: "BRL",
        referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitCode: "MON" },
      },
    })),
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  },
];

export default function HomePage() {
  return (
    <main className="flex flex-col overflow-x-clip bg-[#F6F7F5] dark:bg-slate-950">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* Abertura */}
      <section
        aria-labelledby="titulo"
        className="bg-white bg-[radial-gradient(60rem_30rem_at_50%_-10%,#DDF3E8,transparent_70%)] dark:bg-slate-900 dark:bg-[radial-gradient(60rem_30rem_at_50%_-10%,rgb(4_134_94/0.25),transparent_70%)]"
      >
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-14 px-4 pb-28 pt-14 sm:px-6 sm:gap-16 sm:pt-20">
          <div className="flex max-w-3xl flex-col items-center gap-5 text-center">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1.5 text-xs font-medium text-[#036B4B] shadow-xs ring-1 ring-[#0B2417]/5 dark:bg-white/[0.06] dark:text-[#3DDC97] dark:ring-white/10">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-[#E5553A]" />
              WhatsApp oficial, Instagram e IA para clínicas
            </span>
            <h1
              id="titulo"
              className="min-w-0 font-display text-5xl font-semibold tracking-tight text-[#0B2417] text-balance [overflow-wrap:break-word] sm:text-7xl dark:text-slate-100"
            >
              O WhatsApp da sua clínica, sem paciente esquecido.
            </h1>
            <p className="max-w-xl text-lg text-slate-600 text-balance sm:text-xl dark:text-slate-400">
              Conversas do WhatsApp e do Instagram, agenda, confirmação de consultas e IA num só lugar, para a recepção inteira.
            </p>
            <Ctas origin="hero" />
          </div>
          <HeroStage />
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

      {/* Um dia na recepção: palco 3D preso na tela no desktop */}
      <section id="recepcao" aria-labelledby="recepcao-titulo" className="scroll-mt-20 bg-white dark:bg-slate-900">
        <DayJourney />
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
                  <h3 className="text-base font-semibold text-[#0B2417] dark:text-slate-100">{j.title}</h3>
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
          <Scene className="float-scene relative">
            <div className="float-group relative">
              <Image
                src="/site/img/acessos.webp"
                width={1440}
                height={810}
            alt="Tela Acessos a pacientes: lista de quem abriu cada conversa e ficha, com data, hora e ação"
            sizes="(min-width: 1024px) 640px, 100vw"
                className="w-full rounded-[1.25rem] bg-white shadow-2xl shadow-[#0B2417]/15 ring-1 ring-[#0B2417]/5"
              />
              <Token3D
                icon={ShieldCheck}
                tone="floresta"
                size={84}
                depth={20}
                style={{ left: "-6%", top: "-14%", transform: "translateZ(160px)" }}
                spin="rotateY(calc(var(--p) * 300deg - 150deg + var(--mx, 0) * 30deg)) rotateX(calc(12deg + var(--my, 0) * -20deg))"
              />
              <Token3D
                icon={Lock}
                tone="verde"
                size={56}
                className="hidden sm:block"
                style={{ right: "4%", bottom: "-10%", transform: "translateZ(220px)" }}
                spin="rotateY(calc(var(--p) * -360deg + var(--mx, 0) * 30deg)) rotateX(calc(-14deg + var(--my, 0) * -20deg))"
              />
              <Token3D
                icon={KeyRound}
                tone="menta"
                size={46}
                className="hidden sm:block"
                style={{ left: "58%", top: "-11%", transform: "translateZ(110px)" }}
                spin="rotateY(calc(var(--p) * 420deg + var(--mx, 0) * 30deg)) rotateX(calc(18deg + var(--my, 0) * -20deg))"
              />
            </div>
          </Scene>
          <div className="flex flex-col gap-8">
            <SectionHead id="seguranca-titulo" title="Dado de saúde tratado como dado de saúde." />
            <ul className="flex flex-col gap-5">
              {security.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex gap-4">
                  <span className="flex size-10 flex-none items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-[#0B2417] dark:text-slate-100">{title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Apresentação narrada */}
      <section id="apresentacao" aria-labelledby="apresentacao-titulo" className="scroll-mt-20 bg-[#0B2417] bg-[radial-gradient(50rem_28rem_at_50%_0%,#1d4a33,transparent_70%)]">
        <div className="mx-auto flex max-w-5xl flex-col items-center gap-10 px-4 py-20 text-center sm:px-6">
          <div className="flex max-w-2xl flex-col gap-3">
            <h2 id="apresentacao-titulo" className="font-display text-3xl font-semibold tracking-tight text-white text-balance sm:text-4xl">
              O Conecta Saúde em 1 minuto.
            </h2>
            <p className="text-lg text-emerald-50/70">Com narração e legenda.</p>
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
                  <h3 className="text-xl font-semibold text-[#0B2417] dark:text-slate-100">{p.name}</h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{p.for}</p>
                </div>
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-4xl font-semibold tracking-tight text-[#0B2417] dark:text-slate-100">{p.price}</span>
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
                  className={`inline-flex h-11 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-[#0B2417] transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 ${FOCUS}`}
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
                <summary className={`flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 text-base font-semibold text-[#0B2417] dark:text-slate-100 [&::-webkit-details-marker]:hidden ${FOCUS}`}>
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
        <Scene className="float-scene relative mx-auto max-w-4xl">
        <div className="float-group relative mx-auto flex max-w-3xl flex-col items-center gap-6 px-4 py-28 text-center sm:px-6">
          <Token3D
            icon={MessageCircle}
            tone="verde"
            size={64}
            style={{ left: "2%", top: "14%", transform: "translateZ(120px)" }}
            spin="rotateY(calc(var(--p) * 420deg + var(--mx, 0) * 30deg)) rotateX(calc(14deg + var(--my, 0) * -20deg))"
          />
          <Token3D
            icon={CalendarCheck}
            tone="menta"
            size={54}
            className="hidden sm:block"
            style={{ right: "4%", top: "8%", transform: "translateZ(80px)" }}
            spin="rotateY(calc(var(--p) * -380deg + var(--mx, 0) * 30deg)) rotateX(calc(-12deg + var(--my, 0) * -20deg))"
          />
          <Token3D
            icon={Sparkles}
            tone="floresta"
            size={58}
            className="hidden sm:block"
            style={{ left: "10%", bottom: "6%", transform: "translateZ(60px)" }}
            spin="rotateY(calc(var(--p) * 300deg + var(--mx, 0) * 30deg)) rotateX(calc(20deg + var(--my, 0) * -20deg))"
          />
          <Token3D
            icon={Check}
            tone="coral"
            size={40}
            style={{ right: "12%", bottom: "12%", transform: "translateZ(140px)" }}
            spin="rotateY(calc(var(--p) * -520deg + var(--mx, 0) * 30deg)) rotateX(calc(-16deg + var(--my, 0) * -20deg))"
          />
          <h2 id="final-titulo" className="relative font-display text-3xl font-semibold tracking-tight text-[#0B2417] text-balance sm:text-4xl dark:text-slate-100">
            Veja com a rotina da sua clínica.
          </h2>
          <p className="text-base text-slate-600 dark:text-slate-400">
            Um especialista mostra o sistema em 30 minutos e monta com você o plano de implantação.
          </p>
          <Ctas origin="rodape-cta" />
        </div>
        </Scene>
      </section>
    </main>
  );
}
