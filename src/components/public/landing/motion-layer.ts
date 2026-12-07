import type { CSSProperties } from "react";

/* Fora do motion.tsx ("use client") porque a página, que é do servidor, chama esta função. */

/** Deslocamento de uma camada dentro de um `Depth`: `mouse` px por unidade de --dx/--dy e `scroll`
 * px por unidade de --sp. Números negativos movem para o lado oposto (fundo). */
export function layer(mouse: number, scroll = 0): CSSProperties {
  return {
    transform: `translate3d(calc(var(--dx, 0) * ${mouse}px), calc(var(--dy, 0) * ${mouse}px + var(--sp, 0) * ${scroll}px), 0)`,
  };
}
