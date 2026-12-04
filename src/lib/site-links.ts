/** Links de contato comercial do site (vitrine SaaS, dez/2026). O `#site-...` no texto
 * entra no rastreamento de campanha (ver project_campaign_tracking) e mostra de qual botão
 * o lead veio. */
const SALES_WHATSAPP = "5577999708403";

export function salesWhatsappUrl(origin: string, text = "Olá! Quero falar com um especialista do Conecta Saúde CRM.") {
  return `https://wa.me/${SALES_WHATSAPP}?text=${encodeURIComponent(`${text} #site-${origin}`)}`;
}

export const DEMO_PATH = "/demonstracao";
export const LOGIN_PATH = "/entrar";
