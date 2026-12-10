export const metadata = {
  title: "Política de Privacidade | Conecta Saúde",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">Política de Privacidade</h1>
      <p className="mt-2 text-sm text-slate-500">Última atualização: {new Date().getFullYear()}</p>

      <div className="mt-8 flex flex-col gap-6 text-sm text-slate-600">
        <section>
          <h2 className="text-lg font-semibold text-slate-900">1. Quais dados coletamos</h2>
          <p className="mt-2">
            Para viabilizar um agendamento, coletamos nome, CPF e telefone/WhatsApp informados no
            momento da solicitação. Esses dados são compartilhados apenas com a clínica escolhida,
            para que ela possa confirmar e realizar o atendimento.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-slate-900">2. Como usamos seus dados</h2>
          <p className="mt-2">
            Usamos seus dados exclusivamente para processar o agendamento, enviar confirmações e
            lembretes pelo WhatsApp, e permitir que você acompanhe o status da sua solicitação.
            Não vendemos nem compartilhamos seus dados com terceiros para fins de marketing.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-slate-900">3. Seus direitos (LGPD)</h2>
          <p className="mt-2">
            Nos termos da Lei Geral de Proteção de Dados (Lei nº 13.709/2018), você pode solicitar
            a qualquer momento a confirmação, correção ou exclusão dos seus dados, entrando em
            contato pelo e-mail{" "}
            <a href="mailto:suporte@tivdc.com.br" className="underline">
              suporte@tivdc.com.br
            </a>
            .
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-slate-900">4. Retenção e segurança</h2>
          <p className="mt-2">
            Seus dados ficam armazenados de forma segura pelo tempo necessário para viabilizar o
            atendimento e cumprir obrigações legais das clínicas parceiras, com acesso restrito à
            equipe autorizada.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-slate-900">5. Contas de anúncio das clínicas (Google Ads e Meta Ads)</h2>
          <p className="mt-2">
            A clínica pode conectar ao Conecta Saúde a própria conta do Google Ads (autorizando com a conta Google que
            administra os anúncios) e a própria conta de anúncios da Meta (Facebook e Instagram). Só a gestão da clínica
            faz essa conexão, e ela pode ser desfeita a qualquer momento.
          </p>
          <p className="mt-2">
            <strong>O que acessamos:</strong> o nome e o identificador da conta de anúncios e, por campanha, impressões,
            cliques e valor investido nos últimos 30 dias, para mostrar esses números no painel da própria clínica. Não
            criamos, alteramos nem pausamos anúncios, e não lemos dados de pessoas das plataformas.
          </p>
          <p className="mt-2">
            <strong>O que enviamos:</strong> quando um paciente que chegou por um anúncio agenda (e, se a clínica
            escolher, comparece), enviamos à plataforma daquela clínica apenas o tipo do evento, a data e hora e o
            identificador do clique criado pela própria plataforma (gclid ou fbclid). Nunca enviamos nome, telefone,
            e-mail, CPF ou qualquer dado de saúde. A clínica pode limitar o envio a pacientes que deram consentimento de
            marketing.
          </p>
          <p className="mt-2">
            <strong>Como guardamos:</strong> as autorizações (tokens) ficam criptografadas no servidor, nunca aparecem na
            tela e são usadas só para as funções acima. Ao desconectar, apagamos a autorização e, no caso do Google,
            pedimos ao Google que a revogue. Também é possível revogar em{" "}
            <a href="https://myaccount.google.com/permissions" className="underline" target="_blank" rel="noreferrer">
              myaccount.google.com/permissions
            </a>{" "}
            ou nas configurações do Gerenciador de Negócios da Meta. O histórico de sincronização (só contagens e erros) é
            apagado após 90 dias.
          </p>
          <p className="mt-2">
            Os dados recebidos das APIs do Google não são vendidos, não são usados para publicidade de terceiros nem para
            treinar modelos de inteligência artificial e não são lidos por pessoas, salvo com autorização da clínica,
            por segurança ou por exigência legal. O uso e a transferência, para qualquer outro aplicativo, de
            informações recebidas das APIs do Google seguem a{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              className="underline"
              target="_blank"
              rel="noreferrer"
            >
              Política de Dados do Usuário dos Serviços de API do Google
            </a>
            , incluindo os requisitos de Uso Limitado.
          </p>
        </section>
      </div>
    </main>
  );
}
