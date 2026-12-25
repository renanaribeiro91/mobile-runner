# Instalar o app no aparelho

## Para que serve

Instala um app no aparelho sem abrir sessão. O app fica completo e funciona sozinho, com o Runner fechado; a instalação não acompanha logs, rede nem tela e não liga outros projetos (o app usa o endereço publicado). Para um app que carrega as telas pelo Runner e é acompanhado, use **Testar uma branch** ou **Desenvolver** ([Live Reload e Branch](live-reload.md)). Há duas formas:

- **De uma branch**: o Runner compila o commit da branch ou tag escolhida e o instala.
- **De um arquivo**: o Runner instala um `.apk` que você já tem.
<!--mac-->
- No Mac, o arquivo também pode ser um `.ipa` ou um `.app`.
<!--/mac-->

O Live Reload não se instala: ele só existe durante uma sessão ([Live Reload e Branch](live-reload.md)).

**Quando usar:** para deixar uma versão num celular e entregá-lo a quem testa, ou para instalar um arquivo que outra pessoa gerou.

| Termo | O que significa |
| --- | --- |
| **Branch** (ou tag) | Uma linha de trabalho (ou um nome fixo dado a um commit) do Git. O Runner compila o último commit dela. |
| **`.apk`** | O arquivo de instalação de um app Android. |
| **Instalação** | O registro de um pedido de instalar, com etapa e resultado. Fica em **Sessões**, com a tag **Instalação**. |

## Antes de começar

- Um aparelho: emulador ligado ou desligado, ou celular conectado ([Executar no Android](android.md)).
<!--mac-->
- No Mac, também vale um Simulator ou iPhone ([Executar no iPhone e simulador](iphone-e-simulator.md)).
<!--/mac-->
- Para instalar de uma branch: o projeto cadastrado, as verificações de **Nova sessão** sem pendência e o aparelho escolhido. Sem aparelho conectado, o botão **Instalar no aparelho** fica desabilitado.
- Para instalar de um arquivo: o caminho do arquivo no seu computador.

## Passos

### Instalar de uma branch

1. Em **Nova sessão**, escolha o projeto e a **Plataforma** **Android**. Em **O que você quer fazer**, escolha **Instalar o app** e, em **Origem**, **De uma branch**. Em **Detalhes**, escolha a **Branch ou tag** e o **Ambiente**. Resultado esperado: o campo **Aparelho** aparece, e o **Resumo** diz que o app é gerado e instalado no aparelho, sem sessão, e que funciona sem o Runner.
2. Escolha o **Aparelho** e clique em **Instalar no aparelho**. Resultado esperado: o Runner faz o mesmo plano, compilação e instalação de uma sessão, apaga a cópia de trabalho e não deixa sessão aberta; o aviso abaixo do botão mostra o andamento.
3. Espere o fim. Resultado esperado: aparece o aviso com o nome do app e do aparelho, terminado em “Funciona sem o Runner.”

### Instalar de um arquivo

1. Em **Nova sessão**, escolha a **Plataforma**, depois **Instalar o app** e, em **Origem**, **De um arquivo**. Em **Detalhes**, a tela pede o arquivo da plataforma escolhida: com **Android**, um `.apk`; com **Navegador**, **Instalar o app** não está disponível e o cartão pede para escolher uma plataforma de celular. Clique em **Escolher arquivo…** ou arraste o arquivo para o bloco. Resultado esperado: o nome do arquivo aparece e o campo **Aparelho** lista os aparelhos da plataforma, sem os emuladores sem imagem instalada. Quando só um aparelho está disponível, ele já vem escolhido. Um `.apk` ou `.ipa` da outra plataforma troca a **Plataforma** sozinho; um arquivo de outro tipo é recusado com o tipo esperado.
<!--mac-->
   Com **iPhone**, a tela pede um `.ipa` (aparelho) ou um `.app` (Simulador).
<!--/mac-->
2. Escolha o **Aparelho**. Resultado esperado: o Runner lê o arquivo e o aparelho antes de enviar nada. Se o app não serve, a tela mostra o motivo; senão o botão **Instalar no aparelho** fica disponível.
3. Clique em **Instalar no aparelho**. Resultado esperado: o botão mostra **Instalando…** e aparece o aviso com o nome do arquivo e do aparelho, terminado em “Funciona sem o Runner.”

Sem aparelho da plataforma, a tela diz que nenhum está disponível e o que fazer. Se o app já estiver no aparelho, ele é reinstalado do zero; veja **Instalação sempre limpa**, abaixo.

### Instalar pelo Claude

1. Peça: "Instale a branch develop da Loja no meu emulador". Resultado esperado: o Claude usa `app_install` com `project`, `environment`, `platform` e `ref`, e o app fica no aparelho.
2. Para um arquivo, passe o caminho absoluto e o aparelho: "Instale o arquivo /Users/ana/Downloads/loja-hml.apk no meu celular". Resultado esperado: `app_install` recebe `file` e `device`; sem `device`, a ferramenta recusa. Use `devices_list` para escolher o aparelho. Um arquivo só é instalado com o seu sim: o Runner pergunta na janela e o Claude repete o pedido depois da sua aprovação.
3. Para acompanhar, peça: "Como está a instalação?". Resultado esperado: o Claude usa `app_install_status` e diz a etapa: aguardando, preparando, gerando, instalando, validando, concluído, falhou ou cancelado.

### Compatibilidade conferida antes de instalar

O Runner compara o arquivo com o aparelho e só usa o que consegue ler; o que não lê, ele tenta instalar e mostra a recusa do próprio sistema.

| O que confere | Mensagem quando não serve |
| --- | --- |
| Arquivo ilegível | “O Runner não conseguiu ler este arquivo como um app. Confira se ele está inteiro e escolha de novo.” |
| Processador (Android) | “O app não tem código para o processador deste aparelho. Escolha um aparelho compatível ou gere o app para este processador.” |
| Versão do sistema | “A versão do sistema deste aparelho é mais antiga que a mínima do app. Escolha um aparelho mais novo.” |

<!--mac-->
No Mac, o Runner confere também o tipo do arquivo, a plataforma e as versões para iPhone e Simulador:

- “Este arquivo não pode ser instalado. O Runner instala .apk e .ipa ou .app, conforme o aparelho escolhido.”
- “O arquivo é de outra plataforma que a do aparelho escolhido. Escolha um Android para .apk, ou um iPhone ou Simulador para .ipa e .app.”
- “Instalar sem sessão vale para uma Branch. O Live Reload só funciona durante uma sessão.” (ao tentar instalar com Live Reload)
- “Um .ipa é um app para iPhone de verdade e não roda no Simulador. Escolha um iPhone conectado ou use um .app gerado para o Simulador.”
- “Este app foi gerado para o Simulador e não roda no iPhone. Escolha um Simulador ou use um app gerado para o iPhone.”
- “Este app foi gerado para iPhone de verdade e não roda no Simulador. Escolha um iPhone conectado ou use um app gerado para o Simulador.”
- “O perfil de assinatura deste app não inclui este iPhone, então o iOS vai recusar a instalação. Escolha um iPhone do perfil ou peça um app assinado para ele.”
<!--/mac-->

### Instalação sempre limpa

Cada instalação começa do zero, em qualquer aparelho:

- O Runner desinstala o app com a mesma identificação e instala de novo. Os dados do app no aparelho são apagados, e o log diz: “App reinstalado do zero (dados do app no aparelho apagados)”.
- Um app de outro ambiente, com outra identificação, convive no aparelho e não é tocado.
- Dois ambientes com a mesma identificação: o segundo substitui o primeiro, e o aviso diz qual foi substituído.
- App da loja, ou que não é de desenvolvimento, só é removido com a sua confirmação na janela. Sem ela, nada é apagado.

<!--mac-->
### Progresso e conexão do iPhone

- O aviso mostra o andamento do envio, como **Enviando o app ao iPhone… 42%**.
- Um envio parado pelo Wi-Fi é detectado em segundos, e o Runner tenta de novo uma vez. Se parar de novo, o aviso diz que a conexão sem fio está lenta.
- Se o iPhone também está ligado ao cabo, o Runner usa o cabo.
- A falha mostra uma única mensagem com a causa: aparelho bloqueado, Modo Desenvolvedor desligado, computador não confiável no aparelho, perfil de assinatura sem este iPhone, espaço insuficiente no aparelho ou conexão que caiu. O que fazer em cada caso está em [Executar no iPhone e simulador](iphone-e-simulator.md).
<!--/mac-->

### Instalações

Cada instalação aparece em **Sessões**, na mesma lista das sessões, com a tag **Instalação**, e numa linha com projeto (ou o nome do app), versão, código, ambiente, aparelho, estado e horário. Clique nela para abrir o detalhe, com os mesmos campos rotulados e a aba **Logs** com as etapas e a hora de cada uma; o erro de uma instalação que falhou aparece em destaque. Marque as encerradas e use **Excluir** (na lista ou no detalhe); a que está em andamento não pode ser excluída. A etapa anda sozinha (aguardando, preparando, gerando, instalando, validando) e termina em concluído, falhou ou cancelado; se o Runner for fechado no meio, fica como desconhecido. **Cancelar** vale até o app chegar ao aparelho; **Tentar de novo** repete o mesmo pedido. Ao começar uma instalação, o Runner abre o detalhe dela. Dois aparelhos instalam juntos; no mesmo aparelho, uma instalação espera a outra. Se o app instalar e depois fechar sozinho ao abrir, a instalação continua concluída, com o aviso. O Runner guarda as últimas 50 terminadas em `installs.json`, na pasta de dados; o canal `install.list` as devolve ([IPC](../../referencia/ipc.md)).

### Exemplo real

Você quer testar a tag `v1.4.0` da `loja-web` no celular de um colega, sem abrir sessão:

- Em **Nova sessão**, escolha `loja-web`, **Android** em **Plataforma**, **Instalar o app** com **De uma branch**, `v1.4.0` em **Branch ou tag** e `homologacao` em **Ambiente**.
- Escolha o celular em **Aparelho** e clique em **Instalar no aparelho**. Resultado esperado: o aviso mostra o andamento e, no fim, diz que o app foi instalado e que funciona sem o Runner.
- O Runner abre **Sessões** com a instalação aberta: acompanhe a etapa até **Concluído**.

## Se der errado

### “O aparelho recusou a instalação do app. Confira se ele está desbloqueado e conectado, veja os logs da sessão e tente de novo.”

Desbloqueie o aparelho, confira o cabo e instale de novo.

### “O aparelho não permitiu instalar pelo computador.”

1. Se o aparelho mostrar um pedido de instalação, aceite. Se ele foi cancelado, instale de novo.
2. Ligue **Instalar via USB** nas **Opções do desenvolvedor**, se o aparelho tiver essa opção.
3. Se o aparelho é gerenciado pela empresa, escolha o perfil **Pessoal** em **Instalar no perfil** ou peça a liberação à TI.

### “O Android não aprovou o app na verificação de segurança e não instalou.”

Desligue a verificação de apps por USB nas **Opções do desenvolvedor** e tente de novo. Se o aparelho é gerenciado pela empresa, peça a liberação à TI.

### O botão **Instalar no aparelho** está desabilitado

Falta aparelho disponível ou alguma verificação de **Nova sessão** está pendente. Resolva a pendência ([Resolver problemas](../problemas/problemas.md)).
