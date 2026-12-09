import { cn } from "@/lib/utils";
import { LOCKUP_W, NOME, SIMBOLO, SIMBOLO_H, SIMBOLO_PEQUENO, SIMBOLO_W } from "./logo-paths";

// Marca Conecta Saúde (brand/GUIA-DE-MARCA.md): anéis em Verde Conecta, nós em Coral Pulso,
// nome em Floresta. No fundo escuro os anéis viram verde-claro e o nome fica branco.
type LogoVariant = "full" | "icon-only" | "white";
type LogoSize = "sm" | "md" | "lg";

const iconSizeClasses: Record<LogoSize, string> = {
  sm: "h-7 w-7",
  md: "h-10 w-10",
  lg: "h-14 w-14",
};

const lockupHeightClasses: Record<LogoSize, string> = {
  sm: "h-7",
  md: "h-9",
  lg: "h-12",
};

/** Ícone quadrado (app/aba): símbolo de tamanho pequeno sobre ladrilho Floresta. Funciona em fundo claro e escuro. */
function LogoIcon({ size, className }: { size: LogoSize; className?: string }) {
  const esc = 66 / SIMBOLO_W;
  return (
    <svg
      viewBox="0 0 100 100"
      className={cn(iconSizeClasses[size], "shrink-0", className)}
      role="img"
      aria-label="Conecta Saúde"
    >
      <rect width="100" height="100" rx="24" fill="#0B2417" />
      <g transform={`translate(${(100 - SIMBOLO_W * esc) / 2} ${(100 - SIMBOLO_H * esc) / 2}) scale(${esc})`}>
        {SIMBOLO_PEQUENO.aneis.map((d) => (
          <path key={d} d={d} fill="#3DDC97" />
        ))}
        {SIMBOLO_PEQUENO.nos.map((d) => (
          <path key={d} d={d} fill="#E5553A" />
        ))}
      </g>
    </svg>
  );
}

export function Logo({
  className,
  variant = "full",
  size = "md",
  adaptive = false,
}: {
  className?: string;
  variant?: LogoVariant;
  size?: LogoSize;
  /** Só para cabeçalhos do painel, que escurecem com o tema: no escuro o nome fica branco e os anéis verde-claro.
   * Nas páginas públicas (fundo sempre claro) fica desligado. */
  adaptive?: boolean;
}) {
  if (variant === "icon-only") {
    return <LogoIcon size={size} className={className} />;
  }

  const isWhite = variant === "white";
  const corAneis = isWhite ? "fill-[#3DDC97]" : adaptive ? "fill-[#04865E] dark:fill-[#3DDC97]" : "fill-[#04865E]";
  const corNome = isWhite ? "fill-white" : adaptive ? "fill-[#0B2417] dark:fill-white" : "fill-[#0B2417]";

  return (
    <svg
      viewBox={`0 0 ${LOCKUP_W} ${SIMBOLO_H}`}
      className={cn(lockupHeightClasses[size], "w-auto shrink-0", className)}
      role="img"
      aria-label="Conecta Saúde"
    >
      {SIMBOLO.aneis.map((d) => (
        <path key={d} d={d} className={corAneis} />
      ))}
      {SIMBOLO.nos.map((d) => (
        <path key={d} d={d} fill="#E5553A" />
      ))}
      <path d={NOME} className={corNome} />
    </svg>
  );
}
