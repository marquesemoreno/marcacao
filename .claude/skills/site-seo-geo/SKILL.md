---
name: site-seo-geo
description: Uso interno da TIVDC (Super Admin). Planeja e aplica SEO, SEO local e GEO (aparecer em respostas do ChatGPT, Gemini e Perplexity) no site do Conecta Saúde e nas páginas de venda do SaaS — pesquisa de termos B2B, meta tags do Next.js, dados estruturados JSON-LD, sitemap, conteúdo e checklist mensal. Use quando pedirem "SEO do site", "aparecer no Google", "aparecer nas IAs", "meta tags", "schema", "sitemap", "palavras-chave do Conecta" ou para revisar uma página pública antes de publicar. Não use para anúncios de clínicas clientes (isso é o Assistente de Marketing em /clinic/marketing).
---

# SEO e GEO do site Conecta Saúde (uso interno)

Adaptado em dez/2026 a partir da ideia de fluxo de SEO do MazyOS (github.com/mazzeoia/MazyOS),
reescrito para o Conecta. O público do site é **dono, gestor e recepção de clínica** — nunca o
paciente final (o marketplace de pacientes está desligado; ver `isMarketplaceEnabled`).

## Onde as coisas estão
- Páginas públicas: `src/app/(public)/` — início em `page.tsx`, demonstração em `demonstracao/`.
- Metadados globais: `src/app/layout.tsx` (`metadata`, `metadataBase`). Cada página exporta o seu `metadata`.
- Links de venda (WhatsApp, demonstração, login): `src/lib/site-links.ts`.
- Rastreamento de origem: o texto do WhatsApp leva `#site-<origem>` (ver `salesWhatsappUrl`).

## Fluxo (rodar só os passos pedidos)
1. **Termos** — liste 20–40 buscas que um gestor faria ("crm para clínica", "sistema de
   confirmação de consulta whatsapp", "painel de senha para clínica", "bpo financeiro clínica").
   Classifique por intenção (pesquisa, comparação, compra). Use WebSearch para conferir quem
   aparece; **nunca invente volume** — diga que é estimativa e por quê.
2. **Concorrência** — 5 a 8 concorrentes que aparecem nesses termos: tipo de página, títulos,
   o que prometem, o que falta. Saída: lacunas onde o Conecta tem algo real a mostrar.
3. **Página a página** — para cada rota pública: termo principal, `title` (até 60 caracteres,
   termo no começo), `description` (até 160, com ação), um único H1, H2 com as dúvidas reais.
   Aplicar via `export const metadata` do Next.js, não com `<head>` manual.
4. **Dados estruturados** — JSON-LD `Organization` + `SoftwareApplication` (categoria
   BusinessApplication, sistema operacional Web) no início; `FAQPage` só se a página tiver FAQ
   visível. Inserir com `<script type="application/ld+json">` no componente da página.
5. **Técnico** — `src/app/sitemap.ts` e `src/app/robots.ts` (bloquear `/clinic`, `/admin`,
   `/bpo`, `/api`, `/p/`, `/tv`), canonical com o domínio `www`, Open Graph com imagem,
   imagens com `alt`, Lighthouse mobile ≥ 90.
6. **GEO** — as IAs citam fatos verificáveis: escreva a resposta direta na primeira frase de
   cada seção, use perguntas como subtítulos, cite números reais só quando houver fonte
   (nada de números de impacto antes do piloto Urolaser terminar). Teste mensalmente 5
   perguntas no ChatGPT/Gemini/Perplexity e registre quem foi citado.
7. **Rotina mensal** — posição dos 10 termos principais, Search Console, novas lacunas,
   1–2 conteúdos novos.

## Regras
- Português do Brasil, frases curtas, sem jargão de marketing que o gestor não usa.
- Não prometer resultado clínico nem financeiro; não citar paciente, clínica cliente ou
  número sem autorização.
- Não mudar domínio nem nome do app sem conferir o status das revisões da Meta.
- Antes de publicar: `npx tsc --noEmit` e conferir a página no navegador (claro e escuro, celular).
