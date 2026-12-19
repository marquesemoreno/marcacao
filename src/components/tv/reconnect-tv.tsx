"use client";

/** Único botão da tela: já vem focado para o OK do controle remoto. */
export function ReconnectTv() {
  return (
    <button type="button" autoFocus onClick={() => window.location.assign("/tv/parear")} className="rounded-full bg-emerald-600 px-8 py-4 text-2xl font-semibold text-white outline-none focus:ring-4 focus:ring-white">
      Conectar esta TV de novo
    </button>
  );
}
