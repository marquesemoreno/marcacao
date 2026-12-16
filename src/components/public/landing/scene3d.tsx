"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

/** Cenas 3D do site (16/12/2026), sem biblioteca: CSS `perspective` + `preserve-3d`, e um único
 * rAF para todas as cenas, que só roda enquanto há o que interpolar.
 * Cada cena publica no próprio elemento:
 *  --p  progresso do scroll (0..1, suavizado). "flow": entra por baixo (0) até sair por cima (1).
 *       "pin": de quando o topo do bloco encosta no topo da tela até o fim dele (bloco alto + sticky).
 *  --mx/--my  posição do mouse na janela (-1..1, suavizada), só com mouse de verdade.
 * Com prefers-reduced-motion nada se mexe: --p fica no valor `still` (cena "assentada"). */

type Mode = "flow" | "pin";
type Entry = {
  el: HTMLElement;
  mode: Mode;
  visible: boolean;
  ready: boolean;
  p: number;
  mx: number;
  my: number;
  onFrame: RefObject<((p: number) => void) | undefined>;
};

const entries = new Set<Entry>();
let tmx = 0;
let tmy = 0;
let raf = 0;
let bound = false;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function target(e: Entry) {
  const r = e.el.getBoundingClientRect();
  const vh = window.innerHeight;
  if (e.mode === "pin") {
    const span = r.height - vh;
    return span > 0 ? clamp01(-r.top / span) : 0;
  }
  return clamp01((vh - r.top) / (vh + r.height));
}

function frame() {
  raf = 0;
  let again = false;
  entries.forEach((e) => {
    if (!e.visible) return;
    const tp = target(e);
    if (!e.ready) {
      e.p = tp;
      e.ready = true;
    }
    e.p += (tp - e.p) * 0.16;
    e.mx += (tmx - e.mx) * 0.08;
    e.my += (tmy - e.my) * 0.08;
    const s = e.el.style;
    s.setProperty("--p", e.p.toFixed(4));
    s.setProperty("--mx", e.mx.toFixed(4));
    s.setProperty("--my", e.my.toFixed(4));
    e.onFrame.current?.(e.p);
    if (Math.abs(tp - e.p) > 0.0004 || Math.abs(tmx - e.mx) > 0.001 || Math.abs(tmy - e.my) > 0.001) again = true;
  });
  if (again) raf = requestAnimationFrame(frame);
}

function kick() {
  if (!raf) raf = requestAnimationFrame(frame);
}

function bind() {
  if (bound) return;
  bound = true;
  window.addEventListener("scroll", kick, { passive: true });
  window.addEventListener("resize", kick, { passive: true });
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    window.addEventListener(
      "pointermove",
      (ev) => {
        tmx = (ev.clientX / window.innerWidth - 0.5) * 2;
        tmy = (ev.clientY / window.innerHeight - 0.5) * 2;
        kick();
      },
      { passive: true },
    );
    document.documentElement.addEventListener("pointerleave", () => {
      tmx = 0;
      tmy = 0;
      kick();
    });
  }
}

export function useScene(ref: RefObject<HTMLElement | null>, mode: Mode, still: number, onFrame?: (p: number) => void) {
  const cb = useRef(onFrame);
  cb.current = onFrame;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.style.setProperty("--p", String(still));
      cb.current?.(still);
      return;
    }
    const entry: Entry = { el, mode, visible: false, ready: false, p: still, mx: 0, my: 0, onFrame: cb };
    entries.add(entry);
    bind();
    const io = new IntersectionObserver(
      ([e]) => {
        entry.visible = e.isIntersecting;
        if (entry.visible) kick();
      },
      { rootMargin: "25% 0px" },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      entries.delete(entry);
    };
  }, [ref, mode, still]);
}

/** Bloco com as variáveis da cena. `still`: o --p usado sem JS e com movimento reduzido. */
export function Scene({
  children,
  className,
  style,
  mode = "flow",
  still = 0.6,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  mode?: Mode;
  still?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useScene(ref, mode, still);
  return (
    <div ref={ref} className={className} style={{ "--p": still, ...style } as CSSProperties}>
      {children}
    </div>
  );
}
