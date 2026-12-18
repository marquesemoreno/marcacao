"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { testConnection } from "@/actions/connections";
import type { ConnectionCard, ConnectionState } from "@/lib/connections";

const BADGE: Record<ConnectionState, { text: string; className: string }> = {
  ok: { text: "Funcionando", className: "bg-emerald-600/10 text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-300" },
  atencao: { text: "Atenção", className: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  erro: { text: "Com erro", className: "bg-red-600/10 text-red-700 dark:text-red-300" },
  desligado: { text: "Desligado", className: "bg-slate-500/10 text-slate-600 dark:text-slate-400" },
};

function when(d: Date | null): string | null {
  if (!d) return null;
  const min = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (min < 60) return `há ${Math.max(min, 1)} min`;
  if (min < 48 * 60) return `há ${Math.round(min / 60)} h`;
  return `em ${new Date(d).toLocaleDateString("pt-BR")}`;
}

function Row({ c }: { c: ConnectionCard }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ healthy: boolean; detail: string } | null>(null);
  const badge = BADGE[c.state];
  const last = when(c.lastActivityAt);

  function test() {
    start(async () => {
      try {
        const r = await testConnection(c.key);
        setResult(r);
        if (r.healthy) toast.success(`${c.label}: ${r.detail}`);
        else toast.error(`${c.label}: ${r.detail}`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Não foi possível testar agora");
      }
    });
  }

  return (
    <li className="glass-surface !rounded-3xl p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{c.label}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}>{badge.text}</span>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{c.detail}</p>
          {last && <p className="mt-0.5 text-xs text-slate-500">Última atividade {last}</p>}
          {result && (
            <p className={`mt-1 text-xs ${result.healthy ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}`}>
              Teste agora: {result.detail}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {c.testable && (
            <Button size="sm" variant="outline" onClick={test} disabled={pending}>
              {pending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />}
              Testar
            </Button>
          )}
          {c.href && (
            <Link
              href={c.href}
              prefetch={false}
              className="inline-flex items-center rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-900/5 dark:text-slate-200 dark:hover:bg-white/10"
            >
              Configurar <ChevronRight className="ml-0.5 h-3.5 w-3.5" aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}

export function ConnectionsList({ cards }: { cards: ConnectionCard[] }) {
  return (
    <>
      <ul className="space-y-3">
        {cards.map((c) => (
          <Row key={c.key} c={c} />
        ))}
      </ul>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        WhatsApp, Instagram e o sistema da clínica são conferidos sozinhos a cada 15 minutos. E-mail e SMS são da plataforma: se aparecer desligado, fale com a TIVDC.
      </p>
    </>
  );
}
