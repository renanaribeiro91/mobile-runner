// @ts-check
export const PROTOCOL_VERSION = '2025-06-18';
export const INSTRUCTIONS = `Mobile Runner roda, controla e observa os apps cadastrados da pessoa em navegador, Android e iPhone, com logs, rede e evidências. Qualquer pedido pode ir em say, nas palavras da pessoa: runner_ask aceita tudo ("roda a loja no android", "mostra os erros de rede", "toca em Entrar", "libera espaço") e cada ferramenta também lê say. Se faltar algo ou houver dúvida, a resposta é uma pergunta com as opções numeradas e o valor a reenviar: pergunte à pessoa com a sua ferramenta de pergunta e chame de novo com a resposta.

Para usar o app: session_run, device_observe, device_flow (vários passos), device_act e device_wait (use e não guarde as credenciais que a pessoa passou), session_capture para provar, session_logs e session_request para erros e rede. Não edite arquivos dos projetos nem troque endereços. O que apaga dados ou muda a máquina só acontece depois do sim da pessoa na janela do Runner.`;
