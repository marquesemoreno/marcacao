# Integração direta com Meta Ads e Google Ads

Marketing › **Contas de anúncio** (só a gestão). Cada clínica conecta as próprias contas.
O painel lê as métricas por campanha e devolve às plataformas quem **agendou**
(e, se configurado, quem **compareceu**) entre os pacientes que vieram de clique pago.

## Como funciona

- **Fila:** a tabela `ad_conversions` (cron `/api/cron/ad-conversions`, de hora em hora no
  minuto 50). O cron detecta agendou e compareceu pela mesma regra do relatório
  (`computeOutcomes`: etapa AGENDADO, agenda, ponte e marcações) e envia o que falta.
  Não há gancho síncrono na agenda: qualquer origem de "agendou" entra aqui.
- **Meta:** Conversions API no pixel da clínica conectada. Clínica sem conexão usa a conta do
  ambiente (`META_CAPI_*`), como antes.
- **Google:** `uploadClickConversions` com `orderId` (sem duplicata) e falha parcial por linha.
  Clínica sem conta Google conectada continua na planilha `/api/conversions/google-ads`, que
  agora deixa de fora o que já foi pela API.
- **Métricas:** impressões, cliques e investimento por campanha nos últimos 30 dias. Ficam em
  `ad_account_connections.metrics`, atualizadas pelo botão na tela ou pelo cron a cada 12 h.
- **Histórico:** `ad_sync_logs` guarda conexão, métricas, envios e erros, com contagens e sem
  dado de paciente. O `data-retention` apaga depois de 90 dias.

## LGPD e segurança

- Vão só `event_name`, hora, `event_id` e `fbc` (Meta), ou `gclid`, ação, hora e `orderId`
  (Google). Nada de telefone, e-mail, nome ou dado de saúde, nem com hash.
- "Compareceu" segue desligado na Meta por padrão (`META_CAPI_EVENT_ATTENDED` vazio), por causa
  da restrição a anunciantes de saúde.
- A opção **"só com consentimento"**, por conexão, envia só de quem tem `marketingConsentAt`
  na clínica.
- Os tokens ficam cifrados com AES-256-GCM (`WHATSAPP_TOKEN_ENCRYPTION_KEY`). A tela recebe só
  `••••1234`, e os erros passam por `redactSecrets` antes de ir para o banco ou o log.
- Token recusado (Meta 190, Google 401 ou `invalid_grant`) deixa a conexão em **ERROR**. O
  envio para até a gestão conectar de novo, e as conversões continuam na fila.
- 429, 5xx e os códigos de limite da Meta (4, 17, 32, 613, 800xx) têm até duas novas
  tentativas, com 1 s e 2 s de espera. Se ainda falhar, a conversão volta na próxima hora.
- A clínica de demonstração não conecta conta real.

## Variáveis de ambiente (Vercel)

| Variável | Obrigatória | Para quê |
|---|---|---|
| `WHATSAPP_TOKEN_ENCRYPTION_KEY` | já existe | cifra os tokens |
| `NEXTAUTH_SECRET` | já existe | assina o `state` do OAuth do Google |
| `GOOGLE_ADS_CLIENT_ID` | sim (Google) | cliente OAuth "Aplicativo da Web" |
| `GOOGLE_ADS_CLIENT_SECRET` | sim (Google) | idem |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | não | aposentado pelo Google em 09/09/2026; o acesso agora é do projeto do Cloud |
| `GOOGLE_ADS_API_VERSION` | não (padrão `v23`) | conferir a versão vigente na [página de desativação](https://developers.google.com/google-ads/api/docs/sunset-dates) |
| `GOOGLE_ADS_REDIRECT_URI` | não | fixa a volta do OAuth (padrão `<origem>/api/ads/google/callback`) |
| `META_GRAPH_VERSION` | não (padrão `v23.0`) | versão da Graph API (agora também na CAPI) |
| `META_CAPI_PIXEL_ID` / `META_CAPI_ACCESS_TOKEN` | não | conta do ambiente para clínicas sem conexão |
| `META_CAPI_TEST_EVENT_CODE` | não | aparece em "Testar eventos" no Gerenciador de Eventos |

Sem as duas do Google (client id e secret), o card mostra "não está ligada nesta instalação" e nada chama o Google.

## Passos manuais

### 0. Banco

Aplicar a migration `prisma/migrations/20261216090000_ad_account_connections` pelo session
pooler, como nas outras. Ela é só aditiva: duas tabelas novas e duas colunas que podem ficar
vazias em `ad_conversions`, uma tabela que só é lida com `select`.

### 1. Meta: o que a clínica faz (token colado)

1. Em business.facebook.com › Configurações do negócio › **Usuários do sistema**, adicionar um
   usuário com função Administrador.
2. **Atribuir ativos:** a conta de anúncios (controle total) e o pixel ou conjunto de dados
   (Gerenciar).
3. **Gerar token:** app "chat" da TIVDC, validade "Nunca", permissões `ads_read` e
   `ads_management`. Usuário do sistema do próprio negócio não depende do App Review.
4. Em Marketing › Contas de anúncio, colar o ID da conta (`act_…`), o ID do pixel e o token, e
   clicar em **Conferir e conectar**.
5. Conferir em Gerenciador de Eventos › Testar eventos. Para isso, ligar por um tempo
   `META_CAPI_TEST_EVENT_CODE`.

### 2. Meta: App Review do `ads_read` (feito pela TIVDC, em paralelo)

O objetivo é depois trocar o token colado por "Entrar com Facebook".

1. developers.facebook.com › app **chat** › Casos de uso › **Criar e gerenciar anúncios com a
   API de Marketing**: adicionar `ads_read` (e `ads_management`, se for enviar a CAPI com o
   token do usuário).
2. **Verificação da empresa:** a TIVDC já tem, por causa do WhatsApp.
3. **Texto de uso sugerido para `ads_read`:**
   > O Conecta Saúde é um CRM para clínicas médicas. A gestão da clínica conecta a própria
   > conta de anúncios para ver, dentro do painel, impressões, cliques e investimento por
   > campanha dos últimos 30 dias, ao lado de quantos pacientes de cada campanha agendaram
   > consulta. Lemos somente insights em nível de campanha (`/act_<id>/insights`,
   > `level=campaign`); não criamos nem alteramos anúncios e não lemos dados de pessoas.
4. **Vídeo (screencast):** login na clínica de teste › Marketing › Contas de anúncio ›
   conectar › tabela de campanhas aparecendo › desconectar. Pode reaproveitar o roteiro do
   `tools/gravador`.
5. Usuário de teste: o mesmo `revisor.meta` usado no App Review do Instagram (reativar).
6. Depois da aprovação: criar uma configuração do Login do Facebook para Empresas com
   `ads_read` + `ads_management` e trocar o formulário por um botão OAuth, como em
   `/api/instagram/connect`. **Ainda não implementado.**

### 3. Google: o que a TIVDC faz uma vez

1. **Google Cloud Console** (projeto da TIVDC):
   - APIs e serviços › Biblioteca › **Google Ads API** › Ativar.
   - Tela de consentimento OAuth: tipo Externo, escopo
     `https://www.googleapis.com/auth/adwords` (sensível, que pede verificação do app pelo
     Google para sair do modo "Teste"; enquanto estiver em Teste, cadastrar o e-mail de cada
     clínica como usuário de teste, com limite de 100).
   - Credenciais › Criar ID do cliente OAuth › **Aplicativo da Web**, com URI de
     redirecionamento autorizado `https://www.conectasaudevc.com.br/api/ads/google/callback`
     (com www).
   - O resultado vai em `GOOGLE_ADS_CLIENT_ID` e `GOOGLE_ADS_CLIENT_SECRET`.
2. **Nível de acesso** (o Google aposentou o developer token em 09/09/2026; a Central de API do
   Google Ads agora serve só à API App Conversion Tracking): no mesmo projeto do Cloud, na página
   de visão geral da Google Ads API, pedir o acesso acima de Teste (Explorer e depois Básico).
   Com Teste, só contas de teste funcionam. As credenciais OAuth têm que ser deste projeto, senão
   o acesso volta a Teste.

### 4. Google: o que a clínica faz

1. Em Google Ads › Metas › Conversões › Nova ação › **Importar** › "Outras fontes de dados ou
   CRMs" › **Acompanhar conversões de cliques**, criar "Agendamento" e, se quiser,
   "Comparecimento". O ID é o número depois de `ctId=` na URL da ação.
2. Marketing › Contas de anúncio › **Conectar Google Ads**, entrando com a conta Google que
   administra os anúncios.
3. Preencher o ID do cliente (`123-456-7890`), o ID da MCC se o acesso for por uma
   administradora, e as ações. Depois, **Conferir e salvar**.
4. Se a clínica usava a planilha programada (só a Urolaser), **desligar o upload programado**
   no Google Ads. O que vai pela API já sai da planilha, mas a desconexão a faz voltar.

## Arquivos

- `src/lib/ads/ads-http.ts`: fetch com tempo-limite, novas tentativas e erro sem token.
- `src/lib/ads/meta-ads.ts`: confere a conta e o pixel, lê insights e envia à CAPI.
- `src/lib/ads/google-ads.ts`: OAuth, GAQL e `uploadClickConversions`.
- `src/lib/ads/ad-accounts-server.ts`: credenciais por clínica, métricas e histórico.
- `src/lib/ads/google-oauth-route.ts`: URI de volta e cookie do OAuth.
- `src/lib/ad-conversions-server.ts`: CAPI por clínica e Google pela API.
- `src/actions/ad-accounts.ts`: ações da tela (só gestão).
- `src/app/api/ads/google/{connect,callback}/route.ts`: as duas rotas do OAuth.
- `src/components/clinic/ad-accounts-card.tsx`: o card na página de Marketing.

## Fora desta fatia

- Preencher sozinho o investimento por campanha (`CampaignSpend`): os nomes das campanhas nas
  plataformas não batem com os códigos `#gads-…` e `#fbads-…`.
- Botão OAuth da Meta, que espera o App Review.
- Enhanced conversions, com telefone ou e-mail em hash: não fazer em clínica sem parecer
  jurídico.
