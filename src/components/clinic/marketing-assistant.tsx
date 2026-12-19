"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Copy, Download, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { generateMarketing, type MarketingResult } from "@/actions/marketing-assistant";
import type { AdBriefing, AdKind } from "@/lib/marketing-assistant";

const TABS: { id: AdKind; label: string; hint: string }[] = [
  { id: "google", label: "Google Ads", hint: "Campanha de pesquisa com palavras-chave, anúncios e CSV para o Google Ads Editor." },
  { id: "meta", label: "Meta Ads", hint: "Três variações de anúncio para Facebook e Instagram, com público sugerido." },
  { id: "relatorio", label: "Relatório de anúncios", hint: "Cole os números exportados do Google ou da Meta e receba a análise da semana." },
];

const card = "glass-surface p-5";

function copy(text: string) {
  navigator.clipboard.writeText(text).then(() => toast.success("Copiado"), () => toast.error("Não foi possível copiar"));
}

function Warnings({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <p className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="size-4" /> Ajustes feitos para seguir as regras de publicidade médica
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {items.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

function Result({ result }: { result: Extract<MarketingResult, { ok: true }> }) {
  if (result.kind === "relatorio")
    return (
      <div className={card}>
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => copy(result.text)}>
            <Copy className="size-4" /> Copiar
          </Button>
        </div>
        <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">{result.text}</div>
      </div>
    );

  if (result.kind === "meta") {
    const { variations, audience, warnings } = result.campaign;
    return (
      <div className="space-y-4">
        <Warnings items={warnings} />
        {variations.map((v, i) => (
          <div key={i} className={card}>
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-medium text-slate-500">Variação {i + 1} · botão “{v.cta}”</p>
              <Button variant="ghost" size="sm" onClick={() => copy(`${v.primaryText}\n\n${v.headline}\n${v.description}`)}>
                <Copy className="size-4" /> Copiar
              </Button>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800 dark:text-slate-200">{v.primaryText}</p>
            <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">{v.headline}</p>
            {v.description && <p className="text-sm text-slate-500">{v.description}</p>}
          </div>
        ))}
        <div className={card}>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">Público sugerido</p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {audience.ageMin && audience.ageMax ? `${audience.ageMin} a ${audience.ageMax} anos` : "Idade livre"}
            {audience.radiusKm ? ` · raio de ${audience.radiusKm} km` : ""}
            {audience.interests.length ? ` · interesses: ${audience.interests.join(", ")}` : ""}
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Na Meta, anúncios de saúde não podem segmentar por doença ou condição. Revise antes de publicar.
          </p>
        </div>
      </div>
    );
  }

  const { campaign, csv } = result;
  function download() {
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "campanha-google-ads.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="space-y-4">
      <Warnings items={campaign.warnings} />
      <div className={`${card} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {campaign.adGroups.length} grupos · {campaign.adGroups.reduce((n, g) => n + g.keywords.length, 0)} palavras-chave ·{" "}
          {campaign.negativeKeywords.length} negativas. Tudo sai <strong>pausado</strong>: revise e ative no Google Ads.
        </p>
        <Button onClick={download} className="h-9 rounded-full bg-emerald-600 px-4 text-white hover:bg-emerald-700">
          <Download className="size-4" /> Baixar CSV
        </Button>
      </div>
      {campaign.adGroups.map((g) => (
        <div key={g.name} className={card}>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{g.name}</p>
          <p className="mt-2 text-xs font-medium text-slate-500">Palavras-chave</p>
          <p className="text-sm text-slate-700 dark:text-slate-300">{g.keywords.join(" · ")}</p>
          <p className="mt-3 text-xs font-medium text-slate-500">Títulos (até 30 caracteres)</p>
          <ul className="text-sm text-slate-700 dark:text-slate-300">
            {g.headlines.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
          <p className="mt-3 text-xs font-medium text-slate-500">Descrições (até 90 caracteres)</p>
          <ul className="text-sm text-slate-700 dark:text-slate-300">
            {g.descriptions.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      ))}
      {campaign.negativeKeywords.length > 0 && (
        <div className={card}>
          <p className="text-xs font-medium text-slate-500">Palavras-chave negativas</p>
          <p className="text-sm text-slate-700 dark:text-slate-300">{campaign.negativeKeywords.join(" · ")}</p>
        </div>
      )}
    </div>
  );
}

export function MarketingAssistant() {
  const [kind, setKind] = useState<AdKind>("google");
  const [result, setResult] = useState<MarketingResult | null>(null);
  const [pending, start] = useTransition();
  const tab = TABS.find((t) => t.id === kind)!;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const num = (k: string) => Number(f.get(k)) || undefined;
    const briefing: AdBriefing = {
      service: String(f.get("service") ?? ""),
      audience: String(f.get("audience") ?? "") || undefined,
      differentials: String(f.get("differentials") ?? "") || undefined,
      objective: (String(f.get("objective") ?? "") || undefined) as AdBriefing["objective"],
      dailyBudget: num("dailyBudget"),
      radiusKm: num("radiusKm"),
      landingUrl: String(f.get("landingUrl") ?? "") || undefined,
      reportData: String(f.get("reportData") ?? "") || undefined,
    };
    start(async () => {
      const r = await generateMarketing(kind, briefing);
      if (!r.ok) toast.error(r.error);
      setResult(r);
    });
  }

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Tipo de assistente" className="glass-surface inline-flex max-w-full gap-1 overflow-x-auto !rounded-full p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={kind === t.id}
            onClick={() => {
              setKind(t.id);
              setResult(null);
            }}
            className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
              kind === t.id ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <form key={kind} onSubmit={submit} className={`${card} space-y-4`}>
        <p className="text-sm text-slate-600 dark:text-slate-400">{tab.hint}</p>
        {kind === "relatorio" ? (
          <div className="space-y-1.5">
            <Label htmlFor="reportData">Números das campanhas</Label>
            <Textarea id="reportData" name="reportData" rows={8} required placeholder="Cole aqui o relatório exportado (CSV ou texto): campanha, investimento, impressões, cliques, conversas..." />
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="service">O que anunciar</Label>
              <Input id="service" name="service" required maxLength={500} placeholder="Ex.: consulta de urologia, ultrassom de próstata, check-up masculino" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="audience">Público (opcional)</Label>
                <Input id="audience" name="audience" placeholder="Ex.: homens de 40 a 70 anos da região" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="objective">Objetivo</Label>
                <select id="objective" name="objective" defaultValue="whatsapp" className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm">
                  <option value="whatsapp">Conversas no WhatsApp</option>
                  <option value="ligacao">Ligações</option>
                  <option value="site">Visitas ao site</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="radiusKm">Raio de alcance (km)</Label>
                <Input id="radiusKm" name="radiusKm" type="number" min={1} max={200} defaultValue={20} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dailyBudget">Orçamento por dia (R$)</Label>
                <Input id="dailyBudget" name="dailyBudget" type="number" min={1} placeholder="Ex.: 30" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="differentials">Diferenciais reais da clínica (opcional)</Label>
              <Textarea id="differentials" name="differentials" rows={2} placeholder="Ex.: estacionamento, atendimento aos sábados, exames no mesmo dia, aceita convênios X e Y" />
            </div>
            {kind === "google" && (
              <div className="space-y-1.5">
                <Label htmlFor="landingUrl">Página de destino (opcional)</Label>
                <Input id="landingUrl" name="landingUrl" type="url" placeholder="https://..." />
              </div>
            )}
          </>
        )}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">
            Usa o nome, a cidade, as especialidades e o responsável técnico cadastrados. Conta no consumo de IA da clínica.
          </p>
          <Button type="submit" disabled={pending} className="h-9 rounded-full bg-emerald-600 px-4 text-white hover:bg-emerald-700">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            {pending ? "Gerando..." : "Gerar"}
          </Button>
        </div>
      </form>

      {result?.ok && result.kind === kind && <Result result={result} />}
    </div>
  );
}
