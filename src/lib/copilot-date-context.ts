/** Data de hoje para o prompt do Copiloto da Recepção. Sem isso o modelo chuta o dia: em 30/11/2026,
 * "tem horário na quinta?" virou "quinta-feira, 26 de outubro" (visto na gravação dos vídeos).
 * Fuso fixo de São Paulo, como o resto da agenda. */
const TZ = "America/Sao_Paulo";

const iso = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
const weekday = (d: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, weekday: "long" }).format(d);

export function copilotDateContext(now: Date = new Date()): string {
  const longDate = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now);
  const nextDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getTime() + (i + 1) * 24 * 3600_000);
    return `${i === 0 ? "amanhã: " : ""}${weekday(d)} ${iso(d)}`;
  });
  return `Hoje é ${longDate} (${iso(now)}), horário de Brasília. Próximos dias: ${nextDays.join("; ")}. Use estas datas para resolver "hoje", "amanhã", "quinta" etc. (sempre a próxima ocorrência) e passe a data AAAA-MM-DD às ferramentas.`;
}
