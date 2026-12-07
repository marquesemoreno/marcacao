"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Pause, Play } from "lucide-react";

/** Prévia em loop de uma tela do produto (public/site/video/<name>.mp4|webm, sem áudio).
 * O poster é uma imagem do Next (pode ser o LCP com `priority`); o vídeo só carrega quando
 * aparece na tela e não toca sozinho com `prefers-reduced-motion`. */
export function PreviewVideo({
  name,
  alt,
  priority = false,
  sizes = "(min-width: 1152px) 1152px, 100vw",
}: {
  name: string;
  alt: string;
  priority?: boolean;
  sizes?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const chosen = useRef(false); // o visitante já tocou/pausou: não reaplicar o reduced-motion

  useEffect(() => {
    const video = ref.current;
    if (!video || paused) return;
    if (!chosen.current && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPaused(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) video.play().catch(() => {});
        else video.pause();
      },
      { threshold: 0.25 },
    );
    io.observe(video);
    return () => io.disconnect();
  }, [paused, name]);

  function toggle() {
    const video = ref.current;
    if (!video) return;
    chosen.current = true;
    if (paused) {
      setPaused(false);
      video.play().catch(() => {});
    } else {
      setPaused(true);
      video.pause();
    }
  }

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-[1.25rem] bg-slate-900 shadow-2xl shadow-slate-900/20 ring-1 ring-slate-900/10 sm:rounded-[1.75rem]">
      <Image src={`/site/img/${name}-poster.webp`} alt={alt} fill priority={priority} sizes={sizes} className="object-cover" />
      <video
        key={name}
        ref={ref}
        muted
        loop
        playsInline
        preload="none"
        aria-hidden="true"
        onPlaying={() => setPlaying(true)}
        className={`absolute inset-0 size-full object-cover transition-opacity duration-500 motion-reduce:transition-none ${playing ? "opacity-100" : "opacity-0"}`}
      >
        <source src={`/site/video/${name}.webm`} type="video/webm" />
        <source src={`/site/video/${name}.mp4`} type="video/mp4" />
      </video>
      <button
        type="button"
        onClick={toggle}
        aria-label={paused ? "Reproduzir prévia" : "Pausar prévia"}
        className="absolute bottom-3 right-3 flex size-9 items-center justify-center rounded-full bg-slate-900/70 text-white backdrop-blur transition-colors hover:bg-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
      </button>
    </div>
  );
}
