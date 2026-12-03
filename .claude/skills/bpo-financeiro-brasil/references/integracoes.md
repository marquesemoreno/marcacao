# Integrações: banco, Open Finance, fiscal e ERPs

Regra geral: **toda fonte externa vira o mesmo registro interno**, com chave de idempotência; a regra de negócio (conciliação, DRE) não sabe de onde veio. Credencial de terceiro fica em variável de ambiente ou cifrada por entidade, nunca no código nem no navegador.

## Extrato bancário

| Fonte | Estado | Chave de idempotência |
|---|---|---|
| **OFX 1.x (SGML) e 2.x (XML)** | pronto: `lerOfx` / `decodificarOfx` em `src/lib/fin/ofx.ts` (CHARSET 1252, tags sem fechamento) | `FITID` + conta |
| CSV por banco | layout por banco quando aparecer o primeiro cliente que precise | hash (data, valor, descrição, documento) |
| **Open Finance** (agregador regulado: Pluggy, Belvo ou similar, via consentimento do titular) | não feito | id da transação do agregador |

Open Finance — desenho quando entrar:
1. Consentimento é do **titular da conta** (dono da empresa), com validade; guardar só o id do item/consentimento e a data de expiração; avisar antes de vencer.
2. **Webhook** do agregador (Route Handler em `src/app/api/...`): validar assinatura/segredo, responder 200 rápido, gravar o evento e processar depois (mesmo padrão dos webhooks de WhatsApp: dedup por id + try/catch + `maxDuration`).
3. Converter para as mesmas linhas de extrato do OFX → a conciliação existente roda igual.
4. Saldo informado pelo banco entra como prova da conciliação (equivale ao `LEDGERBAL` do OFX).
5. Sem lib do agregador se `fetch` resolve; perguntar antes de adicionar SDK.

Pix: guardar o **E2E id** (chave forte da conciliação). Boleto: **linha digitável / nosso número** (`boleto.ts` já lê). Cartão: **NSU** + data de liquidação da adquirente.

**Split payment (a partir do 2º semestre de 2027, previsto):** o crédito no banco virá **líquido do IBS/CBS** retido na liquidação. Preparar sem código novo agora (`shortcut:` até o leiaute sair): o casamento por valor deve aceitar "valor do título − tributo destacado na nota" como alvo, e a parte retida entra como quitação do tributo, não como diferença. Quando o leiaute do arquivo de retorno/extrato com o valor retido existir, ler o retido dele em vez de calcular.

Outras modalidades Pix a considerar quando aparecerem clientes que usam: Pix Cobrança (QR dinâmico com vencimento, txid = chave forte), Pix Automático (recorrência com autorização do pagador) e split entre contas em marketplace (exige instituição de pagamento autorizada — não é coisa do Conecta).

## Emissão fiscal

O Conecta **não é emissor**: integra com um emissor (prefeituras/emissor nacional via API de terceiros — ex.: Focus NFe, PlugNotas, eNotas, NFE.io — escolha é do usuário). Fluxo:
1. Montar o rascunho a partir do título/atendimento (tomador, serviço/NBS ou produto/NCM, valores, retenções, cClassTrib).
2. Conferir **antes** de enviar com `conferirNota` (`fiscal-nota.ts`) — mesmas regras usadas na conferência de notas recebidas.
3. Enviar; guardar status, número, chave, XML/PDF autorizados (Storage, não no banco).
4. Cancelamento/substituição pelo emissor, nunca editando a nota local.
5. Webhook de autorização segue o padrão do item 2 acima.

Leitura de notas recebidas (despesas): XML na caixa de entrada → `lerNfses` → título rascunho; chave de 44 dígitos / número+CNPJ evita duplicar.

## ERPs dos clientes (pontes)

Pontes Express no PC do cliente (`CLIENTES/<CLIENTE>/index.js`, pm2) leem o banco do ERP (Firebird hoje) e expõem endpoints que `src/lib/hospital-bridge.ts` chama (`fetchBridgeOpenItems`, DRE por competência). Resultado sempre `{ ok, data | reason }`; tela degrada quando a ponte falha. Para outro ERP/segmento: nova ponte com **o mesmo contrato de resposta**, não novo código no app.

## Nibo e outros sistemas de BPO

Migração/convivência: importar extrato e títulos pela API do sistema de origem para as mesmas tabelas; marcar `fonteLancamentos` da entidade para não contar duas vezes durante a transição.
