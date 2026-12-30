# O que pedir ao Claude

## Para que serve

**O que é:** a lista do que o agente sabe fazer no Runner, com pedidos de exemplo.

**Quando usar:** para saber se o agente faz algo, ou o que ele vai fazer com o seu pedido.

Você pede com as suas palavras. O nome da ferramenta está aqui só para você reconhecer o que apareceu na conversa.

## Antes de começar

- O Claude ligado ao Runner ([Usar com o Claude](claude.md)).
- O projeto cadastrado ([Cadastrar projeto](../projetos/cadastrar-projeto.md)).

## Passos

1. Ache abaixo o assunto e copie um pedido da coluna **Você pede**, trocando os nomes pelos seus. Resultado esperado: o agente diz o que entendeu, faz e conta o resultado.
2. Se faltar algo, responda à pergunta do agente. Resultado esperado: ele mostra as opções reais (projetos, sessões, aparelhos) e continua de onde parou.

Cada ferramenta é uma ação que o agente pede ao Runner. Nas tabelas, a coluna do meio traz pedidos que você pode digitar, formais ou informais, e a última diz o que o agente faz e responde. O agente entende pedidos em português do dia a dia e escolhe a ferramenta sozinho.

### Rodar e parar sessões

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `session_run` | "Roda a Loja no emulador e me mostra os erros de rede." Ou: "Sobe a Loja de homologação no meu celular, com o Pagamentos local." | Entende o pedido como a pessoa disse (campo `say`): projeto, "com X ligado" (o projeto ligado, pela pasta dele), plataforma, "físico", "branch Y". Acha o projeto e os ligados pelo nome, escolhe ambiente e aparelho (as palavras "físico" e "emulador" valem), instala o que falta, planeja, inicia e espera o app ficar pronto, por até 120 segundos (no máximo 240). Quando fica pronto e o controle do aparelho já está ligado, traz a primeira tela lida; se a porta ainda está sendo solta pela sessão anterior, espera uns segundos. Diz o que escolheu e por quê. Sem branch, roda a sua pasta com Live Reload. Se já há uma sessão igual em andamento, usa essa. Para e diz o que fazer quando precisa de você: um valor de variável, uma aprovação na janela do Runner, um aparelho para conectar ou desbloquear, ou uma escolha entre opções. |
| `session_plan` | "Vê o que falta para rodar a Loja em desenvolvimento no Android, sem iniciar." | Verifica e devolve só as pendências, cada uma com a ação possível, os passos que a sessão executa e o `planDigest`, o código da verificação que o início exige. |
| `session_start` | "Pode iniciar." (depois de um plano sem pendências) | Inicia com o `planDigest`. Aceita branch, tag ou SHA, aparelho, variante e `linkTo` (projetos ligados). Sem branch, roda a pasta do projeto como Live Reload; com branch, roda essa versão fixa, sem recarga, pelo mesmo caminho: o app do aparelho carrega as telas pelo Runner, que acompanha console, rede e tela. Para deixar o app no aparelho sem o Runner, use `app_install`. |
| `session_stop` | "Para a sessão da Loja." | Para a sessão e limpa a cópia de trabalho. O estado em **Sessões** passa por **Parando** e **Parada**. O emulador ou simulador que o Runner ligou para ela é desligado, se nenhuma outra sessão o usa. |
| `session_verify` | "A sessão da Loja ficou em Não parou. Confere se ela realmente acabou." | Confere agora se os processos da sessão já terminaram. Se terminaram, ela passa a **Parada** e pode ser excluída. Nada é encerrado. |
| `session_link` | "Usa o Pagamentos publicado nesta sessão." Ou: "Volta o Pagamentos para o meu código." | Troca de onde vem um projeto ligado, sem parar a sessão: do seu código ou do endereço publicado. Só o servidor do app reinicia. |
| `session_rerun` | "Roda de novo a última sessão, igualzinha." | Repete uma sessão que terminou, com as mesmas escolhas e uma verificação nova. Com uma sessão igual já em andamento, devolve ela. |
| `sessions_list` | "Que sessões estão rodando?" Ou: "Mostra também as que terminaram." | Lista as sessões em execução com estado, versão (branch e commit), porta, aparelho, plataforma, app compilado e o estado do Live Reload. De cada projeto ligado, diz se o app usa o código local ou o publicado. As que terminaram só entram quando você pede. |

### Projetos, versões e o computador

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `runner_status` | "O Runner está aberto? Quantas sessões tenho ativas?" | Diz se o Runner está aberto, quantos projetos ele tem e quantas sessões ativas. |
| `projects_list` | "Quais projetos eu tenho cadastrados?" | Lista os projetos com ambientes (id e descrição), variantes e plataformas. |
| `project_options` | "Quais branches a Loja tem? Tem alteração minha sem commit?" Ou: "Acha o commit que começa com 3f9a1c2." | Mostra branches e tags (com a atual e se há alterações na pasta), ambientes, plataformas e variantes, o que o projeto exige e os projetos ligados que podem atendê-lo, com as sessões deles já rodando. Com o início de um SHA, localiza o commit. |
| `project_screens` | "Quais caminhos salvos a Loja tem?" Ou: "Fecha sozinho o aviso Novidades da versão." | Mostra os caminhos e avisos que o agente conhece do app, ensina um aviso, liga, desliga e apaga. Um aviso novo nasce desligado. |
| `code_find` | "Onde no código ficam os pedidos: a tela Meus pedidos, a rota /pedidos e a chamada /v1/pedidos?" | Procura tudo de uma vez no código que a sessão está rodando, nos projetos ligados a ela e depois nos outros cadastrados. Mostra até 3 lugares por item, com arquivo, linha e motivo (define a rota, faz a chamada, texto da tela). Se você pedir o caminho, segue da tela até a chamada e, quando o código do servidor está nesta máquina, até a linha que responde; quando não está, diz isso e pergunta a pasta. Só lê. |
| `prerequisites_check` | "O que falta no meu computador para rodar no Android?" | Confere Git, Java, Android SDK e emulador, disco e rede (e, no Mac, as ferramentas de iOS), também contra o que cada projeto pede (como a versão do Java), e devolve só o que falta, pede atenção ou é opcional, com a causa e a ação. |
| `prerequisite_install` | "Instala o Java e o Android SDK pra mim." | Instala ou conserta Node (a versão do plano), Java (a versão que o projeto pede), Android SDK, emulador Android, Android Studio e Git (e, no Mac, as ferramentas de iOS; o que só a sua conta Apple libera, ele abre para você concluir). Espera até 4 minutos. Para o Android SDK, o emulador e o Android Studio, o Runner pergunta a você, na janela, “Aceitar as licenças do Android SDK?”; só com o seu **Permitir** a instalação segue. O agente nunca aceita os termos sozinho. |

### Aparelhos

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `devices_list` | "Que aparelhos Android eu tenho aí?" | Lista conectados, emuladores que dá para ligar e emuladores sem imagem instalada, e diz se a tela aparece sem sessão. Um celular sem autorização aparece como não autorizado, e você libera no aparelho. |
| `devices_boot` | "Liga o emulador, mas ainda não abre sessão." | Liga o emulador e espera ficar pronto, sem abrir sessão. O aparelho ligado aqui fica ligado até a pessoa desligá-lo: uma sessão só desliga o que ela mesma ligou. |
| `devices_create` | "Cria um emulador Pixel 8 com Android 15." | Cria o aparelho com o modelo e o sistema que `devices_list` com `models: true` oferece (com o tamanho de tela, quando a ferramenta informa), e devolve o id dele. Ele aparece na lista com `created: true` e já serve numa sessão. Sem Android instalado, a resposta diz o que instalar. |
| `devices_delete` | "Apaga o emulador que você criou." | Apaga um aparelho virtual que o Runner criou, desligado; nunca os seus. |
| `device_open_outside` | "Abre o Simulador numa janela." | Abre o aparelho virtual da sessão numa janela própria, e a imagem no Runner continua. O emulador Android reinicia com janela e o app é instalado de novo, então só com `restart: true`, depois de você concordar. |
| `device_close_outside` | "Fecha a janela do emulador." | Traz o aparelho de volta para dentro do Runner. O Simulador fecha a própria janela e o aparelho continua ligado, com a sessão e os logs; o emulador Android reinicia sem janela e o app abre de novo, então só com `restart: true`, depois de você concordar. `device_capabilities` mostra em `window` se o aparelho está fora do Runner agora. |
| `device_restart` | "Liga o aparelho de novo." | Depois de o emulador ou o Simulador desligar (por exemplo, você fechou a janela do emulador pelo X), liga o aparelho de novo sem janela e abre o app da sessão. |
| `device_start_over` | "Apaga o app e instala do zero." | Em qualquer aparelho, com o seu sim na janela do Runner: o app sai do aparelho com os dados dele, o app desta sessão é instalado de novo e abre. Um app de loja ou de versão final só sai com o seu sim. |
| `device_view` | "Me mostra a tela do celular conectado." | Captura a tela de um aparelho sem sessão (Android conectado ou emulador ligado). Onde não dá, diz o motivo. |
| `phone_mirror` | "Espelha os dois celulares." "Grava os celulares espelhados." "Meu Android não aparece." | Na página **Espelhamento**, lista os celulares de verdade, coloca até dois lado a lado, tira, captura uma imagem ou grava um vídeo só com todos, sem projeto nem sessão. Só mostra: para tocar no app, use uma sessão. |

### Usar o app: ver, tocar, esperar e mudar o aparelho

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `device_capabilities` | "O que você consegue fazer nesse aparelho?" Ou: "Tenta o controle de novo." | Diz, por operação, o que está disponível, limitado ou indisponível, com o motivo, e o estado do controle (preparando, pronto, falhou, bloqueado, não encontrado, ocupado). Com o controle pronto, mostra a bateria do celular; abaixo de 30% e fora do carregador, o Runner também avisa uma vez nos Logs. Com nova tentativa, recomeça o controle. |
| `device_observe` | "O que está aparecendo na tela agora?" | Lê a tela como uma lista de elementos, cada um com uma referência como `e12`, papel, nome e posição. Pode anexar a captura. A lista vem enxuta, com até 300 elementos e as listas longas resumidas, e o cabeçalho diz o que ficou de fora. |
| `device_act` | "Entra no login com o e-mail ana@exemplo.com.br e a senha que eu te passei, e toca em Entrar." | Toca, segura, digita, limpa, rola, desliza, arrasta, aperta teclas (como Enter ou voltar) e abre endereços. Pelo nome, escolhe primeiro o que dá para tocar e o que está no diálogo aberto; se dois tiverem o mesmo nome, pergunta qual, dizendo onde cada um está. Se uma notificação estiver sobre o ponto do toque, primeiro a recolhe para a central de notificações, sem abri-la. Cada ação vira uma linha em **Agentes** nos logs. O texto digitado nunca entra nessa linha. A resposta já diz o que entrou e saiu da tela. |
| `device_flow` | "Digita ana@exemplo.com.br no campo E-mail, toca em Entrar e espera aparecer Início." | Faz vários passos de uma vez, em ordem, até 20. Para no primeiro que não der certo e conta qual foi, por quê, quanto cada um demorou e como a tela ficou, com os erros e as chamadas que falharam no caminho. Se aparecer outro final, como uma mensagem de erro, ele para e diz qual. "Confere o passo Entrar" põe o resultado, o tempo e o print desse passo no relatório. É mais rápido do que pedir um passo por vez. "Salva este caminho como Meus favoritos" guarda os passos, e "Vai para Meus favoritos" repete ([O que o agente lembra do app](telas-conhecidas.md)). |
| `device_wait` | "Espera aparecer a palavra Pedido confirmado." | Espera um texto aparecer ou sumir, um elemento voltar, a página chegar a um endereço ou a tela ficar parada. Aceita alternativas, como a tela seguinte ou a mensagem de erro, e diz qual veio. Sem resultado no prazo (padrão 10 segundos, no máximo 60), diz que estourou o tempo, o que está na tela no lugar e o nome mais parecido com o que você pediu. Só diz que algo sumiu depois de ler a tela do app por inteiro: com outro app ou uma notificação na frente, avisa que não dá para saber. |
| `device_app` | "Fecha o app e abre de novo." Ou: "Limpa os dados do app." | Abre, fecha, reabre, instala um `.apk`, desinstala, limpa dados, vê se está rodando e lista apps. Desinstalar e limpar dados apagam coisas: o Runner abre um diálogo com o app e o aparelho e só segue depois do seu **Permitir**. |
| `device_environment` | "Deixa o app sem internet e vê se a tela de erro aparece." Ou: "Fonte grande." "Gira a tela." "Estou em São Paulo." "Dá permissão de câmera." "Manda uma notificação." "Anexa este recibo." | Muda rede, localização, permissões, tamanho da fonte, giro, notificação e biometria, anexa um arquivo do computador na tela que o pede, e na web o tamanho da página. Entende pedidos soltos e, se não entender, lista o que dá para pedir. Vários pedidos numa frase rodam em ordem. |

### Logs, rede e resumo

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `session_summary` | "A sessão deu certo? Me resume." | Resume estado e etapa, de onde vem o código (branch, commit, arquivos alterados na pasta e, de cada projeto ligado, se é local ou publicado), se o app está pronto, contagens por origem e nível, quantas vezes o app carregou uma página, os últimos erros do console e as requisições com erro. Com período, compara antes e depois. |
| `session_logs` | "Mostra o que deu erro." "As chamadas que falharam." "O log nativo." "Só as chamadas para api. com status a partir de 400." | Lê os logs com filtros por origem, gravidade, texto, período, método, servidor, faixa de status e falha. Continua de onde parou. Sem filtro, os arquivos do app que carregaram bem vêm só contados. Com detalhe, os objetos do console vêm inteiros. |
| `session_request` | "Abre a chamada que deu 500 por inteiro." | Mostra uma requisição completa: endereço com parâmetros, status, duração, cabeçalhos e corpos, sem máscara. Corpo binário vem só com tipo, tamanho e caminho do arquivo. Traz também quem fez a chamada, no código do app quando há source map. |
| `session_screenshot` | "Mostra a última captura da sessão." | Devolve a última captura de tela da sessão; sem nenhuma guardada, mostra a tela agora, sem salvar arquivo nem ligar o controle. |

### Inspetor do app

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `inspector_dom` | "Qual é a cor e o tamanho de fonte do botão com id pagar?" | Lê os elementos de um seletor CSS (tag, classes, texto, posição e tamanho) e o valor calculado das propriedades que você citar; com `component`, o componente de cada elemento quando o framework informa. |
| `inspector_storage` | "Mostra o localStorage." "O que tem no banco do app?" "Quais são os cookies?" | Lê localStorage, sessionStorage, cookies, IndexedDB e SQLite; no localStorage e no sessionStorage também grava e apaga uma chave ("põe tema=escuro no localStorage"). Os bancos são só de leitura, sobre uma cópia. Em bancos, lista, mostra as tabelas e lê até 500 linhas por página. |
| `inspector_sources` | "Põe um breakpoint na linha 40 do app.js." "Continua." "Roda isso no app: document.title." | Usa o depurador do DevTools: lista scripts, lê um arquivo, põe e tira breakpoint, pausa, continua, anda passo a passo e roda uma expressão na página. Pausas devolvem a pilha de chamadas. |
| `inspector_performance` | "O app está vazando memória? Mede antes e depois de abrir o carrinho." | Mede memória, nós do DOM, listeners, tempo em scripts e layout, carregamento, primeira pintura, recursos e quadros por segundo; o que o aparelho não informa vem vazio. Pode coletar o lixo antes, para a memória medida ser a que a página realmente guarda. |
| `inspector_store` | "Quais ações do NgRx rodaram? O que a última mudou?" | Lista as ações do store (NgRx ou Redux) e, para uma ação, o estado depois dela e o que ela mudou. |

### Provas e evidências

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `session_capture` | "Tira um print da tela agora." | Salva uma captura do aparelho na pasta de dados do Runner e mostra a imagem e o caminho. |
| `session_record_start` e `session_record_stop` | "Grava a tela enquanto eu repito o erro." "Pode parar a gravação." | Começam e param o vídeo da tela, também no navegador (uma gravação por sessão). A gravação pede 5 GB livres. O agente devolve o caminho do vídeo e o do passo a passo: um arquivo com cada toque, o minuto, as chamadas e os erros, pronto para colar no ticket. |
| `session_artifact` | "Onde está o app que você compilou?" | Devolve caminho, tipo, id do app, tamanho e sha256 do app da sessão. O caminho serve para instalar a mesma versão em outro aparelho. |
| `session_evidence` | "Junta tudo para o ticket com o título Pagamento não confirma." | Monta a pasta de evidências e devolve o caminho, o texto do ticket pronto para colar, o que anexar e o que não deve sair do time. O relatório abre com o resultado (aprovado, reprovado ou incompleto) e a tabela dos passos conferidos. Aceita título, notas livres e o que não foi verificado. |

A pasta de evidências fica em `evidence`, dentro da pasta de dados do Runner. Ela guarda `ticket.md` (o texto pronto para colar), `resumo.md` (o resultado e os passos conferidos, projeto, branch, commit, ambiente, plataforma, aparelho, horários, as notas que você pedir e os erros) e `logs.md` (resumo, erros, rede em tabela com link para o detalhe, console, ações do agente e arquivos; o mesmo formato do **Salvar logs**), as capturas, os vídeos com o passo a passo de cada um e as requisições da sessão.

### Instalar sem abrir sessão

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `app_install` | "Instala a tag v1.4.0 da Loja no meu celular." Ou: "Instala o arquivo /Users/ana/Downloads/loja-hml.apk no emulador." | Começa a instalação, devolve na hora o id dela e confere plataforma, processador e versão do sistema antes. O app fica completo e funciona sem o Runner. Um arquivo só é instalado depois do seu sim na janela. |
| `app_install_status` | "Como está a instalação?" "Cancela essa instalação." | Mostra a etapa de uma instalação ou de todas. Cancela a que ainda não chegou ao aparelho. Concluído com aviso quer dizer que o app foi instalado, mas não ficou aberto. |

### Como o agente entende o pedido

- **Do seu jeito:** português ou inglês, sem acento, informal. Projeto e sessão valem pelo nome ou por parte dele.
- **Sessão:** com uma só em execução, é ela, e a resposta diz qual. Com mais de uma, o agente mostra a lista.
- **Faltou algo:** ele pergunta com as opções reais e guarda o que já entendeu; você só completa.
- **Ação que apaga:** nunca roda por palavra solta, e o Runner ainda pede o seu **Permitir**.
- **Erro:** só aparece em falha de verdade, como aparelho desconectado ou compilação que quebrou.

### Pedir de qualquer jeito, liberar espaço e manter o Runner

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `runner_ask` | "Quanto espaço o Runner ocupa?", "Limpa o espaço dos apps antigos.", "Para a sessão da Loja.", "Toca em Entrar.", "A porta 4200 está ocupada, libera.", "Atualiza o Runner." | A entrada única: recebe só o pedido, nas suas palavras (`say`), escolhe a ferramenta certa e executa, dizendo o que entendeu. Se faltar algo ou o pedido couber em duas ferramentas, responde com a pergunta e as opções reais (sessões, projetos, aparelhos, categorias de limpeza) e a resposta seguinte só completa. |
| `cache_estimate` | "Quanto espaço o Runner ocupa?" | Mostra o que o Runner ocupa por categoria (dependências, Node, Android, registros, cópias do Live Reload e apps antigos) e quanto dá para liberar agora. |
| `cache_prune` | "Libera o espaço dos apps antigos e das dependências." | Apaga as categorias pedidas, as mesmas de **Ajustes**, **Liberar espaço**. Sem dizer quais, pergunta com a lista. Pede o seu **Permitir** na janela antes. Sessões em andamento e cópias com alterações suas ficam. |
| `session_remove` | "Apaga a sessão parada." | Tira da lista sessões que já pararam, com logs, capturas e gravações. Nunca uma em execução. Pede o seu **Permitir**. |
| `port_free` | "A porta 4200 está ocupada, libera." | Encerra o programa que ocupa a porta, dizendo o nome dele na janela. Se a porta é de uma sessão do Runner, diz qual para parar; a do próprio Runner, do adb e dos emuladores ele recusa. Pede o seu **Permitir**. |
| `project_add` | "Cadastra o projeto da pasta ~/projetos/loja." | Cadastra a pasta, que só é lida. |
| `project_remove` | "Tira o Pagamentos do Runner." | Tira o projeto da lista; a pasta não é apagada. Pede o seu **Permitir**. |
| `contract_read` | "Mostra a configuração da Loja." | Lê o `.mobile-runner.json`, o que ele oferece e um rascunho quando o projeto ainda não tem arquivo. |
| `contract_save` | "Salva essa configuração na Loja." | Grava o `.mobile-runner.json`, validado como a tela valida, só na branch da pasta. Pede o seu **Permitir**. |
| `project_variables` | "Quais variáveis faltam na Loja em homologação?" | Diz quais variáveis o projeto pede e quais faltam, só os nomes. Quem preenche é você, na aba **Variáveis**. |
| `runner_update` | "Atualiza o Runner." | Confere, prepara e espera a versão nova ficar pronta, e troca só com o seu **Permitir** e sem sessão em andamento. O Runner reabre sozinho. |
| `session_share` | "Compartilha a sessão da Loja na rede." | Abre a sessão web para outros aparelhos da sua rede por um link que expira, só com o seu **Permitir**; fecha quando pedir. |

## Se der errado

### O agente escolheu outra coisa

Diga o nome do que você quer entre aspas, como `toca em "Entrar"`, ou o projeto e a plataforma, como "da Loja no Android".

### O agente diz que não pode

Algumas ações são só suas, como preencher uma variável. Veja **O que o agente não faz** em [Usar com o Claude](claude.md).

### Relacionados

- [Receitas com o Claude](claude-receitas.md)
- [O que o agente lembra do app](telas-conhecidas.md)
- [Habilidades do Copiloto](copiloto.md)
