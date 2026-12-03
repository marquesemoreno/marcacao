# Regras fiscais e tributárias (Brasil)

> Números aqui são **referência para desenho e teste**, não fonte de alíquota em produção. Alíquota, anexo, presunção e redutor vêm de **tabela versionada com data de vigência** (padrão já usado em `src/lib/fin/fiscal-tabelas.ts`: tabelas oficiais da RFB convertidas e conferidas no CI) ou do cadastro da entidade. Na dúvida, perguntar ao contador; nunca chutar.

## Regimes

| Regime | Quem | Como o sistema trata |
|---|---|---|
| **MEI** | faturamento até o teto do MEI | DAS fixo mensal → despesa fixa; sem destaque de tributo por nota |
| **Simples Nacional** | ME/EPP | DAS sobre a receita bruta: alíquota **efetiva** = (RBT12 × nominal − parcela a deduzir) ÷ RBT12, por **anexo** (I comércio, II indústria, III/IV/V serviços). **Fator R** = folha 12m ÷ RBT12; ≥ 28% leva vários serviços do Anexo V para o III. Recalcular todo mês (RBT12 muda) |
| **Lucro Presumido** | até o teto do regime | IRPJ/CSLL sobre **presunção** da receita (serviços em geral 32%; comércio 8%/12%; serviços hospitalares podem ter presunção reduzida se cumprirem requisitos) com IRPJ 15% + adicional 10% sobre o que passar do limite mensal/trimestral, CSLL 9%; PIS/Cofins **cumulativos**; ISS municipal |
| **Lucro Real** | obrigatórios ou optantes | IRPJ/CSLL sobre lucro contábil ajustado; PIS/Cofins **não cumulativos** com crédito (até a CBS substituir) |
| **PF (autônomo/profissional liberal)** | profissional sem PJ | **Carnê-leão** mensal sobre receita de PF menos despesas de **livro-caixa** — regime de **caixa**. Saúde: recibo pelo **Receita Saúde** (recibo eletrônico da RFB para profissionais de saúde PF) |

No sistema: `FinEntidade.regimeTributario` (SIMPLES | PRESUMIDO | REAL | PF_CARNE_LEAO). Tributo sobre receita → DRE seção **2 (Deduções)**; IRPJ/CSLL → seção **6**; DAS do Simples inteiro vai para a seção 2 (simplificação aceita no gerencial).

## Reforma Tributária (EC 132/2023 + LC 214/2025): IBS e CBS

- **IBS** (estados+municípios, substitui ICMS e ISS) e **CBS** (federal, substitui PIS/Cofins). IVA dual, **não cumulativo amplo**, cobrado "por fora", crédito do que foi pago na etapa anterior; split payment previsto.
- **Transição** (conferir cronograma vigente): 2026 ano-teste com alíquotas simbólicas destacadas na nota; 2027 CBS cheia e fim de PIS/Cofins; 2029–2032 ICMS/ISS caem gradualmente enquanto o IBS sobe; 2033 regime novo completo. O sistema precisa calcular **os dois mundos ao mesmo tempo** durante a transição → tabela por data, nunca constante no código.
- **Redutores setoriais**: reduções de alíquota por classificação (ex.: serviços de saúde, educação e dispositivos médicos com redução de 60%; profissões intelectuais regulamentadas com 30%; alguns itens com 100%). A classificação vem do **cClassTrib** + **NBS** (serviços) / **NCM** (produtos) da nota. O repositório já confere isso: `GABARITO_SAUDE` em `fiscal-tabelas.ts` (consulta → NBS 123012100, cClassTrib 200029, redução 60%).
- **Simples Nacional** continua; a empresa do Simples pode optar por recolher IBS/CBS por fora para transferir crédito ao cliente PJ. Para a precificação isso muda o preço "efetivo" para cliente PJ (ver `motor-precificacao.md`).

## ISS (até a extinção na transição)

Municipal, 2% a 5% conforme lista de serviços (LC 116) e lei do município; local de incidência em regra é o do prestador, com exceções. Sociedade de profissionais (uniprofissional) pode ter ISS fixo por profissional. Guardar alíquota **por entidade + item da lista**, não global.

## Documentos fiscais

| Documento | Quando | Observação para o sistema |
|---|---|---|
| **NFS-e** | prestação de serviço | Padrão nacional (emissor nacional / ADN) convive com padrões municipais. Ler XML: `lerNfses` em `fiscal-nota.ts`; conferir: `conferirNota` (código de serviço, alíquota, retenções, redutor) |
| **NF-e (modelo 55)** | venda de produto B2B, transporte de mercadoria | NCM + CFOP + CST/CSOSN; chave de 44 dígitos é a chave de idempotência |
| **NFC-e (modelo 65)** | varejo ao consumidor final | emissão em tempo real no PDV; contingência offline |
| **Recibo / Receita Saúde** | profissional de saúde PF | entra no livro-caixa por **data de recebimento** |

Retenções na fonte (IRRF, PIS/Cofins/CSLL retidos, ISS retido, INSS): reduzem o **caixa** recebido, não a receita bruta. Lançar a receita cheia e a retenção como tributo antecipado/compensável.

Emissão: integrar com emissor externo (ver `integracoes.md`); o Conecta guarda o rascunho, a chave e o XML autorizado. Nunca gerar número de nota localmente.

## Obrigações recorrentes (para o roteiro de fechamento)

DAS (Simples, dia 20), DARF de IRPJ/CSLL (Presumido trimestral), PIS/Cofins/DCTFWeb mensal, ISS municipal, FGTS/eSocial, carnê-leão (PF, último dia útil do mês seguinte). Cadastro em contas obrigatórias (`obrigatorias.ts`) com vencimento por entidade — **o contador confirma datas e valores**.
