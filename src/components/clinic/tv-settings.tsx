"use client";

import { useState, useTransition } from "react";
import { Copy, ExternalLink, Link2, Loader2, MonitorPlay, Printer, QrCode, RefreshCw, Ticket, Trash2, Tv } from "lucide-react";
import { toast } from "sonner";
import { createTvLink, getDisplayUrl, pairTv, revokeTvLink, rotateTvLink, saveDoctorRoom } from "@/actions/tv-call";
import { doctorKey } from "@/lib/tv-call";
import { toTitleCase } from "@/lib/agenda-ui";
import { errorMessage } from "@/lib/error-message";
import { QRCodeSVG } from "qrcode.react";
import { input, panel, SavedTick, useSavedFlash } from "./tv-ui";

/** QR Code pra imprimir e colar na recepção: o paciente avisa que chegou / pega senha pelo celular. */
function ArrivalQr({ url }: { url: string }) {
  const print = () => {
    const svg = document.getElementById("arrival-qr")?.outerHTML ?? "";
    const w = window.open("", "_blank", "width=600,height=800");
    if (!w) return;
    w.document.write(`<html><head><title>QR Code da recepção</title></head><body style="font-family:sans-serif;text-align:center;padding:40px">
      <h1 style="font-size:36px;margin:0">Chegou?</h1>
      <p style="font-size:22px">Aponte a câmera do celular para avisar a recepção<br>e acompanhar sua vez na fila.</p>
      <div style="margin:30px auto;width:320px">${svg.replace(/width="\d+"/, 'width="320"').replace(/height="\d+"/, 'height="320"')}</div>
      </body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };
  return (
    <div className="mt-3 flex items-center gap-4 rounded-lg bg-white p-3 dark:bg-slate-900">
      <QRCodeSVG id="arrival-qr" value={url} size={110} />
      <div className="text-xs text-slate-700 dark:text-slate-300">
        <p className="font-semibold">QR Code da recepção (celular do paciente)</p>
        <p className="mt-1">Imprima e cole no balcão: o paciente avisa que chegou ou pega a senha pelo celular e acompanha a fila.</p>
        <button type="button" onClick={print} className="mt-2 inline-flex h-8 items-center rounded-full bg-slate-100 px-3 font-semibold hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15">
          Imprimir cartaz
        </button>
      </div>
    </div>
  );
}

type Settings = {
  pairUrl: string;
  rooms: { doctor: string; room: string }[];
  displays: { id: string; name: string; kind: string; lastSeenAt: string | null; fixed: boolean }[];
};

const fmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

type LinkKind = "TV" | "TOTEM" | "QR";
const KINDS: Record<LinkKind, { label: string; name: string; icon: typeof MonitorPlay; hint: string }> = {
  TV: { label: "TV", name: "TV da recepção", icon: MonitorPlay, hint: "Painel que chama os pacientes. Abra o link no navegador da TV ou do mini PC." },
  TOTEM: { label: "Totem", name: "Totem de senhas", icon: Ticket, hint: "Tela de toque onde o paciente tira a senha e imprime." },
  QR: { label: "QR Code", name: "QR Code da recepção", icon: QrCode, hint: "Cartaz para o balcão: o paciente avisa que chegou ou pega senha pelo celular." },
};

/** Configuração da TV: links (gerar/desligar) e sala fixa de cada médico. */
export function TvSettings({ initial, doctors }: { initial: Settings; doctors: string[] }) {
  const [settings, setSettings] = useState(initial);
  const [newUrl, setNewUrl] = useState<{ url: string; kind: "TV" | "TOTEM" | "QR"; name: string; copied?: boolean } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; action: "off" | "new" } | null>(null);
  const [pair, setPair] = useState({ code: "", name: KINDS.TV.name, error: "" });
  const [linkKind, setLinkKind] = useState<LinkKind>("TV");
  const [tvName, setTvName] = useState(KINDS.TV.name);
  // Trocar o tipo troca o nome sugerido, a menos que a pessoa já tenha escrito outro.
  const pickKind = (k: LinkKind) => {
    setTvName((n) => (Object.values(KINDS).some((K) => K.name === n) || !n.trim() ? KINDS[k].name : n));
    setLinkKind(k);
  };
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<void>) =>
    start(async () => {
      try {
        await fn();
      } catch (e) {
        toast.error(errorMessage(e, "Não deu certo. Tente de novo."));
      }
    });
  const roomOf = new Map(settings.rooms.map((r) => [doctorKey(r.doctor), r.room]));
  const allDoctors = [...new Set([...doctors, ...settings.rooms.map((r) => r.doctor)].map((d) => d.trim()))];
  const seenKeys = new Set<string>();
  const doctorList = allDoctors.filter((d) => {
    const k = doctorKey(d);
    if (seenKeys.has(k)) return false;
    seenKeys.add(k);
    return true;
  });

  return (
    <div className="space-y-4">
      <section className={panel} aria-labelledby="tv-parear">
        <h3 id="tv-parear" className="flex items-center gap-2 text-sm font-semibold">
          <Tv className="h-4 w-4 text-emerald-600" aria-hidden /> Conectar TV pelo código
        </h3>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
          Abra o app Conecta TV, ou <b className="font-medium">{settings.pairUrl.replace(/^https?:\/\//, "")}</b> no navegador da TV, e digite o código que aparecer. Só conecte uma TV que esteja na sua frente: ela passa a mostrar os nomes chamados.
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const r = await pairTv({ code: pair.code, name: pair.name });
              if (!r.ok) return setPair((p) => ({ ...p, error: r.error }));
              setSettings((s) => ({ ...s, displays: [...s.displays, { id: r.id, name: r.name, kind: "TV", lastSeenAt: null, fixed: true }] }));
              setPair({ code: "", name: KINDS.TV.name, error: "" });
              toast.success("TV conectada. Ela abre o painel em alguns segundos.");
            });
          }}
        >
          <label className="grid gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            Código na TV
            <input
              value={pair.code}
              onChange={(e) => setPair((p) => ({ ...p, code: e.target.value, error: "" }))}
              inputMode="numeric"
              autoComplete="off"
              maxLength={7}
              placeholder="000 000"
              aria-invalid={!!pair.error}
              aria-describedby={pair.error ? "tv-pair-error" : undefined}
              className={`${input} w-28 font-normal tabular-nums text-slate-900 dark:text-slate-100`}
            />
          </label>
          <label className="grid gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            Nome na lista
            <input value={pair.name} onChange={(e) => setPair((p) => ({ ...p, name: e.target.value }))} maxLength={60} className={`${input} w-56 font-normal text-slate-900 dark:text-slate-100`} />
          </label>
          <button
            type="submit"
            disabled={pending || pair.code.replace(/\D/g, "").length !== 6}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Conectar
          </button>
        </form>
        {pair.error && <p id="tv-pair-error" role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-300">{pair.error}</p>}
      </section>

      <section className={panel} aria-labelledby="tv-links">
        <h3 id="tv-links" className="flex items-center gap-2 text-sm font-semibold">
          <MonitorPlay className="h-4 w-4 text-emerald-600" aria-hidden /> Link da TV
        </h3>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
          Quem tem o link vê os nomes chamados (primeiro nome + inicial). Não mande por WhatsApp a terceiros; se vazar, desligue e gere outro.
        </p>
        <ul className="mt-3 space-y-2">
          {settings.displays.length === 0 && <li className="text-sm text-slate-500">Nenhuma TV ligada ainda.</li>}
          {settings.displays.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="min-w-0 truncate font-medium">{d.name}</span>
              {d.kind === "QR" && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-900 dark:bg-violet-950 dark:text-violet-200">QR</span>}
              {d.kind === "TOTEM" && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-900 dark:bg-sky-950 dark:text-sky-200">Totem</span>}
              <span className="text-xs text-slate-500">{d.lastSeenAt ? `visto ${fmt.format(new Date(d.lastSeenAt))}` : "ainda não abriu"}</span>
              {confirm?.id === d.id ? (
                <span className="ml-auto flex flex-wrap items-center justify-end gap-1 text-xs max-sm:w-full">
                  <span className="font-medium text-rose-700 dark:text-rose-300">
                    {confirm.action === "new"
                      ? d.kind === "TV"
                        ? "A TV atual para até você abrir o novo link nela. Gerar?"
                        : "O link atual para de funcionar. Gerar outro?"
                      : d.kind === "TV"
                        ? "A TV para de chamar pacientes. Desligar?"
                        : "Desligar este link?"}
                  </span>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      run(async () => {
                        if (confirm.action === "new") {
                          const { id, url } = await rotateTvLink(d.id);
                          setNewUrl({ url, kind: d.kind === "TOTEM" || d.kind === "QR" ? d.kind : "TV", name: d.name });
                          setSettings((s) => ({ ...s, displays: s.displays.map((x) => (x.id === d.id ? { ...x, id, lastSeenAt: null, fixed: true } : x)) }));
                          toast.success("Novo link gerado — o antigo foi desligado.");
                        } else {
                          await revokeTvLink(d.id);
                          setSettings((s) => ({ ...s, displays: s.displays.filter((x) => x.id !== d.id) }));
                          toast.success(d.kind !== "TV" ? "Link desligado — o totem para de emitir senhas." : "Link desligado — a TV para de receber chamadas.");
                        }
                        setConfirm(null);
                      })
                    }
                    className="inline-flex h-8 items-center rounded-md bg-rose-700 px-2 font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                  >
                    {pending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />}
                    {confirm.action === "new" ? "Sim, gerar" : "Sim, desligar"}
                  </button>
                  <button type="button" onClick={() => setConfirm(null)} className="inline-flex h-8 items-center rounded-md px-2 font-medium hover:bg-slate-100 dark:hover:bg-slate-800">
                    Cancelar
                  </button>
                </span>
              ) : (
                <span className="ml-auto inline-flex items-center gap-1">
                  {d.fixed ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        run(async () => {
                          const { url } = await getDisplayUrl(d.id);
                          setNewUrl({ url, kind: d.kind === "TOTEM" || d.kind === "QR" ? d.kind : "TV", name: d.name });
                        })
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-60 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                    >
                      {d.kind === "QR" ? <Printer className="h-3.5 w-3.5" aria-hidden /> : <Link2 className="h-3.5 w-3.5" aria-hidden />}
                      {d.kind === "QR" ? "Cartaz" : "Ver link"}
                    </button>
                  ) : (
                    <span className="text-xs text-slate-500" title="Gerado antes de o link ficar fixo. Use Novo link uma vez para poder ver o endereço sempre.">
                      link antigo
                    </span>
                  )}
                  <button
                    type="button"
                    title="O link vazou? Gera outro endereço e desliga o antigo."
                    onClick={() => setConfirm({ id: d.id, action: "new" })}
                    className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Novo link
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirm({ id: d.id, action: "off" })}
                    className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden /> Desligar
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
        <fieldset className="mt-4 rounded-xl bg-slate-100/70 p-3 dark:bg-white/5">
          <legend className="sr-only">Adicionar tela</legend>
          <div role="radiogroup" aria-label="Tipo de tela" className="inline-flex rounded-full bg-white p-0.5 shadow-xs dark:bg-slate-900">
            {(Object.keys(KINDS) as LinkKind[]).map((k) => {
              const K = KINDS[k];
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={linkKind === k}
                  onClick={() => pickKind(k)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40 ${
                    linkKind === k ? "bg-emerald-600 text-white" : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10"
                  }`}
                >
                  <K.icon className="h-4 w-4" aria-hidden /> {K.label}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{KINDS[linkKind].hint}</p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-xs font-medium text-slate-600 dark:text-slate-300" htmlFor="tv-name">
              Nome na lista
              <input id="tv-name" value={tvName} onChange={(e) => setTvName(e.target.value)} maxLength={60} className={`${input} w-56 font-normal text-slate-900 dark:text-slate-100`} />
            </label>
            <button
              type="button"
              disabled={pending || !tvName.trim()}
              onClick={() =>
                run(async () => {
                  const name = tvName.trim();
                  const { id, url } = await createTvLink(name, linkKind);
                  setNewUrl({ url, kind: linkKind, name });
                  setSettings((s) => ({ ...s, displays: [...s.displays, { id, name, kind: linkKind, lastSeenAt: null, fixed: true }] }));
                })
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Gerar link
            </button>
          </div>
        </fieldset>
        {newUrl && (
          <div className="mt-3 rounded-xl bg-emerald-50 p-4 text-sm dark:bg-emerald-950/40">
            <p className="font-medium text-emerald-900 dark:text-emerald-200">
              {newUrl.kind === "QR" ? `Cartaz de “${newUrl.name}”:` : newUrl.kind === "TOTEM" ? `Abra este endereço no totem “${newUrl.name}”:` : `Abra este endereço na TV “${newUrl.name}”:`}
            </p>
            <p className="mt-0.5 text-xs text-emerald-900/80 dark:text-emerald-200/80">
              {newUrl.kind === "QR"
                ? "Imprima quantas cópias quiser. O endereço é fixo: dá pra reimprimir pelo botão Cartaz na lista."
                : "O endereço é fixo: se fechar esta página, é só clicar em “Ver link” na lista. Quem tem o link vê as chamadas — não mande a terceiros."}
            </p>
            {newUrl.kind === "QR" && <ArrivalQr url={newUrl.url} />}
            {newUrl.kind === "TOTEM" && (
              <p className="mt-1 text-xs text-emerald-900/80 dark:text-emerald-200/80">
                Impressão sem janela: Chrome com --kiosk --kiosk-printing e a impressora térmica (80 mm) como padrão. Sem impressora, coloque ?imprimir=0 no fim do link — o QR Code aparece na tela.
              </p>
            )}
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 select-all truncate rounded bg-white px-2 py-1 text-xs dark:bg-slate-900">{newUrl.url}</code>
              <button
                type="button"
                onClick={() =>
                  void navigator.clipboard.writeText(newUrl.url).then(
                    () => (setNewUrl((u) => (u ? { ...u, copied: true } : u)), toast.success("Link copiado")),
                    () => toast.error("Não deu pra copiar — selecione o endereço e copie à mão."),
                  )
                }
                className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden /> {newUrl.copied ? "Copiado" : "Copiar"}
              </button>
              <a
                href={newUrl.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1 rounded-md bg-white px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:bg-white/10 dark:text-emerald-200"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Abrir
              </a>
            </div>
          </div>
        )}
      </section>

      <section className={panel} aria-labelledby="tv-salas">
        <h3 id="tv-salas" className="text-sm font-semibold">Sala de cada médico</h3>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
          Vale como padrão na chamada (dá pra trocar na hora pela tela do médico). Sem sala, a TV manda o paciente à recepção. Salva sozinha ao sair do campo.
        </p>
        <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {doctorList.length === 0 && <li className="py-2 text-sm text-slate-500">Nenhum médico com agenda nas últimas/próximas 2 semanas.</li>}
          {doctorList.map((d) => (
            <RoomRow
              key={doctorKey(d)}
              doctor={d}
              room={roomOf.get(doctorKey(d)) ?? ""}
              onSaved={(room) =>
                setSettings((s) => ({ ...s, rooms: [...s.rooms.filter((r) => doctorKey(r.doctor) !== doctorKey(d)), ...(room ? [{ doctor: d, room }] : [])] }))
              }
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

function RoomRow({ doctor, room, onSaved }: { doctor: string; room: string; onSaved: (room: string) => void }) {
  const [value, setValue] = useState(room);
  const [pending, start] = useTransition();
  const [saved, flash] = useSavedFlash();
  // Mesma regra do resto da tela: salva ao sair do campo (ou Enter) e mostra "Salvo" na linha.
  const save = () => {
    const next = value.trim();
    if (next === room) return;
    start(async () => {
      try {
        await saveDoctorRoom({ doctor, room: next });
        onSaved(next);
        flash("room");
      } catch (e) {
        toast.error(errorMessage(e, "Não deu pra salvar a sala."));
      }
    });
  };
  return (
    <li className="flex flex-wrap items-center gap-2 py-2 text-sm">
      <span className="min-w-0 flex-1 truncate font-medium">{toTitleCase(doctor)}</span>
      <SavedTick show={saved === "room"} busy={pending} />
      <label className="sr-only" htmlFor={`room-${doctorKey(doctor)}`}>Sala de {doctor}</label>
      <input
        id={`room-${doctorKey(doctor)}`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        placeholder="ex.: Consultório 03"
        maxLength={40}
        className={`${input} w-48`}
      />
    </li>
  );
}
