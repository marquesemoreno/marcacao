---
name: landing-page-saas
description: Uso interno da TIVDC (Super Admin). Cria ou reescreve páginas de venda e landing pages do Conecta Saúde (SaaS B2B para clínicas) dentro do Next.js do projeto — estrutura de seções, copy técnica para gestores, CTAs ("Solicitar demonstração", "Falar com especialista", "Acessar plataforma"), formulário de lead e rastreamento de origem. Use quando pedirem "landing page", "página de venda", "nova seção no site", "copy do site", "página para campanha" ou "página para um segmento" (odonto, urologia, rede de clínicas).
---

# Landing pages do Conecta Saúde (uso interno)

Adaptado em dez/2026 a partir de ideias do MazyOS (copy e estrutura de campanha), reescrito
para o Conecta. Use junto com a skill `site-seo-geo` (metadados) e `impeccable` (visual).

## Antes de escrever
- Leia `DESIGN.md` (estilo Apple: separar por fundo, verde `emerald-600`, texto mínimo 12 px)
  e `PRODUCT.md`.
- Confira o que o produto faz de verdade no código antes de prometer: cada recurso citado
  precisa existir em `src/app/(clinic)/clinic/*` ou estar marcado como "em breve".
- Preços só os aprovados (ver `site/index.html`, seção Preços). Sem números de impacto
  (horas economizadas, % de faltas) até haver dado real autorizado.

## Estrutura padrão
1. **Abertura** — para quem é (dono, gestor, consultório), o resultado em uma frase, 3 CTAs:
   - "Solicitar demonstração" → `DEMO_PATH` (`/demonstracao`, grava `PartnerLead`, aparece em `/admin/leads`);
   - "Falar com especialista" → `salesWhatsappUrl("<origem>")`;
   - "Acessar plataforma" → `LOGIN_PATH`.
2. **Pilares** — 3 a 5 blocos (atendimento omnichannel, recepção/senhas/TV, IA e marketing,
   financeiro/BPO). Cada bloco: rótulo, título com benefício, um parágrafo, 3 cartões.
3. **Segurança e LGPD** — isolamento por clínica, registro de acessos, consentimento.
4. **Chamada final** — repete os CTAs com uma origem diferente (`#site-rodape-cta`).

## Copy
- Fale com quem paga: tempo da recepção, faltas, pacientes que não voltam, caixa do mês.
- Verbo concreto + objeto ("confirma consultas pelo WhatsApp"), nada de "revolucione".
- Uma ideia por frase; evite siglas sem explicar (BPO, DRE, NPS na primeira menção).
- Sem superlativo sem prova ("o melhor", "número 1") e sem promessa de resultado.

## Implementação
- Página nova em `src/app/(public)/<rota>/page.tsx`, com `export const metadata`.
- Para campanhas, uma origem por página: `salesWhatsappUrl("lp-<nome>")`.
- O marketplace de pacientes está desligado (`MARKETPLACE_ENABLED`); não criar links para
  `/procedimentos`, `/clinicas`, `/buscar` ou `/afiliados`.
- Conferir no navegador (desktop e celular, claro e escuro) e rodar `npx tsc --noEmit`.
