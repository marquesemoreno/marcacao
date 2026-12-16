"use client";

import { useRef, useState, type CSSProperties } from "react";
import Image from "next/image";
import { useScene } from "@/components/public/landing/scene3d";

/** "Do lembrete à sala do médico": no desktop o bloco fica preso na tela (sticky) e o scroll
 * atravessa as três telas em profundidade — a atual vem para a frente, a anterior passa pela
 * câmera e some, a próxima espera ao fundo. No celular e com movimento reduzido vira a lista
 * simples, com a imagem em cada passo. */
const day = [
  {
    src: "/site/img/dia-confirma.webp",
    w: 1280,
    h: 720,
    alt: "Conversa no Chat: lembrete da consulta enviado na véspera e o paciente respondendo que confirma",
    title: "Na véspera",
    text: "O paciente recebe o lembrete e confirma pelo WhatsApp. A agenda muda de status sozinha.",
  },
  {
    src: "/site/img/dia-cheguei.webp",
    w: 420,
    h: 911,
    alt: "Tela do celular do paciente com o botão Cheguei e a ficha antes da consulta",
    title: "Na chegada",
    text: "Avisa pelo celular que chegou e preenche a ficha antes de entrar. Sem fila no balcão.",
  },
  {
    src: "/site/img/dia-tv.webp",
    w: 1280,
    h: 720,
    alt: "Painel de chamada na TV da sala de espera mostrando o nome do paciente, o consultório e as últimas chamadas",
    title: "Na chamada",
    text: "A recepção chama e a TV da sala de espera mostra o nome e a sala, com voz.",
  },
];

const ease = (t: number) => t * t * (3 - 2 * t);

export function DayJourney() {
  const ref = useRef<HTMLDivElement>(null);
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const [step, setStep] = useState(0);
  const last = useRef(0);

  useScene(ref, "pin", 0, (p) => {
    // 0..2 com pausas em cada tela: só anda no miolo de cada terço do scroll.
    const x = Math.min(2, Math.max(0, p * 2.5 - 0.25));
    const k = Math.min(1, Math.floor(x));
    const f = x - k;
    const a = x >= 2 ? 2 : k + ease(Math.min(1, Math.max(0, (f - 0.2) / 0.6)));
    panels.current.forEach((el, i) => {
      if (!el) return;
      const d = i - a;
      const z = d >= 0 ? -d * 460 : -d * 620;
      const x3 = d >= 0 ? d * 30 : d * 12;
      const y3 = d >= 0 ? d * -7 : d * 26;
      const ry = d >= 0 ? d * -24 : d * 10;
      const o = d >= 0 ? 1 - d * 0.32 : 1 + d * 1.8;
      el.style.transform = `translate3d(${x3}%, ${y3}%, ${z}px) rotateY(${ry}deg)`;
      el.style.opacity = String(Math.max(0, Math.min(1, o)));
      el.style.visibility = o <= 0.01 ? "hidden" : "visible";
    });
    const s = Math.round(a);
    if (s !== last.current) {
      last.current = s;
      setStep(s);
    }
  });

  return (
    <div ref={ref} className="relative lg:motion-safe:h-[300vh]">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:motion-safe:sticky lg:motion-safe:top-0 lg:motion-safe:flex lg:motion-safe:h-screen lg:motion-safe:items-center lg:motion-safe:py-0">
        <div className="grid w-full grid-cols-1 gap-12 lg:motion-safe:grid-cols-[minmax(0,0.85fr)_minmax(0,1.5fr)] lg:motion-safe:items-center">
          <div className="flex flex-col gap-8">
            <div className="flex max-w-2xl flex-col gap-3">
              <h2
                id="recepcao-titulo"
                className="font-display text-3xl font-semibold tracking-tight text-[#0B2417] text-balance sm:text-4xl dark:text-slate-100"
              >
                Do lembrete à sala do médico.
              </h2>
              <p className="text-lg leading-relaxed text-slate-600 dark:text-slate-400">
                O caminho do paciente no dia da consulta, sem fila no balcão.
              </p>
            </div>
            <ol className="grid grid-cols-1 gap-8 md:grid-cols-3 lg:motion-safe:grid-cols-1 lg:motion-safe:gap-3">
              {day.map((d, i) => (
                <li
                  key={d.title}
                  className={`flex flex-col gap-4 rounded-2xl transition-colors duration-300 lg:motion-safe:flex-row lg:motion-safe:items-start lg:motion-safe:p-4 ${
                    step === i ? "lg:motion-safe:bg-[#DDF3E8] dark:lg:motion-safe:bg-emerald-900/30" : ""
                  }`}
                >
                  <div className={`lg:motion-safe:hidden ${d.w < d.h ? "mx-auto w-full max-w-[14rem]" : "w-full"}`}>
                    <Image
                      src={d.src}
                      width={d.w}
                      height={d.h}
                      alt={d.alt}
                      sizes="(min-width: 768px) 30vw, 100vw"
                      className="w-full rounded-[1.25rem] bg-[#0B2417] shadow-xl shadow-[#0B2417]/15"
                    />
                  </div>
                  <span
                    aria-hidden="true"
                    className={`hidden size-9 flex-none items-center justify-center rounded-full text-sm font-semibold transition-colors duration-300 lg:motion-safe:flex ${
                      step === i ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-[#0B2417] dark:text-slate-100">{d.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{d.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div aria-hidden="true" className="day-stage hidden lg:motion-safe:block">
            <div className="day-group relative aspect-video w-full">
              {day.map((d, i) => (
                <div
                  key={d.title}
                  ref={(el) => {
                    panels.current[i] = el;
                  }}
                  className="day-panel absolute inset-0"
                  style={{ transform: `translate3d(${i * 30}%, ${i * -7}%, ${i * -460}px) rotateY(${i * -24}deg)` } as CSSProperties}
                >
                  <div className="relative size-full overflow-hidden rounded-[1.75rem] bg-[#0B2417] shadow-2xl shadow-[#0B2417]/25 ring-1 ring-black/10">
                    {d.w < d.h ? (
                      <div className="flex size-full items-center justify-center bg-[radial-gradient(circle_at_50%_30%,#1d4a33,#0B2417_70%)]">
                        <Image src={d.src} width={d.w} height={d.h} alt="" sizes="240px" className="h-[92%] w-auto rounded-[1.4rem] ring-4 ring-black/40" />
                      </div>
                    ) : (
                      <Image src={d.src} fill alt="" sizes="760px" className="object-cover" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
