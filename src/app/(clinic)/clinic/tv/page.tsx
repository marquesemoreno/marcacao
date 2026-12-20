import { ManagerOnly, currentUserCan, currentUserIsManager } from "@/components/clinic/manager-only";
import { PageHeader } from "@/components/clinic/page-header";
import { Eye } from "lucide-react";
import { TvSettings } from "@/components/clinic/tv-settings";
import { getTickerSettings, getTvAlertSetting, getTvBackgroundSetting, getTvLogoSetting, getTvSettings, listTvMedia } from "@/actions/tv-call";
import { TvLogoSettings } from "@/components/clinic/tv-logo-settings";
import { TvBackgroundSettings } from "@/components/clinic/tv-background-settings";
import { TvTickerSettings } from "@/components/clinic/tv-ticker-settings";
import { TvAlertSettings } from "@/components/clinic/tv-alert-settings";
import { TvMediaSettings } from "@/components/clinic/tv-media-settings";
import { ArrivalFenceSettings } from "@/components/clinic/arrival-fence-settings";
import { getArrivalFence, listQueueServicesAdmin } from "@/actions/queue-ticket";
import { QueueServicesSettings } from "@/components/clinic/queue-services-settings";
import { getAgenda } from "@/actions/agenda";
import { todayInBahia } from "@/lib/agenda-ui";
import { addDays } from "@/lib/agenda";

export const metadata = { title: "TV da sala de espera" };
export const dynamic = "force-dynamic";

export default async function TvSettingsPage() {
  // Recepção também gera o link e põe os vídeos (01/12); senhas e ponto da clínica seguem só gestão.
  if (!(await currentUserCan("tv"))) return <ManagerOnly />;
  const manager = await currentUserIsManager();
  const today = todayInBahia();
  const [settings, agenda, media, fence, services, ticker, background, logo, alert] = await Promise.all([getTvSettings(), getAgenda(addDays(today, -7), addDays(today, 7)).catch(() => null), listTvMedia().catch(() => []), manager ? getArrivalFence() : null, manager ? listQueueServicesAdmin() : null, getTickerSettings(), getTvBackgroundSetting(), getTvLogoSetting().catch(() => null), getTvAlertSetting()]);
  // Médicos com agenda nas últimas/próximas 2 semanas (o nome vem igual ao da ponte).
  const doctors = [...new Set((agenda?.items ?? []).map((i) => i.doctor?.trim()).filter((d): d is string => !!d))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-5xl space-y-8 p-4 sm:p-6 md:p-8">
        <PageHeader
          title="TV da sala de espera"
          subtitle="Painel que mostra e anuncia em voz alta o paciente chamado. Abra o link da TV num mini PC, Raspberry ou no navegador da Smart TV."
          actions={
            <a
              href="/tv/previa"
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-slate-100 px-4 text-sm font-medium hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15"
            >
              <Eye className="h-4 w-4" aria-hidden /> Ver prévia da TV
            </a>
          }
        />
        <TvAlertSettings initial={alert} />
        <Group id="grp-telas" title="Telas e salas" hint="Feito uma vez: o link de cada TV ou totem e a sala de cada médico.">
          <TvSettings initial={settings} doctors={doctors} />
        </Group>
        <Group id="grp-conteudo" title="O que passa na TV" hint="Vídeos, música, logo, avisos e fundo entre uma chamada e outra. Tudo salva sozinho e chega à TV em até 15 minutos; a logo, quando a TV recarregar (ou às 4 h).">
          <TvMediaSettings initial={media} />
          <TvLogoSettings initial={logo} />
          <TvTickerSettings initial={ticker} />
          <TvBackgroundSettings initial={background} />
        </Group>
        {(services || fence) && (
          <Group id="grp-senhas" title="Senhas e chegada" hint="Só a gestão vê: serviços do totem e a trava de localização do QR Code.">
            {services && <QueueServicesSettings initial={services} />}
            {fence && <ArrivalFenceSettings initial={fence} />}
          </Group>
        )}
      </div>
    </div>
  );
}

function Group({ id, title, hint, children }: { id: string; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div>
        <h2 id={id} className="text-base font-semibold tracking-tight">{title}</h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">{hint}</p>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}
