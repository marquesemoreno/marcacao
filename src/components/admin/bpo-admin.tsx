"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/clinic/page-header";
import { toast } from "sonner";
import { createBpoMember, createEscritorio, linkClinicToEscritorio, setBpoMemberActive, unlinkEntidade, type getBpoAdmin } from "@/actions/fin-admin";

type Data = Awaited<ReturnType<typeof getBpoAdmin>>;

const input = "h-9 rounded-md border border-slate-300 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900";
const btn = "h-9 rounded-md bg-slate-900 px-3 text-sm font-semibold text-white disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900";
const link = "text-xs font-medium text-slate-500 underline underline-offset-2 hover:text-slate-800 dark:hover:text-slate-200";
const PAPEIS: Record<string, string> = { SOCIO: "Sócio", ANALISTA: "Analista", CONTADOR_LEITURA: "Contador (só leitura)" };

/** /admin/bpo — escritórios de BPO financeiro, pessoas e clínicas da carteira. */
export function BpoAdmin({ data }: { data: Data }) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, okMsg: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(okMsg);
        after?.();
      }
    });

  const [novo, setNovo] = useState({ nome: "", cnpj: "" });

  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader
          title="BPO financeiro"
          subtitle="Escritórios, quem trabalha neles e as clínicas de cada carteira."
          search={false}
          actions={
            <Link href="/bpo" className="glass-surface inline-flex h-9 items-center !rounded-full px-4 text-sm font-medium">
              Abrir a carteira
            </Link>
          }
        />

        {data.escritorios.map((e) => (
          <Escritorio key={e.id} e={e} clinicas={data.clinicasLivres} pending={pending} run={run} />
        ))}

        <section className="glass-surface space-y-3 p-5">
          <h2 className="font-semibold">Novo escritório</h2>
          <div className="flex flex-wrap gap-2">
            <input className={`${input} w-64`} placeholder="Nome (ex.: Sinergia)" aria-label="Nome do escritório" value={novo.nome} onChange={(ev) => setNovo({ ...novo, nome: ev.target.value })} />
            <input className={`${input} w-48`} placeholder="CNPJ (opcional)" aria-label="CNPJ do escritório" value={novo.cnpj} onChange={(ev) => setNovo({ ...novo, cnpj: ev.target.value })} />
            <button type="button" className={btn} disabled={pending} onClick={() => run(() => createEscritorio(novo.nome, novo.cnpj), "Escritório criado.", () => setNovo({ nome: "", cnpj: "" }))}>
              Criar
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function Escritorio({
  e,
  clinicas,
  pending,
  run,
}: {
  e: Data["escritorios"][number];
  clinicas: Data["clinicasLivres"];
  pending: boolean;
  run: (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, okMsg: string, after?: () => void) => void;
}) {
  const vazio = { name: "", email: "", password: "", papel: "ANALISTA" };
  const [pessoa, setPessoa] = useState(vazio);
  const [clinicId, setClinicId] = useState("");

  return (
    <section className="glass-surface space-y-5 p-5" aria-labelledby={`esc-${e.id}`}>
      <h2 id={`esc-${e.id}`} className="text-lg font-semibold">
        {e.nome} {e.cnpj && <span className="text-sm font-normal text-slate-500">· {e.cnpj}</span>}
      </h2>

      <div>
        <h3 className="text-sm font-semibold">Pessoas</h3>
        {e.membros.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">Ninguém cadastrado ainda.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {e.membros.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className={m.ativo ? "" : "text-slate-400 line-through"}>
                  {m.user.name} <span className="text-slate-500">· {m.user.email} · {PAPEIS[m.papel] ?? m.papel}</span>
                </span>
                <button type="button" className={link} disabled={pending} onClick={() => run(() => setBpoMemberActive(m.id, !m.ativo), m.ativo ? "Acesso desativado." : "Acesso reativado.")}>
                  {m.ativo ? "Desativar" : "Reativar"}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <input className={`${input} w-44`} placeholder="Nome" aria-label="Nome da pessoa" value={pessoa.name} onChange={(ev) => setPessoa({ ...pessoa, name: ev.target.value })} />
          <input className={`${input} w-56`} placeholder="E-mail" type="email" aria-label="E-mail da pessoa" value={pessoa.email} onChange={(ev) => setPessoa({ ...pessoa, email: ev.target.value })} />
          <input className={`${input} w-40`} placeholder="Senha inicial" type="password" autoComplete="new-password" aria-label="Senha inicial" value={pessoa.password} onChange={(ev) => setPessoa({ ...pessoa, password: ev.target.value })} />
          <select className={input} aria-label="Papel" value={pessoa.papel} onChange={(ev) => setPessoa({ ...pessoa, papel: ev.target.value })}>
            {Object.entries(PAPEIS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button type="button" className={btn} disabled={pending} onClick={() => run(() => createBpoMember({ escritorioId: e.id, ...pessoa }), "Pessoa cadastrada.", () => setPessoa(vazio))}>
            Adicionar
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500">Sócio fecha e reabre o mês; analista classifica e prepara; contador só lê.</p>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Clínicas na carteira</h3>
        {e.entidades.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">Nenhuma clínica ainda.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {e.entidades.map((ent) => (
              <li key={ent.id} className="flex items-center justify-between gap-2 py-1.5">
                <span>
                  {ent.nome} <span className="text-slate-500">· fonte {ent.fonteLancamentos === "ERP" ? "sistema da clínica" : ent.fonteLancamentos}</span>
                </span>
                <button type="button" className={link} disabled={pending} onClick={() => run(() => unlinkEntidade(ent.id), "Tirada da carteira.")}>
                  Tirar da carteira
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <select className={`${input} w-72`} aria-label="Clínica para a carteira" value={clinicId} onChange={(ev) => setClinicId(ev.target.value)}>
            <option value="">Escolha a clínica…</option>
            {clinicas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button type="button" className={btn} disabled={pending || !clinicId} onClick={() => run(() => linkClinicToEscritorio(e.id, clinicId), "Clínica na carteira.", () => setClinicId(""))}>
            Colocar na carteira
          </button>
        </div>
      </div>
    </section>
  );
}
