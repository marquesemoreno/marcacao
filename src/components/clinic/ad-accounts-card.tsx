"use client";

import { useEffect, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, Plug, RefreshCw, Unplug, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  connectMetaAds,
  disconnectAdAccount,
  refreshAdMetrics,
  saveGoogleAdsAccount,
  setAdConsentMode,
  type AdAccountsView,
  type AdActionResult,
  type AdConnectionView,
} from "@/actions/ad-accounts";
import type { AdProvider } from "@/lib/ads/ad-accounts-server";
import { confirmar } from "@/lib/perguntar";

const card = "glass-surface p-5";
const primaryButton = "h-9 rounded-full bg-emerald-600 px-4 text-white hover:bg-emerald-700";
const NAME: Record<string, string> = { META_ADS: "Meta Ads", GOOGLE_ADS: "Google Ads" };
const KIND: Record<string, string> = { CONNECT: "Conexão", METRICS: "Métricas", CONVERSIONS: "Conversões", DISCONNECT: "Desconexão" };
const GADS_MSG: Record<string, string> = {
  ok: "Google autorizado. Agora informe a conta e as ações de conversão.",
  cancelado: "Conexão com o Google cancelada.",
  demo: "A clínica de demonstração não conecta conta real.",
};

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "nunca");
const fmtInt = (n: number) => n.toLocaleString("pt-BR");

function useAction() {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<AdActionResult>, okMsg: string) =>
    start(async () => {
      try {
        const result = await fn();
        if (result.ok) toast.success(okMsg);
        else toast.error(result.error);
      } catch {
        toast.error("Não foi possível concluir. Tente de novo.");
      }
    });
  return { pending, run };
}

function StatusBadge({ c }: { c: AdConnectionView }) {
  if (c.status === "ACTIVE")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
        <CheckCircle2 className="size-3.5" /> Conectada
      </span>
    );
  if (c.status === "PENDING")
    return <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">Falta escolher a conta</span>;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-950/40 dark:text-red-200">
      <XCircle className="size-3.5" /> Token recusado — conecte de novo
    </span>
  );
}

function Metrics({ c }: { c: AdConnectionView }) {
  if (!c.lastSyncAt) return null;
  const rows = c.metrics.slice(0, 10);
  const total = c.metrics.reduce((a, m) => ({ i: a.i + m.impressions, k: a.k + m.clicks, c: a.c + m.cost }), { i: 0, k: 0, c: 0 });
  const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: c.currency || "BRL" });
  return (
    <div className="mt-3 overflow-x-auto">
      <p className="mb-1 text-xs text-slate-600 dark:text-slate-400">
        Últimos 30 dias · {fmtInt(total.i)} impressões · {fmtInt(total.k)} cliques · {money(total.c)} investidos
      </p>
      {rows.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-slate-500">
            <tr>
              <th className="py-1 font-medium">Campanha</th>
              <th className="py-1 text-right font-medium">Impressões</th>
              <th className="py-1 text-right font-medium">Cliques</th>
              <th className="py-1 text-right font-medium">Investido</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1 pr-2">{m.name}</td>
                <td className="py-1 text-right tabular-nums">{fmtInt(m.impressions)}</td>
                <td className="py-1 text-right tabular-nums">{fmtInt(m.clicks)}</td>
                <td className="py-1 text-right tabular-nums">{money(m.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ConnectedFooter({ c }: { c: AdConnectionView }) {
  const { pending, run } = useAction();
  const p = c.provider as AdProvider;
  return (
    <div className="mt-3 space-y-3">
      <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={c.onlyWithConsent}
          disabled={pending}
          onChange={(e) => run(() => setAdConsentMode(p, e.target.checked), "Preferência salva")}
        />
        <span>Enviar conversões só de pacientes que deram consentimento de marketing nesta clínica</span>
      </label>
      <div className="flex flex-wrap gap-2">
        {c.status !== "PENDING" && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => refreshAdMetrics(p), "Métricas atualizadas")}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Atualizar métricas
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={async () => {
            if (await confirmar({ titulo: `Desconectar ${NAME[p]}?`, texto: "As conversões param de ir para essa conta.", acao: "Desconectar", perigo: true })) run(() => disconnectAdAccount(p), "Conta desconectada");
          }}
        >
          <Unplug className="size-4" /> Desconectar
        </Button>
      </div>
    </div>
  );
}

function MetaPanel({ c }: { c: AdConnectionView | null }) {
  const { pending, run } = useAction();
  const [editing, setEditing] = useState(!c);
  const [accountId, setAccountId] = useState(c?.accountId ?? "");
  const [pixelId, setPixelId] = useState(c?.pixelId ?? "");
  const [token, setToken] = useState("");
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Meta Ads (Facebook e Instagram)</h3>
        {c && <StatusBadge c={c} />}
      </div>
      {c && (
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {c.accountName} · {c.accountId} · pixel {c.pixelId} · token {c.tokenHint} · métricas de {fmtDate(c.lastSyncAt)}
        </p>
      )}
      {c?.lastError && <p className="mt-1 text-sm text-red-700 dark:text-red-300">Último erro: {c.lastError}</p>}
      {editing ? (
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const result = await connectMetaAds({ accountId, pixelId, token });
              if (result.ok) {
                setToken("");
                setEditing(false);
              }
              return result;
            }, "Meta Ads conectada");
          }}
        >
          <div>
            <Label htmlFor="meta-acc">ID da conta de anúncios</Label>
            <Input id="meta-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)} placeholder="act_123456789" required />
          </div>
          <div>
            <Label htmlFor="meta-px">ID do pixel / conjunto de dados</Label>
            <Input id="meta-px" value={pixelId} onChange={(e) => setPixelId(e.target.value)} placeholder="123456789012345" required />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="meta-tk">Token do usuário do sistema</Label>
            <Input id="meta-tk" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="EAA…" required />
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Gerenciador de Negócios › Usuários do sistema › Gerar token, com ads_read e ads_management, e acesso à conta e ao pixel. O token fica
              guardado cifrado e não aparece mais aqui.
            </p>
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={pending} className={primaryButton}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />} Conferir e conectar
            </Button>
            {c && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
            )}
          </div>
        </form>
      ) : (
        c && (
          <>
            <Metrics c={c} />
            <ConnectedFooter c={c} />
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setEditing(true)}>
              Trocar token ou conta
            </Button>
          </>
        )
      )}
    </section>
  );
}

function GooglePanel({ c, configured }: { c: AdConnectionView | null; configured: boolean }) {
  const { pending, run } = useAction();
  const [editing, setEditing] = useState(c?.status === "PENDING");
  const [customerId, setCustomerId] = useState(c?.accountId ?? "");
  const [loginId, setLoginId] = useState(c?.loginCustomerId ?? "");
  const [sched, setSched] = useState(c?.conversionActionScheduled ?? "");
  const [att, setAtt] = useState(c?.conversionActionAttended ?? "");
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Google Ads</h3>
        {c && <StatusBadge c={c} />}
      </div>
      {!configured ? (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">A integração com o Google Ads ainda não está ligada nesta instalação.</p>
      ) : !c ? (
        <div className="mt-2 space-y-2">
          <p className="text-sm text-slate-600 dark:text-slate-400">Entre com a conta Google que administra os anúncios da clínica.</p>
          <a href="/api/ads/google/connect" className={cn(buttonVariants(), primaryButton)}>
              <Plug className="size-4" /> Conectar Google Ads
            </a>
        </div>
      ) : (
        <>
          {c.accountId && (
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {c.accountName} · {c.accountId} · agendou {c.conversionActionScheduled ?? "—"} · compareceu {c.conversionActionAttended ?? "—"} · métricas de{" "}
              {fmtDate(c.lastSyncAt)}
            </p>
          )}
          {c.lastError && <p className="mt-1 text-sm text-red-700 dark:text-red-300">Último erro: {c.lastError}</p>}
          {c.status === "ERROR" && (
            <a href="/api/ads/google/connect" className={buttonVariants({ size: "sm", className: "mt-2" })}>
                <Plug className="size-4" /> Autorizar de novo
              </a>
          )}
          {editing ? (
            <form
              className="mt-3 grid gap-3 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  const result = await saveGoogleAdsAccount({ customerId, loginCustomerId: loginId, scheduledActionId: sched, attendedActionId: att });
                  if (result.ok) setEditing(false);
                  return result;
                }, "Conta Google Ads salva");
              }}
            >
              <div>
                <Label htmlFor="g-cid">ID do cliente (conta de anúncios)</Label>
                <Input id="g-cid" value={customerId} onChange={(e) => setCustomerId(e.target.value)} placeholder="123-456-7890" required />
              </div>
              <div>
                <Label htmlFor="g-mcc">ID da conta administradora (se houver)</Label>
                <Input id="g-mcc" value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder="opcional" />
              </div>
              <div>
                <Label htmlFor="g-s">Ação de conversão “Agendamento”</Label>
                <Input id="g-s" value={sched} onChange={(e) => setSched(e.target.value)} placeholder="ID numérico (ctId)" />
              </div>
              <div>
                <Label htmlFor="g-a">Ação de conversão “Comparecimento”</Label>
                <Input id="g-a" value={att} onChange={(e) => setAtt(e.target.value)} placeholder="opcional" />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 sm:col-span-2">
                Metas › Conversões › a ação (tipo Importação, por cliques): o número depois de <code>ctId=</code> na URL. Sem ação preenchida, só as métricas são lidas.
              </p>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" disabled={pending} className={primaryButton}>
                  {pending ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />} Conferir e salvar
                </Button>
                {c.status !== "PENDING" && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                    Cancelar
                  </Button>
                )}
              </div>
            </form>
          ) : (
            <>
              <Metrics c={c} />
              <Button size="sm" variant="ghost" className="mt-2" onClick={() => setEditing(true)}>
                Trocar conta ou ações de conversão
              </Button>
            </>
          )}
          <ConnectedFooter c={c} />
        </>
      )}
    </section>
  );
}

export function AdAccountsCard({ view }: { view: AdAccountsView }) {
  const params = useSearchParams();
  useEffect(() => {
    const g = params.get("gads");
    if (!g) return;
    if (g === "erro") toast.error(`Não foi possível conectar o Google Ads (${params.get("motivo") ?? "erro"}).`);
    else if (GADS_MSG[g]) toast[g === "ok" ? "success" : "message"](GADS_MSG[g]);
  }, [params]);

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Contas de anúncio</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Conecte as contas da clínica para ver o investimento por campanha e devolver às plataformas quem agendou. Vai só o evento e o identificador do
          clique — nunca nome, telefone ou dado de saúde.
        </p>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <MetaPanel c={view.meta} />
        <GooglePanel c={view.google} configured={view.googleConfigured} />
      </div>
      {view.logs.length > 0 && (
        <details className={card}>
          <summary className="cursor-pointer text-sm font-semibold">Histórico de envios e erros ({view.logs.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {view.logs.map((l) => (
              <li key={l.id} className="flex flex-wrap gap-x-2">
                <span className="tabular-nums text-slate-500">{fmtDate(l.createdAt)}</span>
                <span>{NAME[l.provider] ?? l.provider}</span>
                <span>· {KIND[l.kind] ?? l.kind}</span>
                <span className={l.ok ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}>
                  · {l.ok ? "ok" : "erro"}
                  {l.count ? ` (${l.count})` : ""}
                </span>
                {l.detail && <span className="text-slate-600 dark:text-slate-400">· {l.detail}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
