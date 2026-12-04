"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, ExternalLink, Globe, Loader2, MessageCircle, Save, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { qualifyProspectCsv, saveProspectsAsLeads } from "@/actions/prospecting";
import { firstMessage, phoneBR, type FunnelResult } from "@/lib/prospect-funnel";

type Candidate = FunnelResult["candidates"][number];
const card = "rounded-2xl bg-white p-5 dark:bg-slate-900";
export const SITE_DRAFT_KEY = "prospect-site-draft";

export function ProspectingPanel() {
  const router = useRouter();
  const [result, setResult] = useState<FunnelResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sender, setSender] = useState("");
  const [pending, start] = useTransition();
  const [saving, startSave] = useTransition();

  useEffect(() => setSender(localStorage.getItem("prospect-sender") ?? ""), []);
  const keyOf = (c: Candidate) => c.placeId || `${c.title}-${c.phone}`;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const file = f.get("csv") as File | null;
    if (!file || !file.size) { toast.error("Escolha a planilha."); return; }
    localStorage.setItem("prospect-sender", sender);
    start(async () => {
      const csv = await file.text();
      const r = await qualifyProspectCsv(csv, {
        niche: String(f.get("niche") ?? ""),
        city: String(f.get("city") ?? ""),
        minRating: Number(f.get("minRating")) || 4,
        minReviews: Number(f.get("minReviews")) || 0,
        requireMobile: f.get("requireMobile") === "on",
        requireNoSite: f.get("requireNoSite") === "on",
      });
      if (r.error) { toast.error(r.error); return; }
      setResult(r);
      setSelected(new Set(r.candidates.map(keyOf)));
    });
  }

  const message = (c: Candidate) => firstMessage(c, sender.trim() || "[seu nome]");

  function saveLeads() {
    if (!result) return;
    const items = result.candidates
      .filter((c) => selected.has(keyOf(c)))
      .map((c) => ({
        title: c.title,
        phone: c.phone,
        category: c.category,
        city: c.city,
        neighborhood: c.neighborhood,
        notes: `Prospecção Maps · nota ${c.rating} (${c.reviews} avaliações) · ${c.website ? `só rede social: ${c.website}` : "sem site"}${c.link ? ` · ${c.link}` : ""}`,
      }));
    startSave(async () => {
      const r = await saveProspectsAsLeads(items);
      toast.success(`${r.created} guardados em Leads B2B${r.skipped ? ` · ${r.skipped} já existiam ou sem telefone válido` : ""}`);
    });
  }

  function makeSite(c: Candidate) {
    sessionStorage.setItem(
      SITE_DRAFT_KEY,
      JSON.stringify({
        nome: c.title,
        oQueFaz: c.category,
        cidade: c.city,
        bairro: c.neighborhood,
        whatsapp: phoneBR(c.phone),
        endereco: c.address,
        nota: c.rating ? String(c.rating).replace(".", ",") : "",
        nAvaliacoes: c.reviews ? String(c.reviews) : "",
        fotoHero: c.images[0] ?? c.thumbnail ?? "",
        fotos: c.images.slice(1, 7),
        avaliacoes: c.userReviews.filter((r) => r.rating >= 4).slice(0, 3).map((r) => ({ texto: r.text, autor: r.name.split(" ").map((p, i) => (i ? `${p[0]}.` : p)).slice(0, 2).join(" ") })),
      }),
    );
    router.push("/admin/sites?novo=1");
  }

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className={`${card} grid grid-cols-1 gap-4 md:grid-cols-3`}>
        <div className="space-y-1.5 md:col-span-3">
          <Label htmlFor="csv">Planilha do scraper (CSV)</Label>
          <Input id="csv" name="csv" type="file" accept=".csv,text/csv" required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="niche">Palavras do nicho</Label>
          <Input id="niche" name="niche" placeholder="clinica|consultorio|odonto" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="city">Cidade</Label>
          <Input id="city" name="city" placeholder="Vitória da Conquista" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sender">Seu nome na mensagem</Label>
          <Input id="sender" value={sender} onChange={(e) => setSender(e.target.value)} placeholder="Primeiro nome" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="minRating">Nota acima de</Label>
          <Input id="minRating" name="minRating" type="number" step="0.1" min={0} max={5} defaultValue={4} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="minReviews">Mínimo de avaliações</Label>
          <Input id="minReviews" name="minReviews" type="number" min={0} defaultValue={15} />
        </div>
        <div className="flex flex-col justify-end gap-2 text-sm text-slate-700 dark:text-slate-300">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="requireMobile" defaultChecked /> Só com celular (WhatsApp)
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="requireNoSite" defaultChecked /> Só sem site próprio
          </label>
        </div>
        <div className="md:col-span-3 flex justify-end">
          <Button type="submit" disabled={pending} className="bg-emerald-600 text-white hover:bg-emerald-700">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Aplicar funil
          </Button>
        </div>
      </form>

      {result && (
        <>
          <div className={card}>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">Funil</p>
            <ol className="mt-2 space-y-1 text-sm text-slate-600 dark:text-slate-400">
              {result.stages.map(([name, n]) => (
                <li key={name} className="flex justify-between gap-4 tabular-nums">
                  <span>{name}</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{n}</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-xs text-slate-500">
              Do nicho, {result.withSite} de {result.nicheTotal} já têm site próprio. O CNPJ não é conferido aqui: para isso use a skill no Claude Code.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {result.candidates.length} empresas · {selected.size} selecionadas
            </p>
            <Button onClick={saveLeads} disabled={saving || !selected.size} variant="outline">
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Guardar selecionadas em Leads B2B
            </Button>
          </div>

          <div className="space-y-3">
            {result.candidates.map((c) => {
              const k = keyOf(c);
              const msg = message(c);
              return (
                <div key={k} className={`${card} space-y-3`}>
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${c.title}`}
                      className="mt-1"
                      checked={selected.has(k)}
                      onChange={(e) => {
                        const next = new Set(selected);
                        if (e.target.checked) next.add(k);
                        else next.delete(k);
                        setSelected(next);
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{c.title}</p>
                      <p className="text-sm text-slate-500">
                        {c.category} · nota {String(c.rating).replace(".", ",")} ({c.reviews}) · {c.phone}
                        {c.neighborhood ? ` · ${c.neighborhood}` : ""}
                        {c.website ? ` · rede social` : " · sem site"}
                      </p>
                    </div>
                    {c.link && (
                      <a href={c.link} target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-slate-900" aria-label="Abrir no Google Maps">
                        <ExternalLink className="size-4" />
                      </a>
                    )}
                  </div>
                  <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-300">{msg}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(msg).then(() => toast.success("Mensagem copiada"))}>
                      <Copy className="size-4" /> Copiar mensagem
                    </Button>
                    {c.mobile && (
                      <Button size="sm" variant="ghost" render={<a href={`https://wa.me/55${phoneBR(c.phone)}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" />} nativeButton={false}>
                        <MessageCircle className="size-4" /> Abrir no WhatsApp
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => makeSite(c)}>
                      <Globe className="size-4" /> Criar site de prévia
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
