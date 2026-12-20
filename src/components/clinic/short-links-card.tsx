"use client";

import { useState, useTransition } from "react";
import { Copy, Loader2, QrCode, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createShortLink, deleteShortLink, type ShortLinkView } from "@/actions/short-links";
import { SHORT_LINK_SOURCES } from "@/lib/short-links";
import { errorMessage } from "@/lib/error-message";
import { confirmar } from "@/lib/perguntar";

function LinkRow({ link, baseUrl }: { link: ShortLinkView; baseUrl: string }) {
  const [showQr, setShowQr] = useState(false);
  const [pending, start] = useTransition();
  const url = `${baseUrl}/r/${link.slug}`;
  const qrId = `qr-${link.slug}`;

  function downloadQr() {
    const svg = document.getElementById(qrId);
    if (!svg) return;
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `qr-${link.label.replace(/[^\w-]+/g, "-")}.svg`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <li className="rounded-2xl border border-slate-200/70 p-3 dark:border-white/10">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{link.label}</p>
          <p className="text-xs text-slate-500">
            {link.sourceLabel} · código <span className="font-mono">{link.code}</span>
          </p>
          <p className="mt-1 truncate font-mono text-xs text-slate-700 dark:text-slate-300">{url}</p>
          <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
            <strong>{link.clicks}</strong> cliques → <strong>{link.conversations}</strong> conversas → <strong>{link.scheduled}</strong> agendados
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                toast.success("Link copiado!");
              } catch {
                toast.error("Não foi possível copiar");
              }
            }}
          >
            <Copy className="mr-1 h-3.5 w-3.5" aria-hidden /> Copiar
          </Button>
          <Button size="sm" variant="outline" onClick={() => setShowQr((v) => !v)} aria-expanded={showQr}>
            <QrCode className="mr-1 h-3.5 w-3.5" aria-hidden /> QR
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Apagar o link ${link.label}`}
            disabled={pending}
            onClick={async () => {
              if (!(await confirmar({ titulo: `Apagar o link "${link.label}"?`, texto: "Quem tiver o link ou o QR impresso não vai mais conseguir abrir.", acao: "Apagar", perigo: true }))) return;
              start(async () => {
                try {
                  await deleteShortLink(link.id);
                  toast.success("Link apagado");
                } catch (e) {
                  toast.error(errorMessage(e, "Não foi possível apagar"));
                }
              });
            }}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </div>
      </div>
      {showQr && (
        <div className="mt-3 flex items-end gap-3">
          <div className="rounded-xl bg-white p-2">
            <QRCodeSVG id={qrId} value={url} size={140} marginSize={2} />
          </div>
          <Button size="sm" variant="outline" onClick={downloadQr}>
            Baixar QR
          </Button>
        </div>
      )}
    </li>
  );
}

/** Links curtos com contador: para bio, Perfil no Google, panfleto e cartaz com QR. */
export function ShortLinksCard({ links, baseUrl, hasWhatsapp }: { links: ShortLinkView[]; baseUrl: string; hasWhatsapp: boolean }) {
  const [label, setLabel] = useState("");
  const [source, setSource] = useState<string>("ig");
  const [pending, start] = useTransition();

  function create(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      try {
        await createShortLink({ label, source });
        setLabel("");
        toast.success("Link criado");
      } catch (err) {
        toast.error(errorMessage(err, "Não foi possível criar o link"));
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Links curtos com contador</CardTitle>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Um link para cada lugar (bio do Instagram, Perfil no Google, panfleto, cartaz). Ele conta os cliques e abre o WhatsApp com o código da campanha, então dá para ver quantos viraram conversa e agendamento. Não guarda nada de quem clicou.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {hasWhatsapp ? (
          <form onSubmit={create} className="flex flex-wrap items-end gap-2">
            <label className="min-w-[12rem] flex-1 text-xs font-medium text-slate-600 dark:text-slate-400">
              Nome do link
              <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex.: Bio do Instagram" maxLength={60} className="mt-1" />
            </label>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              De onde o paciente vem
              <select value={source} onChange={(e) => setSource(e.target.value)} className="mt-1 block h-9 rounded-lg border border-input bg-transparent px-2 text-sm">
                {SHORT_LINK_SOURCES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" disabled={pending || !label.trim()}>
              {pending && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
              Criar link
            </Button>
          </form>
        ) : (
          <p className="text-sm text-amber-700 dark:text-amber-300">Cadastre o WhatsApp da clínica para criar links.</p>
        )}
        {links.length > 0 ? (
          <ul className="space-y-2">
            {links.map((l) => (
              <LinkRow key={l.id} link={l} baseUrl={baseUrl} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Nenhum link criado ainda.</p>
        )}
      </CardContent>
    </Card>
  );
}
