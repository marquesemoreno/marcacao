import type { Metadata } from "next";
import { TvPairScreen } from "@/components/tv/tv-pair-screen";

export const metadata: Metadata = { title: "Conectar TV", robots: { index: false, follow: false } };

/** Endereço que o app da TV abre: serve para qualquer clínica. */
export default function TvPairPage() {
  return <TvPairScreen />;
}
