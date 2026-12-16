"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Depth } from "@/components/public/landing/motion";
import { PreviewVideo } from "@/components/public/landing/preview-video";
import { DEMO_PATH } from "@/lib/site-links";

/** Tour do produto da home: uma aba por módulo, cada uma com a prévia gravada na clínica demo
 * (narracao/ → scripts/site-media.sh). Só o vídeo da aba aberta é baixado. */
const tabs = [
  {
    id: "chat",
    label: "Chat",
    title: "Toda conversa da clínica num lugar só.",
    text: "WhatsApp oficial e Instagram Direct chegam na mesma fila, com a ficha do paciente ao lado. O Copiloto sugere a resposta com o preço, o convênio e o horário da clínica.",
    alt: "Tela do Chat do Conecta Saúde com a fila de conversas, a conversa aberta e a ficha do paciente",
  },
  {
    id: "confirmacao",
    label: "Confirmação",
    title: "O paciente confirma e a agenda se atualiza.",
    text: "Na véspera, o lembrete sai pelo WhatsApp. Quem confirma muda de status sozinho; quem quer remarcar vai direto para a recepção.",
    alt: "Conversa com o lembrete da consulta e a resposta de confirmação do paciente",
  },
  {
    id: "recepcao",
    label: "Recepção",
    title: "Chegou, entrou na fila, foi chamado.",
    text: "A agenda do dia mostra quem está a caminho, quem chegou e há quanto tempo espera. A TV da sala de espera chama o paciente pelo nome, com voz.",
    alt: "Agenda do dia com a fila de chegada e o painel de chamada na TV",
  },
  {
    id: "crm",
    label: "CRM",
    title: "Do primeiro contato ao agendamento.",
    text: "Cada paciente numa etapa do funil, com a origem, o atendente e os orçamentos que ainda faltam cobrar.",
    alt: "Quadro do CRM com as etapas Novos, Em atendimento, Orçamento e Agendado",
  },
  {
    id: "disparos",
    label: "Disparos",
    title: "Campanhas e retornos dentro da LGPD.",
    text: "Campanhas por WhatsApp, SMS e e-mail só para quem deu consentimento, e uma régua que lembra o retorno e reativa quem sumiu.",
    alt: "Tela de Disparos com a criação de uma nova campanha",
  },
  {
    id: "relatorios",
    label: "Relatórios",
    title: "O dono vê o que aconteceu no atendimento.",
    text: "Conversas que viraram consulta, tempo de resposta, motivos de perda e satisfação dos pacientes, por período e por canal.",
    alt: "Relatório de atendimento com indicadores, funil e resumo gerado por IA",
  },
] as const;

export function ProductTour() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const tab = tabs[active];

  function onKey(e: React.KeyboardEvent) {
    const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = (active + delta + tabs.length) % tabs.length;
    setActive(next);
    refs.current[next]?.focus();
  }

  return (
    <div className="flex flex-col gap-8">
      <div
        role="tablist"
        aria-label="Módulos do Conecta Saúde"
        onKeyDown={onKey}
        className="mx-auto flex max-w-full gap-1 overflow-x-auto rounded-full bg-white p-1 shadow-xs [scrollbar-width:none] dark:bg-slate-900 [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`tour-tab-${t.id}`}
            aria-selected={i === active}
            aria-controls="tour-panel"
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={`h-10 flex-none rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
              i === active
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id="tour-panel" role="tabpanel" aria-labelledby={`tour-tab-${tab.id}`} className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)]">
        <div className="flex flex-col gap-4">
          <h3 className="font-display text-2xl font-semibold tracking-tight text-[#0B2417] text-balance dark:text-slate-100">{tab.title}</h3>
          <p className="text-base leading-relaxed text-slate-600 dark:text-slate-400">{tab.text}</p>
          <Link
            href={DEMO_PATH}
            className="w-fit rounded-full text-sm font-semibold text-emerald-700 hover:text-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:text-emerald-400"
          >
            Ver na demonstração
          </Link>
        </div>
        <Depth tilt={6} scrollTilt={8}>
          <div key={tab.id} className="tour-enter">
            <PreviewVideo name={tab.id} alt={tab.alt} sizes="(min-width: 1024px) 760px, 100vw" />
          </div>
        </Depth>
      </div>
    </div>
  );
}
