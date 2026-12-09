/** Troca de módulo do painel com entrada suave (só opacidade, 200 ms; desligada com "reduzir
 * movimento" — ver .view-enter em globals.css). O template remonta a cada navegação. */
export default function ClinicTemplate({ children }: { children: React.ReactNode }) {
  return <div className="view-enter flex min-h-0 flex-1 flex-col">{children}</div>;
}
