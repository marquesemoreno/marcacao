import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-url";

/** Só as páginas institucionais. As do marketplace (/buscar, /clinicas, /procedimentos)
 *  ficam de fora: o site não as divulga (docs/prompt-ajuste-site.md). */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages: { path: string; priority: number; changeFrequency: "weekly" | "monthly" | "yearly" }[] = [
    { path: "/", priority: 1, changeFrequency: "weekly" },
    { path: "/demonstracao", priority: 0.8, changeFrequency: "monthly" },
    { path: "/privacidade", priority: 0.3, changeFrequency: "yearly" },
    { path: "/termos", priority: 0.3, changeFrequency: "yearly" },
  ];
  return pages.map((p) => ({
    url: `${SITE_URL}${p.path === "/" ? "" : p.path}`,
    changeFrequency: p.changeFrequency,
    priority: p.priority,
  }));
}
