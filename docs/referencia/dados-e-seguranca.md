# Dados e segurança

O Runner utiliza uma área de dados independente do repositório de origem. A variável `MR_DATA_DIR` define essa área; sem configuração, o padrão é `~/.mobile-runner`.

## O que fica nessa área

Os espaços de sessão podem conter cópias de código, caches, processos em execução, logs, recibos, artefatos e gravações. As ferramentas que o Runner instala (Node, Java, Android SDK, emulador, yarn e pnpm) ficam nessa mesma pasta; o aparelho virtual `mobile-runner-<api>` fica na pasta de aparelhos virtuais do Android do usuário. Consulte o estado no aplicativo e use a [CLI](cli.md) para encerrar sessões ou descartar caches reconstruíveis.

O checkout cadastrado é uma fonte de leitura. A cópia de trabalho do Runner serve à execução e ao Live Reload. Um snapshot preserva a origem de alterações diretas pelo Runner, **mas não isola a execução de código não confiável**. Avalie scripts de projeto antes de aprová-los: os scripts e o `install` do `.mobile-runner.json` rodam como `npm run` na cópia, sem shell.

## Tráfego do app (Rede e console), sem máscara

Por decisão do owner, o que o app em teste imprime e requisita na Web é gravado completo, para dar a mesma visibilidade do DevTools:

- **O que é gravado:** cada requisição com método, endereço completo (com parâmetros), status, duração, todos os cabeçalhos de envio e de resposta (inclusive `Authorization`, `Cookie` e `Set-Cookie`) e os corpos inteiros, enviado e recebido, sem limite de tamanho. O console e os erros do app entram como texto, também sem redação: cada objeto é lido inteiro na página (como o DevTools), até 8 níveis e 32 KB por argumento, e o corte aparece escrito no valor (`… (limite de 8 níveis)`); a linha guarda o texto e, em `detail`, os valores estruturados (árvore na tela), a pilha de chamadas e o arquivo:linha de origem. Não são gravados corpos de transmissões que não terminam (mídia, WebSocket e EventSource).
- **Onde fica:** só na janela que o Runner abre para a sessão Web (**Abrir no navegador**) e só enquanto ela está aberta; no Android e no iPhone (Simulator ou aparelho), no WebView do app, enquanto a sessão roda (só na cópia que a sessão compila: WebView depurável no Android e `isInspectable` no iOS, com aviso no log). A linha do log guarda o resumo (`GET 200 /caminho · 120 ms`); o detalhe vai para a pasta da própria sessão, em `dataDir/sessions/<id>/requests/` (um `.json` e os arquivos de corpo por requisição), e é lido só quando alguém abre a linha ou chama `session_request`. A duração vem do relógio do protocolo da página quando ele avança (Chrome e Android); no iPhone (Web Inspector), cujo relógio não avança, o Runner mede o tempo entre o início e o fim da requisição. Duração que não pôde ser medida não é mostrada.
- **Quando sai:** os arquivos são apagados com a sessão e entram na limpeza automática por idade.
- **Sem máscara:** nada do tráfego do app é mascarado nem na tela, nem em Salvar logs, evidências ou MCP. Trate esses arquivos como dados sensíveis: podem conter tokens e cookies do app testado. Isso não vale para os segredos do próprio Runner (cofre e token do registro npm), que continuam redigidos nos logs de build, do Runner e do aparelho.

Saída completa dos passos nativos: `native-step-N.raw.log`, na pasta da sessão, com os segredos do Runner redigidos.

## Passo a passo do vídeo, com dado pessoal coberto

O `.md` que sai ao lado do vídeo é o único arquivo com tráfego do app feito para sair do computador. Ele conta cada toque com o que ele causou:

- **Chamada HTTP:** método, caminho, status, tempo e a resposta como objeto, dando certo ou errado. Chamada repetida no mesmo passo aparece uma vez, com o total e a primeira resposta. Resposta que não é JSON sai como texto, até 500 letras.
- **Evento de analytics:** o nome e o objeto que o app mandou. Vale para o evento pedido pela ponte do Capacitor (`logEvent`, `track` e parecidos) e para a chamada a um serviço de analytics, com o evento no endereço (Google) ou no corpo (lista ou objeto JSON). Endereço do próprio app terminado em `/collect`, `/track` ou `/analytics` conta quando traz um evento.
- **Coberto com `•••`:** todo campo cujo nome fala de senha, token, nome de pessoa, documento, contato, endereço ou nascimento, e todo valor com formato de documento, telefone ou e-mail. Nome de coisa (`nome_tela`, `nomeProduto`), data ISO e valor decimal ficam visíveis.
- **Corte:** o objeto de uma resposta ou chamada para em 4.000 letras e diz isso; o inteiro está nos Logs. O evento que veio pela ponte não está nos Logs, por isso sai inteiro (a página só o entrega até 20.000 letras; acima disso vai só o nome).

Onde mudar, em `src/contexts/observation/`:

| Assunto | Arquivo |
| --- | --- |
| O que a página conta (toque, tela, evento da ponte) | `infrastructure/capture/page/steps/page-steps.mjs` |
| Juntar os passos, os logs e o conteúdo das requisições de uma gravação | `application/recording/step-recorder.mjs` |
| A que passo cada chamada pertence | `domain/report/steps/step-by-step.mjs` |
| Ler um evento de analytics; serviço ou campo novo entra nas constantes ao lado | `domain/report/analytics/analytics-events.mjs` |
| A linha e o objeto de cada chamada ou evento | `domain/report/steps/step-notes.mjs` |
| O texto do arquivo | `domain/report/steps/steps-document.mjs` |
| O que é coberto; campo novo entra nas constantes ao lado | `domain/logs/privacy/private-text.mjs` |

## Atividade na tela

**Saída dos scripts do projeto.** Toda linha que o servidor, os passos e a compilação do projeto imprimem entra no log da sessão, em ordem, como o log de uma esteira: linhas da mesma saída (padrão ou de erro) que chegam juntas formam um evento só (`lines[]`, com `source`, por exemplo "Passo 2 de 3: npm run ..."), a severidade do evento é a mais alta que uma regra genérica deu a uma de suas linhas, e um bloco idêntico logo em seguida vira `count`. O Runner não interpreta o texto. Os valores que ele mesmo entregou ao projeto (variáveis do contrato, segredos conhecidos) saem como `[redigido]`; um segredo que o projeto gere ou leia por conta própria e imprima só é coberto pelos padrões genéricos de credencial, então trate o log como dado sensível.

Cada ação de `device_act`, `device_app` e `device_environment` grava uma linha na origem `activity` do log da sessão: o verbo, o elemento (referência, papel, nome e retângulo), o tamanho da tela, o resultado e a duração. Nas mudanças de estado a linha leva só o nome da operação, sem os valores. O texto digitado e o valor dos campos nunca entram na linha. O endereço aberto guarda só origem e caminho, sem parâmetros. Na web, o valor de um campo de senha nem sai da página na leitura da tela.

## Controle do iPhone de verdade (só no macOS)

Pelo cabo, o Runner vê a tela do iPhone pela captura do próprio macOS, que pede a permissão de Câmera do Mac. A imagem fica no computador.

No iOS 27 ou mais novo, a tela vem do próprio iPhone pela ligação cifrada que o macOS mantém com ele, com cabo ou sem. Se faltar o componente de desenvolvimento da Apple, o Runner baixa do GitHub uma cópia fixada e conferida por SHA-256, e a Apple a assina para aquele iPhone; ela sai quando ele reinicia. O programa que faz isso é de código aberto (MIT) e vai com o código-fonte em `vendor/iphone/`.

Em iPhones mais antigos sem cabo, a tela chega pelo Espelhar Tela. Enquanto um iPhone sem cabo é esperado ou visto, numa sessão ou na página Espelhamento, e por até cinco minutos depois, o Runner aparece na lista de telas da rede local e escuta numa porta. Ele só aceita um iPhone com o nome de um que este computador já conhece e espera; o nome não é uma senha, então use uma rede de confiança. O vídeo vem cifrado, direto do iPhone para o computador, e o som é descartado. A peça que abre essa cifra é de terceiros, com licença GPL-3.0, e vai com o código-fonte em `vendor/airplay/`.

Para tocar e digitar num iPhone de verdade, o Runner compila o WebDriverAgent assinado com a equipe de desenvolvimento da sua conta Apple, escolhida entre os certificados do chaveiro (**Ajustes** mostra a equipe quando há mais de uma). Isso tem efeitos fora do Runner, na sua conta e no aparelho:

- **Na conta da equipe:** o Xcode registra, com a assinatura automática, um identificador de app (App ID) `dev.mobilerunner.wda.<equipe>` e o iPhone na sua equipe de desenvolvimento Apple, e cria o perfil de provisionamento. Eles aparecem no portal de desenvolvedor da Apple e contam nos limites da conta.
- **No iPhone:** o Runner instala um app auxiliar (o agente), que o iPhone só abre depois de **Confiar** no desenvolvedor. Ele fica no aparelho depois da sessão; remova-o como qualquer app.
- **Na rede:** enquanto o controle está ativo, o agente escuta em todas as interfaces do iPhone, com cabo ou sem, e aceita comandos de quem alcançar a porta 8100, sem senha; a imagem da tela que o painel da sessão mostra sai pela porta 9100 do mesmo jeito. A janela avisa sempre, com o controle ativo; use uma rede de confiança.

Sem uma equipe para assinar, nada disso acontece: o Runner controla o iPhone pelo iPhone Mirroring.

## Controle do Android (toque e arrasto)

Para tocar e arrastar sem abrir um `adb shell input` por gesto, o Runner deixa em `/data/local/tmp/mobile-runner-scrcpy.jar` o servidor de toque do scrcpy (Apache-2.0, versão e SHA-256 fixados em `vendor/scrcpy/scrcpy-server.json`; o SHA-256 é conferido antes de cada uso e nada é baixado). Ele roda sem root, só enquanto a sessão controla o aparelho, e escuta num socket local do aparelho que o `adb forward` liga a uma porta de `127.0.0.1` do computador. Ao parar a sessão ou fechar o Runner, o servidor sai, a porta volta ao adb e o arquivo é apagado. Se o servidor não sobe, o Runner usa o toque comum do Android e diz o motivo uma vez nos Logs.

## Segredos e acesso

Não coloque segredos em manifestos, argumentos, documentação ou logs do Runner (exceção: o tráfego capturado do app, descrito acima). Valores e o token do registro npm ficam no cofre do sistema, acessado pelo processo principal do Electron; informações públicas da sessão continuam visíveis a quem as utiliza. O `.npmrc` do repositório nunca é copiado para a instalação: o Runner gera o dele.

**Valores das variáveis na tela e em arquivo.** O valor salvo aparece na aba **Variáveis** só quando a pessoa clica no olho daquela variável, e some ao ocultar; ele nunca vai para o log nem para o Claude (MCP). **Exportar para arquivo** grava, em texto, os valores do ambiente escolhido para as variáveis que a versão escolhida declara, num `.env` com o nome do projeto, da branch e do ambiente, na pasta `exports` dos dados do Runner (permissão só do usuário); quem passa o arquivo ao time escolhe o canal. O token pessoal do registro npm nunca vai no arquivo.

**Valores do `.env` e nomes na internet.** A sessão recebe só as variáveis do contrato, com o valor do cofre. O núcleo lê um `.env` apenas quando a pessoa escolhe o arquivo em **Importar de arquivo** (até 1 MB): grava no cofre os valores das variáveis do contrato que estão nele e devolve à tela só os nomes. O arquivo não é copiado para a cópia da sessão (o que não está na versão e tem nome de credencial, `.env*`, `secrets.*`, `*.pem`, `*.p12`, `*.keystore`, `*.jks` e `.npmrc`, nunca entra, nem no Live Reload; o que o projeto versiona entra inteiro, porque os scripts dele contam com isso) e nenhum valor vai para o log. Quando a DNS da rede (por exemplo a de uma VPN) diz que um nome não existe, o Runner pergunta a 1.1.1.1 e 8.8.8.8 por esse nome: o nome consultado, e só ele, vai a esses resolvedores públicos, e isso acontece somente nessa resposta de "não existe", nunca em falha ou demora da DNS da rede.

O Claude opera o Runner por um servidor local do app e não recebe valores de segredos. O compartilhamento local e seus links exigem cuidado: só distribua a quem deve acessar a sessão. Não use a rede de desenvolvimento como fronteira de segurança para executar código desconhecido.

O [ciclo das sessões](../arquitetura/fluxos.md) mostra quando o Runner cria e encerra recursos. Os limites de cada capacidade estão no [estado do produto](../operacao/status.md).
