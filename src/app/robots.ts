import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-url";

/** Libera o site institucional (inclusive para buscadores de IA) e tira do rastreio
 *  as áreas logadas e as páginas abertas por link com token (ficha, TV, senha, totem). */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/admin",
        "/bpo",
        "/clinic/",
        "/p/",
        "/tv/",
        "/senha/",
        "/totem/",
        "/chegada/",
        "/acompanhar/",
        "/comprovante/",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
