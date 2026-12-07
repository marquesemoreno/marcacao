"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/** Movimento do site (dez/2026), sem biblioteca: tudo em transform/opacity, num rAF que só roda
 * enquanto há o que interpolar. Com prefers-reduced-motion nada se mexe; sem JS tudo aparece. */

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Inclinação 3D contida. `tilt`: graus máximos seguindo o mouse (só com mouse de verdade).
 * `scrollTilt`: graus de rotateX quando o bloco ainda está abaixo do centro da tela; zera ao
 * chegar no meio. Publica --dx/--dy (-1..1, mouse) e --sp (0..1, scroll) para as camadas
 * internas (ver `layer`). */
export function Depth({
  children,
  className,
  tilt = 4,
  scrollTilt = 0,
}: {
  children: ReactNode;
  className?: string;
  tilt?: number;
  scrollTilt?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    let tx = 0, ty = 0, mx = 0, my = 0; // mouse: alvo e atual, -1..1
    let ts = 0, s = 0; // scroll: alvo e atual, 0..1
    let raf = 0;

    const scrollTarget = () => {
      if (!scrollTilt) return 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const center = r.top + r.height / 2;
      return Math.min(1, Math.max(0, (center - vh / 2) / (vh / 2 + r.height / 2)));
    };

    const frame = () => {
      raf = 0;
      mx += (tx - mx) * 0.14;
      my += (ty - my) * 0.14;
      s += (ts - s) * 0.18;
      const rx = s * scrollTilt - my * tilt;
      const ry = mx * tilt;
      el.style.transform = `perspective(1400px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
      el.style.setProperty("--dx", mx.toFixed(3));
      el.style.setProperty("--dy", my.toFixed(3));
      el.style.setProperty("--sp", s.toFixed(3));
      if (Math.abs(tx - mx) > 0.002 || Math.abs(ty - my) > 0.002 || Math.abs(ts - s) > 0.002) raf = requestAnimationFrame(frame);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    let visible = false;
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) {
        ts = scrollTarget();
        kick();
      }
    });
    io.observe(el);

    const onScroll = () => {
      if (!visible || !scrollTilt) return;
      ts = scrollTarget();
      kick();
    };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
      ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
      kick();
    };
    const onLeave = () => {
      tx = 0;
      ty = 0;
      kick();
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    if (fine && tilt) {
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerleave", onLeave);
    }
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, [tilt, scrollTilt]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/** Deslocamento de uma camada dentro de um `Depth`: `mouse` px por unidade de --dx/--dy e `scroll`
 * px por unidade de --sp. Números negativos movem para o lado oposto (fundo). */
export function layer(mouse: number, scroll = 0): CSSProperties {
  return {
    transform: `translate3d(calc(var(--dx, 0) * ${mouse}px), calc(var(--dy, 0) * ${mouse}px + var(--sp, 0) * ${scroll}px), 0)`,
  };
}

/** Revela o bloco ao entrar na tela (uma vez). Quem já está visível no carregamento não some. */
export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return;
    el.dataset.reveal = "pending";
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        el.dataset.reveal = "shown";
        io.disconnect();
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} data-reveal="" className={className}>
      {children}
    </div>
  );
}
