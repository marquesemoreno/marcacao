import type { CSSProperties } from "react";
import type { LucideIcon } from "lucide-react";

/** Ladrilho 3D com espessura (camadas em translateZ) e um ícone na face, nas cores da marca
 * (brand/GUIA-DE-MARCA.md). Decorativo: fica dentro de uma `Scene` e gira com --p/--mx/--my.
 * Não é o logo — a marca não leva 3D. */
const tones = {
  verde: { face: "linear-gradient(145deg,#19b07f 0%,#04865e 55%,#036b4b 100%)", side: "#02563c", icon: "#ffffff" },
  floresta: { face: "linear-gradient(145deg,#24583c 0%,#11321f 55%,#0b2417 100%)", side: "#05130b", icon: "#3ddc97" },
  menta: { face: "linear-gradient(145deg,#ffffff 0%,#ddf3e8 100%)", side: "#9fd0b6", icon: "#04865e" },
  coral: { face: "linear-gradient(145deg,#f58a72 0%,#e5553a 60%,#c9442b 100%)", side: "#9c3421", icon: "#ffffff" },
} as const;

export type TokenTone = keyof typeof tones;

export function Token3D({
  icon: Icon,
  tone = "verde",
  size = 64,
  depth = 16,
  className = "",
  style,
  spin,
}: {
  icon: LucideIcon;
  tone?: TokenTone;
  size?: number;
  depth?: number;
  className?: string;
  /** Posição do ladrilho na cena (left/top e transform com translateZ). */
  style?: CSSProperties;
  /** Rotação própria, em geral usando var(--p) e var(--mx). */
  spin?: string;
}) {
  const t = tones[tone];
  const layers = 10;
  return (
    <div aria-hidden="true" className={`token3d ${className}`} style={{ width: size, height: size, ...style }}>
      <div className="token3d-spin" style={spin ? { transform: spin } : undefined}>
        {Array.from({ length: layers }, (_, i) => (
          <span key={i} className="token3d-layer" style={{ background: t.side, transform: `translateZ(${(-(i + 1) * depth) / layers}px)` }} />
        ))}
        <span className="token3d-face" style={{ background: t.face, color: t.icon }}>
          <Icon style={{ width: size * 0.42, height: size * 0.42 }} strokeWidth={2.2} />
        </span>
        {/* Verso: o ícone também aparece quando o ladrilho gira de costas. */}
        <span className="token3d-face" style={{ background: t.face, color: t.icon, transform: `translateZ(${-depth - 0.5}px) rotateY(180deg)` }}>
          <Icon style={{ width: size * 0.42, height: size * 0.42 }} strokeWidth={2.2} />
        </span>
      </div>
    </div>
  );
}
