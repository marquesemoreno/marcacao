# Motor de precificação universal

Código atual: `src/lib/fin/precificacao.ts` (serviço por tempo de sala, base da DRE do último mês fechado) + `src/actions/fin-precificacao.ts` + `precificacao-editor.tsx`. **Estender esse motor**; não criar um segundo.

## Fórmula única (serviço, produto ou pacote)

Tudo em centavos, percentuais em pontos-base (bp).

```
Preço P
− Percentuais sobre o preço  (impostos sobre receita + MDR do meio de pagamento + comissão/repasse %)   = P × Σbp
− Custos diretos fixos por unidade  (insumos/CMV, repasse fixo, frete, embalagem)
= Margem de contribuição (MC)
− Rateio de fixos  (custo do minuto de sala/hora técnica × tempo,  OU  fixos ÷ volume esperado)
= Resultado unitário   → margem líquida = resultado ÷ P
```

**Preço mínimo para margem-alvo m**:

```
P_min = (custos diretos fixos + rateio de fixos) ÷ (1 − Σbp − m)
```

Se `Σbp + m ≥ 100%` não existe preço: avisar ("com esses percentuais nenhum preço dá a margem"). A versão atual resolve por laço limitado a 1000 iterações (`precoMinimo`), porque o arredondamento a centavo tem que fechar; manter o laço ou trocar pela fórmula + ajuste de 1 centavo.

**Markup** (como o dono pensa): `markup = 1 ÷ (1 − Σbp − m)`; preço = custo × markup. Mostrar os dois.

## Por tipo de negócio

| Tipo | Custo direto | Rateio de fixos |
|---|---|---|
| Serviço com agenda (saúde, estética, oficina) | insumos + repasse ao profissional | **custo do minuto** = fixos do mês ÷ minutos disponíveis (salas/cadeiras/boxes), × duração. Sala ociosa encarece (mostrar isso) |
| Serviço por hora (consultoria, TI, contabilidade) | horas × custo/hora do profissional | fixos ÷ horas faturáveis do mês (capacidade × taxa de ocupação) |
| Produto / revenda (comércio, varejo) | **CMV** = custo de aquisição + frete de entrada + impostos não recuperáveis | fixos ÷ unidades vendidas esperadas, ou % dos fixos sobre receita |
| Pacote / combo | soma dos custos diretos dos itens | soma dos tempos/rateios; **desconto do pacote sai da MC** — mostrar MC do pacote vs. soma das MCs avulsas |
| Recorrência / assinatura | custo de servir por mês | fixos ÷ assinantes ativos; incluir churn na leitura, não no preço |

## Percentuais sobre o preço (Σbp)

- **Impostos sobre receita**: hoje = peso histórico da seção 2 da DRE ÷ receita (`baseDoMes.deducoesBp`). Melhor quando disponível: alíquota do regime (`regras-fiscais-tributarias.md`) — Simples: alíquota efetiva do mês; Presumido: PIS+Cofins+ISS (+ IRPJ/CSLL presumidos se o dono quiser "líquido de tudo"); IBS/CBS com redutor do cClassTrib. Mostrar de onde veio.
- **Meio de pagamento**: MDR por modalidade (débito, crédito à vista, parcelado por nº de parcelas, Pix, boleto com tarifa fixa). Parcelado sem juros para o cliente = MDR maior + custo de antecipação se antecipar. Preço por **tabela** (já existe: `precos: [{tabela, precoCentavos}]` — tabela pode ser "Pix", "Cartão 3×", "Convênio X").
- **Comissão / repasse**: % do bruto ou do líquido (definir a base — erro comum), mais parte fixa.

## Regras de produto

- Mostrar o **cálculo aberto** linha a linha (como `analisarPreco`), nunca só o número final.
- Base de fixos = último **mês fechado**; avisar quando a base é de mês atípico ou sem receita (`semBase`).
- Cliente PJ do Simples × Presumido na Reforma: o preço "para o cliente" muda conforme o crédito de IBS/CBS que ele aproveita — tratar como cenário, não como regra automática.
- Preço de custo + margem é **piso**, não recomendação de preço; não sugerir aumento com elasticidade inventada.
- Ponto de equilíbrio usa as **mesmas** fórmulas: `pontoEquilibrio` em `metas.ts` (fixos ÷ índice de MC). Não duplicar.

## Testes mínimos para qualquer mudança

Preço que dá margem exata; preço abaixo do mínimo; Σbp + m ≥ 100%; arredondamento (centavo não some); pacote com desconto; base sem receita (null).
