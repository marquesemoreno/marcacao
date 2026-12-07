"use client";

import { useState } from "react";
import Image from "next/image";
import { Play } from "lucide-react";

/** Apresentação narrada (vídeo 0, 1 min). Nada é baixado até o clique; com som só depois dele,
 * com controles e legenda em português. */
export function VideoFacade() {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-[1.25rem] bg-slate-900 shadow-2xl shadow-slate-900/20 sm:rounded-[1.75rem]">
      {open ? (
        <video controls autoPlay playsInline preload="auto" poster="/site/img/apresentacao-poster.webp" className="size-full">
          <source src="/site/video/apresentacao.mp4" type="video/mp4" />
          <track kind="captions" src="/site/video/apresentacao.vtt" srcLang="pt-BR" label="Português" default />
        </video>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="group absolute inset-0 focus-visible:outline focus-visible:outline-4 focus-visible:-outline-offset-4 focus-visible:outline-emerald-500"
          aria-label="Assistir à apresentação do Conecta Saúde, 1 minuto, com narração e legenda"
        >
          <Image src="/site/img/apresentacao-poster.webp" alt="" fill sizes="(min-width: 1152px) 960px, 100vw" className="object-cover opacity-60" />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="inline-flex h-12 items-center gap-2 rounded-full bg-emerald-600 px-6 text-sm font-semibold text-white shadow-xl transition-transform duration-200 group-hover:scale-105 motion-reduce:transition-none">
              <Play className="size-4" aria-hidden="true" /> Assistir, 1 min
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
