import Image from "next/image";
import { Bell, CalendarCheck, MessageCircle, Sparkles } from "lucide-react";
import { PreviewVideo } from "@/components/public/landing/preview-video";
import { Scene } from "@/components/public/landing/scene3d";
import { Token3D } from "@/components/public/landing/token3d";

/** Palco 3D da abertura: a tela do Chat no centro, a TV da sala de espera atrás e o celular do
 * paciente na frente, com ladrilhos 3D em volta. Ao rolar, o conjunto sai deitado (--u = 0) e
 * assenta de frente (--u = 1) enquanto as telas se afastam; o mouse gira tudo de leve.
 * Classes .hero-* em globals.css. */
export function HeroStage() {
  const spin = (turns: number, tilt: number) =>
    `rotateY(calc(var(--p) * ${turns}deg + var(--mx, 0) * 28deg)) rotateX(calc(${tilt}deg + var(--my, 0) * -22deg))`;

  return (
    <Scene className="hero-scene relative isolate w-full max-w-5xl" still={0.6}>
      <div className="hero-group relative">
        <div
          aria-hidden="true"
          className="hero-glow pointer-events-none absolute -inset-x-16 -bottom-16 top-6 rounded-[4rem] bg-emerald-400/30 blur-3xl dark:bg-emerald-500/15"
        />

        <div aria-hidden="true" className="hero-tv absolute hidden lg:block">
          <Image
            src="/site/img/dia-tv.webp"
            width={1280}
            height={720}
            alt=""
            sizes="400px"
            className="w-full rounded-2xl bg-[#0B2417] shadow-2xl shadow-[#0B2417]/30 ring-1 ring-black/10"
          />
        </div>

        <div className="hero-main relative">
          <PreviewVideo
            name="hero"
            priority
            alt="Chat do Conecta Saúde: fila de atendimento com conversas de WhatsApp e Instagram, conversa aberta e ficha do paciente"
            sizes="(min-width: 1024px) 1024px, 100vw"
          />
        </div>

        <div aria-hidden="true" className="hero-phone absolute hidden lg:block">
          <Image
            src="/site/img/dia-cheguei.webp"
            width={420}
            height={911}
            alt=""
            sizes="160px"
            className="w-full rounded-[1.6rem] bg-white shadow-2xl shadow-[#0B2417]/30 ring-[6px] ring-[#0B2417]"
          />
        </div>

        <div
          aria-hidden="true"
          className="hero-chip hero-chip-a pointer-events-none absolute hidden items-center gap-3 rounded-2xl bg-white/90 px-4 py-3 shadow-xl shadow-[#0B2417]/15 ring-1 ring-[#0B2417]/5 backdrop-blur lg:flex dark:bg-slate-800/90 dark:ring-white/10"
        >
          <span className="flex size-9 items-center justify-center rounded-full bg-emerald-600 text-white">
            <CalendarCheck className="size-4" />
          </span>
          <span className="text-left">
            <span className="block text-sm font-semibold text-[#0B2417] dark:text-slate-100">Consulta confirmada</span>
            <span className="block text-xs text-slate-600 dark:text-slate-300">Carolina respondeu ao lembrete</span>
          </span>
        </div>
        <div
          aria-hidden="true"
          className="hero-chip hero-chip-b pointer-events-none absolute hidden items-center gap-3 rounded-2xl bg-white/90 px-4 py-3 shadow-xl shadow-[#0B2417]/15 ring-1 ring-[#0B2417]/5 backdrop-blur lg:flex dark:bg-slate-800/90 dark:ring-white/10"
        >
          <span className="relative flex size-9 items-center justify-center rounded-full bg-[#0B2417] text-[#3DDC97]">
            <MessageCircle className="size-4" />
            <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-[#E5553A] ring-2 ring-white dark:ring-slate-800" />
          </span>
          <span className="text-left">
            <span className="block text-sm font-semibold text-[#0B2417] dark:text-slate-100">2 esperando você</span>
            <span className="block text-xs text-slate-600 dark:text-slate-300">WhatsApp e Instagram na mesma fila</span>
          </span>
        </div>

        <Token3D icon={MessageCircle} tone="verde" size={76} className="hero-token-a hidden sm:block" spin={spin(540, 16)} />
        <Token3D icon={CalendarCheck} tone="menta" size={62} className="hero-token-b hidden sm:block" spin={spin(-420, -12)} />
        <Token3D icon={Sparkles} tone="floresta" size={58} className="hero-token-c hidden sm:block" spin={spin(360, 20)} />
        <Token3D icon={Bell} tone="coral" size={42} className="hero-token-d hidden sm:block" spin={spin(-600, -18)} />
      </div>
    </Scene>
  );
}
