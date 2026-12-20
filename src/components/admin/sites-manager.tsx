"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Copy, ExternalLink, Loader2, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { deletePreviewSite, savePreviewSite, writePreviewSiteCopy } from "@/actions/preview-sites";
import { previewSiteSchema, renderPreviewSite, type PreviewSiteInput } from "@/lib/preview-site";
import { SITE_DRAFT_KEY } from "@/components/admin/prospecting-panel";
import { confirmar } from "@/lib/perguntar";

type SiteRow = { id: string; slug: string; nome: string; dados: unknown; updatedAt: string };
type Item = { titulo: string; desc: string };

const card = "rounded-2xl bg-white p-5 dark:bg-slate-900";
const EMPTY: PreviewSiteInput = { nome: "", oQueFaz: "", cidade: "", whatsapp: "", cor: "#0E7490", titulo: "" };

// Listas no formulário: uma por linha, "Título | descrição".
const toLines = (xs: Item[] | undefined) => (xs ?? []).map((x) => (x.desc ? `${x.titulo} | ${x.desc}` : x.titulo)).join("\n");
const fromLines = (s: string): Item[] =>
  s.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [titulo, ...rest] = l.split("|");
    return { titulo: titulo.trim(), desc: rest.join("|").trim() };
  });
const reviewsToLines = (xs: { texto: string; autor?: string }[] | undefined) => (xs ?? []).map((x) => (x.autor ? `${x.texto} | ${x.autor}` : x.texto)).join("\n");
const reviewsFromLines = (s: string) => fromLines(s).map((x) => ({ texto: x.titulo, autor: x.desc }));

function Editor({ id, initial, onDone }: { id: string | null; initial: PreviewSiteInput; onDone: () => void }) {
  const [d, setD] = useState<PreviewSiteInput>(initial);
  const [servicos, setServicos] = useState(toLines(initial.servicos as Item[]));
  const [passos, setPassos] = useState(toLines(initial.passos as Item[]));
  const [avaliacoes, setAvaliacoes] = useState(reviewsToLines(initial.avaliacoes as { texto: string; autor?: string }[]));
  const [fotos, setFotos] = useState((initial.fotos ?? []).join("\n"));
  const [writing, startWrite] = useTransition();
  const [saving, startSave] = useTransition();

  const full: PreviewSiteInput = {
    ...d,
    servicos: fromLines(servicos),
    passos: fromLines(passos),
    avaliacoes: reviewsFromLines(avaliacoes),
    fotos: fotos.split("\n").map((f) => f.trim()).filter(Boolean),
  };
  const parsed = useMemo(() => previewSiteSchema.safeParse(full), [JSON.stringify(full)]); // eslint-disable-line react-hooks/exhaustive-deps
  const html = parsed.success ? renderPreviewSite(parsed.data, "TIVDC") : null;
  const set = (k: keyof PreviewSiteInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD({ ...d, [k]: e.target.value });

  function writeWithAi() {
    startWrite(async () => {
      const r = await writePreviewSiteCopy({
        nome: d.nome,
        oQueFaz: d.oQueFaz,
        cidade: d.cidade,
        bairro: d.bairro,
        avaliacoes: reviewsFromLines(avaliacoes).map((a) => a.texto),
        notas: d.subtitulo,
      });
      if (!r.ok) { toast.error(r.error); return; }
      setD({ ...d, titulo: r.copy.titulo || d.titulo, subtitulo: r.copy.subtitulo || d.subtitulo, cta: r.copy.cta || d.cta });
      if (r.copy.servicos.length) setServicos(toLines(r.copy.servicos));
      if (r.copy.passos.length) setPassos(toLines(r.copy.passos));
      toast.success("Textos escritos. Revise antes de salvar.");
    });
  }

  function save() {
    startSave(async () => {
      const r = await savePreviewSite(id, full);
      if (!r.ok) { toast.error(r.error); return; }
      toast.success(`Salvo em /previa/${r.slug}`);
      onDone();
    });
  }

  const field = (k: keyof PreviewSiteInput, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`site-${k}`}>{label}</Label>
      <Input id={`site-${k}`} value={(d[k] as string) ?? ""} onChange={set(k)} {...props} />
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className={`${card} space-y-4`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {field("nome", "Nome da empresa")}
          {field("oQueFaz", "O que faz", { placeholder: "Ex.: Clínica odontológica" })}
          {field("cidade", "Cidade")}
          {field("bairro", "Bairro")}
          {field("whatsapp", "WhatsApp (com DDD)")}
          <div className="space-y-1.5">
            <Label htmlFor="site-cor">Cor da marca</Label>
            <div className="flex gap-2">
              <input type="color" aria-label="Escolher cor" value={d.cor} onChange={(e) => setD({ ...d, cor: e.target.value })} className="h-9 w-12 rounded" />
              <Input id="site-cor" value={d.cor} onChange={set("cor")} />
            </div>
          </div>
          {field("nota", "Nota no Google", { placeholder: "4,9" })}
          {field("nAvaliacoes", "Nº de avaliações")}
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
          <p className="text-xs text-slate-600 dark:text-slate-400">A IA escreve título, serviços e passos a partir do ramo e das avaliações. Nada de preço ou dado inventado.</p>
          <Button size="sm" onClick={writeWithAi} disabled={writing || !d.nome || !d.oQueFaz || !d.cidade}>
            {writing ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Escrever com IA
          </Button>
        </div>
        {field("titulo", "Título principal")}
        <div className="space-y-1.5">
          <Label htmlFor="site-sub">Subtítulo</Label>
          <Textarea id="site-sub" rows={2} value={d.subtitulo ?? ""} onChange={set("subtitulo")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="site-servicos">Serviços (um por linha: título | descrição)</Label>
          <Textarea id="site-servicos" rows={4} value={servicos} onChange={(e) => setServicos(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="site-passos">Como funciona (um por linha: título | descrição)</Label>
          <Textarea id="site-passos" rows={3} value={passos} onChange={(e) => setPassos(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="site-aval">Avaliações reais (uma por linha: texto | autor abreviado)</Label>
          <Textarea id="site-aval" rows={3} value={avaliacoes} onChange={(e) => setAvaliacoes(e.target.value)} />
        </div>
        {field("fotoHero", "Foto principal (link https)")}
        <div className="space-y-1.5">
          <Label htmlFor="site-fotos">Galeria (um link https por linha)</Label>
          <Textarea id="site-fotos" rows={3} value={fotos} onChange={(e) => setFotos(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {field("endereco", "Endereço")}
          {field("horario", "Horário")}
          {field("cta", "Texto do botão")}
          {field("msgWhats", "Mensagem que abre no WhatsApp")}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!parsed.success && <p className="mr-auto text-xs text-amber-700">{`${parsed.error.issues[0].path.join(".")}: ${parsed.error.issues[0].message}`}</p>}
          <Button variant="ghost" onClick={onDone}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving || !parsed.success} className="bg-emerald-600 text-white hover:bg-emerald-700">
            {saving && <Loader2 className="size-4 animate-spin" />} Salvar site
          </Button>
        </div>
      </div>
      <div className={`${card} xl:sticky xl:top-4 xl:self-start`}>
        <p className="mb-2 text-xs font-medium text-slate-500">Pré-visualização</p>
        {html ? (
          <iframe title="Pré-visualização do site" srcDoc={html} sandbox="allow-popups" className="h-[75vh] w-full rounded-xl border border-slate-200 dark:border-slate-700" />
        ) : (
          <p className="text-sm text-slate-500">Preencha nome, ramo, cidade, WhatsApp, cor e título para ver o site.</p>
        )}
      </div>
    </div>
  );
}

export function SitesManager({ sites }: { sites: SiteRow[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const [editing, setEditing] = useState<{ id: string | null; initial: PreviewSiteInput } | null>(null);
  const [deleting, startDelete] = useTransition();

  useEffect(() => {
    if (params.get("novo") !== "1") return;
    const draft = sessionStorage.getItem(SITE_DRAFT_KEY);
    sessionStorage.removeItem(SITE_DRAFT_KEY);
    setEditing({ id: null, initial: { ...EMPTY, ...(draft ? (JSON.parse(draft) as Partial<PreviewSiteInput>) : {}) } });
    router.replace("/admin/sites");
  }, [params, router]);

  if (editing)
    return (
      <Editor
        id={editing.id}
        initial={editing.initial}
        onDone={() => {
          setEditing(null);
          router.refresh();
        }}
      />
    );

  const url = (slug: string) => `${window.location.origin}/previa/${slug}`;
  return (
    <div className="space-y-3">
      <Button onClick={() => setEditing({ id: null, initial: EMPTY })} className="bg-emerald-600 text-white hover:bg-emerald-700">
        <Plus className="size-4" /> Novo site
      </Button>
      {sites.length === 0 && <p className={`${card} text-sm text-slate-500`}>Nenhum site ainda. Crie um aqui ou pela Prospecção (“Criar site de prévia”).</p>}
      {sites.map((s) => (
        <div key={s.id} className={`${card} flex flex-wrap items-center gap-3`}>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-slate-900 dark:text-slate-100">{s.nome}</p>
            <p className="text-sm text-slate-500">/previa/{s.slug} · atualizado em {new Date(s.updatedAt).toLocaleDateString("pt-BR")}</p>
          </div>
          <Button size="sm" variant="ghost" render={<a href={`/previa/${s.slug}`} target="_blank" rel="noopener noreferrer" />} nativeButton={false}>
            <ExternalLink className="size-4" /> Abrir
          </Button>
          <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(url(s.slug)).then(() => toast.success("Link copiado"))}>
            <Copy className="size-4" /> Copiar link
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing({ id: s.id, initial: s.dados as PreviewSiteInput })}>
            <Pencil className="size-4" /> Editar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={deleting}
            aria-label={`Apagar ${s.nome}`}
            onClick={async () => {
              if (!(await confirmar({ titulo: `Apagar o site de ${s.nome}?`, texto: "O link para de funcionar.", acao: "Apagar", perigo: true }))) return;
              startDelete(async () => {
                await deletePreviewSite(s.id);
                router.refresh();
              });
            }}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
    </div>
  );
}
