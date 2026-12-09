/** Endereço de volta do OAuth do Google Ads. Tem que estar IGUAL em "URIs de redirecionamento
 * autorizados" do cliente OAuth no Google Cloud. GOOGLE_ADS_REDIRECT_URI fixa (útil em prévia). */
export const GOOGLE_ADS_NONCE_COOKIE = "gads_oauth_nonce";

export function googleAdsRedirectUri(origin: string): string {
  return process.env.GOOGLE_ADS_REDIRECT_URI?.trim() || `${origin}/api/ads/google/callback`;
}
