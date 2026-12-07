import type { SecaoFin } from "./secoes";

/** "Como funciona" de cada página do Financeiro: a documentação do que a página faz e de cada botão.
 * É a fonte única: o pop-up lê daqui. Mudou a tela, muda o texto no mesmo commit. */
export type AjudaPagina = { resumo: string; itens: { nome: string; texto: string }[]; regras: string[] };

/** Botões do topo, iguais em toda página. */
export const AJUDA_COMUM: AjudaPagina["itens"] = [
  { nome: "Ocultar valores", texto: "Borra todos os valores do Financeiro neste navegador, para mostrar a tela a alguém. Vale até clicar de novo." },
  { nome: "Buscar (atalho /)", texto: "Procura paciente, telefone ou conversa em todo o painel." },
];

export const AJUDA_FIN: Partial<Record<SecaoFin | "aprovar", AjudaPagina>> = {
  inicio: {
    resumo:
      "O painel do dia: o que precisa de atenção no financeiro e quanto vence nos próximos dias. Cada cartão leva à página onde o assunto se resolve. Só a gestão vê o financeiro.",
    itens: [
      { nome: "Caixa de entrada", texto: "Boletos e notas enviados que ainda não viraram conta: quantos esperam ser lançados e quantos esperam uma resposta." },
      { nome: "Aguardando aprovação", texto: "Contas que esperam a gestão aprovar. Abre a página Aprovar pagamentos. Sem escritório de BPO, a gestão lança e já aprova." },
      { nome: "Vencidas sem pagamento", texto: "Contas cujo vencimento passou sem pagamento registrado. Confira se já foram pagas e registre o pagamento." },
      { nome: "Banco a identificar", texto: "Aparece quando há valor do extrato sem dono. Abre a Conciliação para dizer de quem é." },
      { nome: "Faltou lançar este mês", texto: "Aparece quando uma conta obrigatória (aluguel, luz, contador…) ainda não foi lançada no mês. Abre Cadastros." },
      { nome: "Vencem hoje, Em até 3 dias, Em até 7 dias", texto: "Quanto vence em cada prazo, contando hoje. Abrem Contas a pagar." },
      { nome: "Vencimento neste mês e Total em aberto", texto: "O que vence no mês e tudo o que ainda não foi pago, de rascunho a agendada." },
      { nome: "Fluxo de caixa do mês e DRE do mês", texto: "Atalhos para os resultados do mês." },
    ],
    regras: ["Os números desta página são de contas a pagar. Contas a receber ficam na página Contas a receber."],
  },

  caixa: {
    resumo:
      "Mande a foto ou o PDF do boleto, ou o XML da nota fiscal. O sistema lê quem cobra, o valor e o vencimento, e a conta a pagar sai pronta para conferir.",
    itens: [
      { nome: "Enviar documento", texto: "Escolhe a foto, o PDF ou o XML. A linha digitável do boleto é conferida pelos dígitos; a IA só completa o resto (quem cobra, vencimento da conta de consumo)." },
      { nome: "Lançar conta", texto: "Abre a conta a pagar já preenchida com o que foi lido. Confira e lance." },
      { nome: "Pedir informação", texto: "Escreve uma pergunta sobre o documento (ex.: é de qual unidade?). Ele fica esperando informação até alguém responder." },
      { nome: "Responder", texto: "Aparece no documento que espera informação. A resposta fica junto do documento." },
      { nome: "Ler de novo", texto: "Pede uma nova leitura do arquivo." },
      { nome: "Descartar e Restaurar", texto: "Descartar tira o documento da fila, com o motivo (ex.: não é conta, já paga). Restaurar traz de volta." },
      { nome: "Ver também os tratados", texto: "Mostra também os documentos já lançados ou descartados." },
    ],
    regras: [
      "O mesmo arquivo ou o mesmo boleto não entra duas vezes.",
      "Nada vira conta sozinho: alguém confere e clica em Lançar conta.",
      "Os botões mudam com o papel de cada pessoa: quem só envia documentos não lança nem descarta.",
    ],
  },

  pagar: {
    resumo:
      "Todas as contas a pagar da empresa: lançar, dividir entre centros de custo, aprovar, pagar e acompanhar até o extrato do banco. Cada conta passa por etapas: Rascunho → Aguardando aprovação → Aprovado → Agendado → Pago → Conciliado.",
    itens: [
      { nome: "Nova conta a pagar", texto: "Abre o formulário: descrição, fornecedor, nº do documento, valor, emissão, vencimento, forma de pagamento, competência e rateio." },
      { nome: "No mês e Anual (IPTU, seguro, licença)", texto: "Competência: o mês em que a despesa entra na DRE. Anual divide o valor pelos meses (o IPTU entra 1/12 por mês), pago à vista ou não." },
      { nome: "Rateio", texto: "Divide a conta entre contas do plano e centros de custo, por percentual ou valor; os centavos sempre fecham. A conta do plano pode vir sugerida pelas palavras-chave: clique em “usar”." },
      { nome: "Paga por (reembolsar a)", texto: "Quando um sócio ou funcionário pagou do próprio bolso. A conta fica marcada “reembolsar a …” e aparece no filtro Reembolsos." },
      { nome: "Cartão", texto: "Compra no cartão de crédito da empresa: o vencimento passa a ser o da fatura, calculado pelo dia de fechamento, e fica travado." },
      { nome: "Repetir todo mês", texto: "Cria uma conta por mês até o mês escolhido (aluguel, internet…)." },
      { nome: "Esta conta já foi paga", texto: "Lança, aprova e registra o pagamento de uma vez: de qual conta saiu, a data e o valor pago. Não vale para compra no cartão." },
      { nome: "Lançar em rascunho", texto: "Grava a conta como rascunho. Depois, Enviar segue para aprovação; para a gestão, o botão já se chama Aprovar." },
      { nome: "Filtros (Todas, Aprovado, Conciliado, Reembolsos…)", texto: "Mostram só as contas daquela etapa." },
      { nome: "Editar e Corrigir", texto: "Mudam a conta em rascunho ou rejeitada." },
      { nome: "Aprovar e Rejeitar", texto: "Para quem aprova. Rejeitar pede o motivo e devolve a conta ao escritório." },
      { nome: "Marcar como agendado e Desagendar", texto: "Registram que o pagamento foi (ou deixou de estar) agendado no banco." },
      { nome: "Caixinha de seleção e Pagar contas selecionadas", texto: "Paga uma ou várias contas aprovadas de uma vez: conta de onde sai o dinheiro, data, valor pago, desconto, juros e multa. Pagar menos que o total deixa “falta R$ …”." },
      { nome: "Faturas do cartão › Pagar fatura", texto: "Abre o pagamento com todas as compras da fatura e a conta que paga o cartão." },
      { nome: "Estornar pagamento", texto: "Desfaz o pagamento, com o motivo. O estorno fica registrado no histórico." },
      { nome: "anexar comprovante", texto: "Guarda o comprovante do pagamento junto da conta." },
      { nome: "Cancelar", texto: "Cancela a conta, com o motivo." },
      { nome: "Repetições › Parar repetição", texto: "Cancela as contas futuras da série que ainda não foram pagas." },
      { nome: "Alçada de aprovação", texto: "Até quanto o sistema aprova sozinho (com a opção “só fornecedor já aprovado antes”) e acima de quanto a aprovação pede o código do app de verificação. Salvar alçada grava." },
      { nome: "Auditoria dos lançamentos", texto: "Lista o que está errado ou esquecido: vencida sem pagamento, baixa faltando no débito automático ou cartão, conta em grupo errado, paga em parte, valor fora da média e sem centro de custo. Corrija antes de fechar o mês." },
    ],
    regras: [
      "Conta com pagamento não se cancela: estorne o pagamento antes.",
      "Sem escritório de BPO, a gestão lança e já aprova.",
      "Conciliado quer dizer que o pagamento bateu com o extrato do banco.",
      "Mês fechado não aceita mudança.",
    ],
  },

  receber: {
    resumo:
      "Receitas que o sistema da clínica não traz: aluguel de sala, venda, repasse. A conta já nasce aprovada (“A receber”) e entra na DRE pela competência.",
    itens: [
      { nome: "Nova conta a receber", texto: "Abre o formulário: descrição, cliente, valor, vencimento, forma (Pix por padrão), competência e rateio. Só aparecem contas de receita do plano que não vêm do sistema da clínica." },
      { nome: "Repetir todo mês", texto: "Cria uma conta a receber por mês até o mês escolhido." },
      { nome: "Lançar a receber", texto: "Grava a conta, já pronta para receber." },
      { nome: "Filtros (Todas, A receber…)", texto: "Mostram só as contas daquela etapa." },
      { nome: "Caixinha de seleção e Receber contas selecionadas", texto: "Registra o que entrou: conta onde entrou, data, valor recebido, desconto, juros e multa. Receber menos que o total deixa “falta R$ …”." },
      { nome: "Editar", texto: "Corrige a conta enquanto nada foi recebido." },
      { nome: "Cancelar", texto: "Cancela a conta, com o motivo, enquanto nada foi recebido." },
      { nome: "Estornar recebimento", texto: "Desfaz o recebimento, com o motivo. O estorno fica registrado no histórico." },
      { nome: "anexar comprovante", texto: "Guarda o comprovante do recebimento junto da conta." },
    ],
    regras: [
      "Receita que já vem do sistema da clínica não se lança aqui: contaria em dobro.",
      "Conta com recebimento não se edita nem se cancela: estorne o recebimento antes.",
      "Juros e multa recebidos entram na DRE como receita financeira; desconto concedido, como despesa.",
      "A entrada no extrato do banco pode virar o recebimento direto na Conciliação.",
    ],
  },

  aprovar: {
    resumo:
      "Contas que o escritório lançou e esperam a gestão aprovar. Confira quem recebe, quanto, quando vence, a competência e o rateio antes de aprovar. Funciona bem no celular.",
    itens: [
      { nome: "Aprovar", texto: "Aprova a conta, que segue para pagamento. Acima do limite de segurança, pede o código do app de verificação." },
      { nome: "Rejeitar", texto: "Pede o motivo e devolve a conta ao escritório para corrigir." },
      { nome: "Aprovar todos", texto: "Aprova todas as contas da lista de uma vez, depois de confirmar a quantidade e o total." },
    ],
    regras: [
      "Abaixo da alçada (Contas a pagar › Alçada de aprovação), o sistema aprova sozinho e a conta nem chega aqui.",
      "Sem escritório de BPO, a gestão lança e já aprova; esta página fica vazia.",
    ],
  },

  conciliacao: {
    resumo:
      "Confere o extrato do banco com o que foi lançado no Conecta, linha a linha, até a diferença dar zero. Cada linha do extrato vira (ou se liga a) um pagamento, um recebimento, uma tarifa ou um ajuste.",
    itens: [
      { nome: "Conta bancária", texto: "Escolhe de qual conta é o extrato." },
      { nome: "Importar extrato (OFX)", texto: "Envia o arquivo OFX baixado do internet banking (até 3 MB). Reimportar um período que já entrou só traz as linhas novas." },
      { nome: "Saldo no banco, Saldo no Conecta e Diferença", texto: "A prova da conciliação: com diferença zero, o Conecta bate com o banco." },
      { nome: "Confirmar (sugestão)", texto: "Cada linha pode vir com uma sugestão: pagamento ou recebimento já lançado, conta a pagar ou a receber em aberto, ou uma regra. “forte” é quase certo; “confira” pede um olhar. Confirmar liga a linha e já registra o pagamento ou recebimento se faltava." },
      { nome: "Confirmar sugestões fortes", texto: "Confirma de uma vez todas as sugestões fortes da lista." },
      { nome: "Casar com… e Casar", texto: "Liga a linha à mão a um lançamento de mesmo valor ou a uma conta em aberto: saída só com conta a pagar, entrada só com conta a receber." },
      { nome: "Despesa…", texto: "Saída sem conta lançada: lança a despesa (conta do plano, centro, fornecedor) e já concilia. Dá para marcar “Criar regra” para as próximas iguais." },
      { nome: "Tarifa, Saída avulsa e Entrada avulsa", texto: "Lança a linha como tarifa do banco ou ajuste, com uma descrição, e já concilia." },
      { nome: "Banco a identificar", texto: "Não sabe de quem é? A linha vai para uma conta à parte e a conciliação segue. Lá, depois, ela vira o pagamento ou o recebimento de uma conta, ou um ajuste." },
      { nome: "Ignorar", texto: "Deixa a linha de fora, com o motivo (ex.: lançada duas vezes pelo banco)." },
      { nome: "Bloquear saldo", texto: "Depois da diferença zero, trava a conta até a data escolhida: nada entra, sai ou é desconciliado até lá." },
      { nome: "Liberar por algumas horas e Desbloquear", texto: "Abre a conta bloqueada por 1 a 24 horas, com motivo no histórico, ou tira o bloqueio." },
      { nome: "Regras automáticas", texto: "Regras do tipo “quando a descrição contém…” (ou valor, ou CNPJ/CPF) que viram despesa, tarifa ou linha ignorada. Nova regra, editar, Ligar/Desligar, mudar a ordem (Subir/Descer) e Apagar. A primeira regra que bate vira a sugestão." },
      { nome: "Conciliadas e ignoradas", texto: "O que já foi resolvido. Desfazer devolve a linha à fila (o pagamento continua lançado); Voltar para a fila desfaz o Ignorar." },
    ],
    regras: [
      "A sugestão nunca concilia sozinha: alguém confirma.",
      "Entrada no banco não paga conta a pagar; saída não recebe conta a receber; o valor nunca passa do que falta.",
      "Conta bloqueada não aceita lançamento nem desconciliação até a data do bloqueio.",
    ],
  },

  fluxo: {
    resumo:
      "O dinheiro do mês: quanto foi lançado, recebido e pago no sistema da clínica, o caixa em margem de contribuição, as próximas 13 semanas e os vencidos por idade.",
    itens: [
      { nome: "Mês e Ver", texto: "Escolhe o mês da tela." },
      { nome: "A receber e A pagar", texto: "Lançado no mês (títulos emitidos no mês), recebido ou pago no mês (baixas do mês, de títulos de qualquer mês) e o vencido em aberto. Lançado e recebido não precisam bater." },
      { nome: "Caixa do mês em margem de contribuição", texto: "O dinheiro que de fato entrou e saiu, pela conta do plano: recebimentos, gastos variáveis, margem, gastos fixos, financeiro e impostos, e o resultado de caixa. Clique num degrau para ver os lançamentos." },
      { nome: "Próximas 13 semanas", texto: "O que vence a receber e a pagar, semana a semana, com o acumulado e o pior momento." },
      { nome: "Vencidos por idade", texto: "Títulos em aberto que já venceram, em faixas de 1–30 até mais de 180 dias." },
      { nome: "Por plano de contas", texto: "Receitas e despesas do mês agrupadas pelo plano de contas." },
    ],
    regras: [
      "Os números vêm do sistema da clínica (ERP); a data da última baixa e do último movimento aparece no topo.",
      "Transferência entre contas não entra no caixa do mês.",
      "As 13 semanas não incluem o saldo do banco nem o que já venceu; título parcelado entra no vencimento da próxima parcela em aberto.",
    ],
  },

  dre: {
    resumo:
      "O resultado do mês (receitas, custos, despesas e lucro) pelo plano de contas padrão, somando o sistema da clínica e as contas lançadas no Conecta pela competência.",
    itens: [
      { nome: "Um mês e Comparar meses", texto: "Um mês mostra a DRE do mês escolhido; Comparar meses põe 3, 6 ou 12 meses lado a lado, com a variação do último mês." },
      { nome: "Mês e Ver", texto: "Escolhe o mês da tela." },
      { nome: "Classificar agora", texto: "Aparece quando alguma conta do sistema da clínica ainda não foi ligada ao plano padrão; o valor dela fica fora do resultado até classificar." },
      { nome: "Ver DRE arbitrada e Ver só o lançado", texto: "A arbitrada soma, pelo valor médio, as contas obrigatórias que ainda não foram lançadas no mês; só o lançado mostra apenas o que existe." },
      { nome: "Palavra do analista", texto: "Resumo do mês em texto (lucro, ponto de equilíbrio), escrito a partir dos números da tela. Confira antes de mandar ao cliente." },
      { nome: "Duas leituras do mesmo mês", texto: "Gerencial (variável × fixo, para decidir) e Contábil (como o contador e o banco leem: lucro bruto, EBITDA, LAIR)." },
      { nome: "Definir metas e Mudar metas", texto: "Metas de faturamento, resultado e teto de gastos, padrão (todo mês) ou só deste mês. Mostra o ponto de equilíbrio e a folga." },
      { nome: "IRPJ e CSLL pelo Lucro Presumido", texto: "Simulação do trimestre pela atividade escolhida. Quem fecha o valor da guia é o contador." },
      { nome: "Classificar contas e Salvar", texto: "Liga cada conta do plano do sistema da clínica a uma conta do plano padrão. Feito uma vez, vale para todos os meses." },
    ],
    regras: [
      "O mês das contas do sistema da clínica vem da emissão do título, que pode não ser a competência exata.",
      "Investimentos, empréstimos, lucros, aportes e transferências ficam fora do resultado.",
    ],
  },

  cruzamento: {
    resumo:
      "Confere, no mesmo mês, o que foi faturado no sistema da clínica (guias por convênio), as notas fiscais emitidas e o dinheiro que entrou no banco.",
    itens: [
      { nome: "Mês e Ver", texto: "Escolhe o mês da tela." },
      { nome: "Faturado, Notas emitidas e Entrou no banco", texto: "Os três totais do mês, lado a lado." },
      { nome: "O que conferir", texto: "Lista o que não fecha: atendimentos sem nota e faturamento de convênio sem nota emitida. Os atalhos levam a Notas fiscais e à Conciliação." },
      { nome: "Tabela por convênio", texto: "Faturado, nota emitida, sem nota, entrou no banco e não entrou, convênio a convênio." },
    ],
    regras: [
      "Convênio costuma pagar no mês seguinte: “não entrou” ainda não é calote.",
      "A nota de convênio é ligada pelo nome do tomador; a entrada no banco, pelo nome do convênio na descrição do extrato.",
      "No particular, a nota de pessoa física não guarda o paciente: só o total fecha.",
    ],
  },
};
