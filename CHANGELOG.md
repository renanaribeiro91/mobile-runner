# Novidades do Mobile Runner

## v0.1.130 — 2027-01-02

### Correções
- Espelhamento: o celular que sai da rede vai para Salvos uma vez só, sem ficar piscando entre as duas listas.

## v0.1.129 — 2027-01-02

### Correções
- Espelhamento: o celular que sai do alcance vai para Salvos em segundos, e o que volta aparece sem demora.
- Espelhamento: Procurar de novo mostra na hora os celulares que já estão ao alcance e termina em até 3 segundos.
- Android no Wi-Fi com VPN: o Runner percebe quando o celular sai da rede.

## v0.1.128 — 2027-01-01

### Novidades
- Espelhamento: um celular que você já espelhou fica em Salvos quando está fora de alcance e volta para a lista sozinho quando aparece, no cabo ou no Wi-Fi.

### Correções
- Espelhamento: celular fora da rede não aparece mais na lista com aviso de erro. A lista mostra só os que o computador vê agora.
- Espelhamento: quando o problema é do computador, como estar sem rede ou com a rede bloqueada, a página diz isso uma vez, e não em cada celular.

## v0.1.127 — 2027-01-01

### Correções
- Simulador com VPN: o app não fica mais em branco. O Runner faz o Simulador aceitar os certificados que o seu Mac já aceita; iPhone físico não muda.
- Runner fechado no meio de uma sessão: ao reabrir, ele encerra o servidor do app que tinha ficado rodando e libera a porta.
- Simulador: quando uma gravação interrompida fica presa, o aviso diz como resolver.

## v0.1.126 — 2026-12-31

### Correções
- Compilar o app: quando o computador, muito ocupado, interrompe um script do projeto no meio, o Runner repete o passo sozinho em vez de parar a sessão.
- iPhone: quando um script da compilação falha, a sessão mostra o que ele disse, e não só que a compilação falhou.

## v0.1.125 — 2026-12-31

### Correções
- Android com VPN: o app de teste agora abre e chama a internet mesmo quando a VPN troca o certificado dos servidores. Nada muda no seu projeto nem no aparelho.
- Fechar o Runner no meio do preparo não faz mais a sessão seguinte parar com “Outra operação do Runner está em andamento”.
- Android: o Runner não pergunta mais antes de trocar um app que ele mesmo instalou, e a sessão avisa quando está esperando a sua resposta na janela.
- Porta ocupada: o motivo da sessão diz qual programa ou sessão está usando a porta.
- Segurança: atualizadas duas bibliotecas internas, a que liga o Runner aos aparelhos e a que lê arquivos de configuração.

## v0.1.124 — 2026-12-31

### Correções
- Computador muito ocupado: a sessão não cai mais ao conferir a porta do servidor do app.
- Simulador: a gravação de vídeo volta a funcionar depois que o Runner fecha no meio de uma gravação.
- Simulador: quando outro programa já grava a tela, o Runner diz isso em vez de terminar sem vídeo.

## v0.1.123 — 2026-12-31

### Correções
- iPhone e Simulador com iOS novo: as requisições do app voltam a aparecer nos Logs.
- iPhone e Simulador com iOS novo: o endereço que a VPN bloqueia volta a abrir pelo Runner.
- Projetos: as variáveis que aparecem são as da versão do projeto, não as de um cadastro antigo.

## v0.1.122 — 2026-12-31

### Correções
- Android: limpar os dados não fecha mais o app que acabou de reabrir.
- Android: voltar ao app pelo ícone não abre mais uma segunda tela dele.
- iPhone e Simulador: console e rede voltam assim que o app reabre.
- Simulador: com o app da sessão fechado, o Runner não grava mais o console e a rede de outro app aberto.
- Projetos: app sem nenhuma dependência abre, em vez de parar ao preparar.
- Telas: a aba aberta continua marcada com o mouse em cima.
- Claude: o guia explica como trocar um projeto ligado durante a sessão.

## v0.1.121 — 2026-12-30

### Correções
- Android: em app com mais de uma página, console, rede e leitura da tela vêm da página que está à vista quando o Runner se liga ao app.
- Simulador: console e rede do app voltam a aparecer quando um serviço da Apple está aberto junto.
- Simulador: o toque direto na tela volta a funcionar com o Xcode 27.3.
- Simulador e iPhone: mensagens grandes, acima de 64 KB, chegam inteiras à página do app.
- Leitura da tela: o nome de um campo não traz mais as opções da lista nem o texto já escrito nele.

## v0.1.120 — 2026-12-29

### Correções
- Os testes do Runner não deixam mais pastas temporárias no computador: cada rodada apaga tudo o que criou, mesmo quando é interrompida.

## v0.1.119 — 2026-12-29

### Novidades
- Em Desenvolver, os projetos ligados também rodam da pasta em que você está, com a branch e as alterações dela; escolher branch fica em Testar uma branch.

### Correções
- Liberar espaço mostra o tamanho real: dependências iguais entre projetos ocupam o disco uma vez só e não são contadas de novo.
- A limpeza automática para assim que uma sessão começa e continua depois.
- Ajustes não mostra mais Atenção no firewall quando nada foi recusado.
- Testar uma branch sem aparelho conectado diz que falta o aparelho, em vez de prometer só gerar o app.
- Mensagens de conta Apple, emulador e iPhone levam ao botão certo no Runner; o Xcode só é citado quando a Apple exige.
- Nos logs, o iPhone registra as telas abertas, e a sessão diz por que gerou o app de novo.

## v0.1.118 — 2026-12-29

### Novidades
- Nova sessão e a página do projeto avisam antes de iniciar quando o projeto ainda não está pronto para o iOS 27, e dizem como resolver.
- O Runner avisa antes quando o aparelho escolhido é antigo demais para o app.
- Em Ajustes, a linha do Xcode diz quantos projetos ainda não estão prontos; os nomes abrem no clique.

### Correções
- No iPhone com iOS 27, a sessão não reaproveita mais o app guardado antes da adaptação, que fechava ao abrir.

## v0.1.117 — 2026-12-29

### Novidades
- Quando o projeto precisa de uma adaptação ao Xcode deste Mac, o log diz o que ele pede, o que o Mac tem e o que foi feito.
- O mesmo aviso diz como resolver de vez no projeto, se você quiser; a sessão roda sem isso.
- Projeto que só pode ser adaptado no próprio código é avisado antes de o app abrir.

## v0.1.116 — 2026-12-29

### Novidades
- Projeto compilado pelo Xcode 27: o Runner prepara a cópia da sessão para o app compilar e abrir no iOS 27. O seu projeto não muda.

### Correções
- App que fecha ao abrir no iPhone: a sessão mostra a causa que o próprio iPhone registrou.
- Conta Apple que já está no Xcode é reconhecida; o aviso só aparece quando não há conta.
- Android SDK que já funciona aparece como Pronto, sem pedir atualização.
- Versão nova de uma ferramenta aparece como opcional.
- Xcode atualizado com o Runner aberto é percebido em minutos, sem reabrir.

## v0.1.115 — 2026-12-29

### Correções
- Sessão: clique, arraste e Início já funcionam desde a primeira imagem do aparelho, com o app ainda sendo gerado.
- CocoaPods instala em segundos, com tudo o que usa: não depende mais do Ruby, da versão do macOS nem do Xcode.
- Quando o site do CocoaPods demora a responder, a sessão pede a lista de novo sozinha em vez de falhar.
- Com a chave desligada, o agente lê que falta a sua permissão, em vez de um erro técnico.

## v0.1.114 — 2026-12-29

### Correções
- Nova sessão e Instalar arquivo dizem por que os aparelhos não aparecem e levam a Ajustes, onde se resolve.
- Os aparelhos voltam a aparecer sozinhos depois de aceitar os termos do Xcode.
- Os avisos de andamento em Ajustes cabem em uma linha só.
- O iPhone aparece na lista logo depois de atualizar o Xcode, sem precisar conectar o cabo antes.

## v0.1.113 — 2026-12-29

### Novidades
- Os termos do Xcode são aceitos dentro do Runner: você lê, aceita e o Mac pede a senha, sem abrir o Xcode.
- Ajustes: em Instalar o que falta, você marca só o que quer instalar; o que é opcional começa desmarcado.

### Correções
- Atualizar o emulador Android agora troca a versão em uso e só diz que terminou depois de conferir; antes a versão antiga podia continuar na tela.
- Depois de atualizar o Xcode, CocoaPods e Simulador que já estavam no Mac não aparecem mais como "não encontrado".
- Git e CocoaPods parados pelos termos do Xcode agora dizem isso, em vez de oferecer uma instalação que daria erro.
- Downloads grandes em internet lenta não são mais interrompidos depois de 30 minutos.
- Instalar o CocoaPods resolve também quando o que já estava no Mac não funcionava.
- Uma ferramenta instalada que só demorou para abrir não é mais tratada como ausente.

## v0.1.112 — 2026-12-29

### Novidades
- Ajustes mostra a porcentagem do Xcode enquanto a App Store baixa, mesmo quando o download começou direto na loja.
- A conexão com o aparelho Android e o emulador têm cada um o seu botão Atualizar.

### Correções
- Em Ajustes, os botões não ficam mais trocando entre "Verificando…" e "Atualizar".
- Instalar ou atualizar uma ferramenta não desabilita mais os botões das outras; as que mexem no mesmo Android SDK esperam a vez.
- Uma ferramenta recém-atualizada não volta a ser oferecida, e sem internet a versão nova já encontrada continua na tela.

## v0.1.111 — 2026-12-29

### Novidades
- iPhone com iOS 27 ou mais novo: a tela aparece sozinha na sessão, com cabo ou no Wi-Fi, sem escolher nada no iPhone, e o seu clique vai direto.
- Ajustes mostra toda versão nova das ferramentas. Atualizar é opcional.
- Nova sessão: resumo mais limpo e os três modos em cartões mais diretos.

### Correções
- O seu clique no aparelho não espera mais o automatizador nem o abre: ele só abre com Agente pode tocar e digitar ligado.
- iPhone sem o serviço de tela do iOS 27: o seu clique vai pela página do app, sem automatizador.
- Ajustes detecta melhor o que já está instalado no computador.
- O endereço do app aparece como localhost na sessão.
- O Runner aparece com um nome limpo em Espelhar Tela, no iPhone.

## v0.1.110 — 2026-12-28

### Correções
- Aba Tokens removida: o Claude registra o gasto do pedido inteiro, então o número incluía o que não era do Runner.

## v0.1.109 — 2026-12-28

### Novidades
- Aba Tokens na sessão: o gasto do agente por ação, agente e skill, em tempo real, como o próprio Claude registra. Vale também atrás de proxy.
- O agente anexa um arquivo do seu computador na tela que o pede, no navegador, no Android e no iPhone.
- App que abre a galeria ou os arquivos: no emulador, no celular Android e no Simulador, o Runner deixa o arquivo lá para o agente escolher.
- Copiloto: antes de rodar um fluxo, levanta login, massa, anexo, permissão e código, e pergunta de uma vez o que faltar.

### Correções
- Copiloto: diante de uma barreira, tenta outro caminho e continua do mesmo ponto em vez de encerrar.
- Logs lidos pelo agente gastam menos tokens: os arquivos do app que carregaram bem vêm só contados.

## v0.1.108 — 2026-12-28

### Novidades
- Simulador: biometria aceita ou negada, limpar dados do app e tamanho da fonte agora funcionam em Aparelho e rede.
- iPhone: o agente abre um endereço no Safari.
- Copiloto: antes de corrigir ou reprovar, busca a regra de negócio onde a empresa a guarda e pergunta se não achar.
- Copiloto: confere se o servidor é o do ambiente pedido antes de enviar qualquer coisa.

### Correções
- O agente acha pelo nome um botão que está mais abaixo na página e o toca sem precisar rolar antes.
- Listas, caixas de seleção e chaves do Ionic recebem o toque em vez de serem dadas como cobertas.
- Item desativado numa tela do sistema não é mais tocado; um botão que se ativa logo depois do preenchimento é esperado.
- iPhone: o agente confere se o teclado cobre o elemento da página antes de tocar.
- Android: tocar depois de ler a tela inteira não relê a tela do sistema, que levava cerca de 2 segundos.
- Enquanto o app mostra que está processando, a espera do agente continua em vez de desistir em 10 segundos.
- Tela longa resumida mantém os botões principais, como Cancelar e Ok de um calendário.
- A busca no código responde com menos texto, sem repetir o nome longo do projeto em cada linha.
- iPhone e Android: com a página ampliada ou encolhida, o toque do agente acerta o botão pedido em vez de cair ao lado.
- Rolar até um texto procura a palavra inteira: "Pagar" não para mais em "Apagar conta".

## v0.1.107 — 2026-12-28

### Novidades
- O relatório das evidências abre com Aprovado, Reprovado ou Incompleto e uma tabela: passo, esperado, obtido, tempo e print de cada um.
- O agente confere cada passo numa chamada só: o Runner tira o print e já devolve os erros e as chamadas que falharam no caminho.
- As habilidades Validar e Executar spec sempre terminam com o relatório pronto para enviar.

### Correções
- Se aparece uma mensagem de erro no lugar do resultado, o agente para na hora e diz qual, em vez de seguir ou dizer que deu certo.
- O agente só toca no que foi pedido: "Pagar" nunca vira "Apagar conta", nem "aprovado" vale para "Reprovado".
- Um aviso que pede resposta encerra a espera em segundos, sem gastar o tempo todo.
- Os erros mostram ao agente só o código do seu app: as linhas de bibliotecas são contadas, não listadas.
- Espelhamento: os passos do iPhone sem cabo ficam em Ver o iPhone sem cabo, fechados até você querer.
- Espelhamento: se a busca por celulares falha, a tela diz o motivo e oferece Procurar de novo.

## v0.1.106 — 2026-12-28

### Novidades
- Simulador do iPhone na sessão: a tela aparece logo, sem "Preparando o toque", e responde enquanto você toca, arrasta e rola.
- Emulador Android no Mac desenha pela placa de vídeo quando o Runner o liga: rolagem e animações muito mais fluidas.
- Selecionar um elemento na tela para inspecionar acompanha o mouse sem espera.
- Rolar com a roda do mouse arrasta a tela na hora, e a primeira letra digitada aparece sem esperar as outras.
- Espelhamento e sessão do Android com menos atraso entre o toque e a imagem.
- iPhone sem cabo: os passos do Espelhar Tela aparecem direto, sem botão a mais, e a tela entra quando você escolhe este computador.

### Correções
- O aparelho escolhido em Nova sessão é sempre o que abre: um celular escolhido nunca mais vira um simulador.
- A imagem do iPhone no cabo e do Simulador não chega mais cortada em alguns quadros, e a tela parada mostra sempre a última imagem.
- Com o iPhone esperando o Espelhar Tela, ligar o cabo mostra a tela na hora, sem os passos por cima.
- Avisos da tela do aparelho aparecem sobre a imagem, sem mudar o tamanho dela.

## v0.1.105 — 2026-12-28

### Novidades
- iPhone sem cabo ao vivo, como numa TV: no iPhone, toque em Espelhar Tela e escolha Mobile Runner. Nada é instalado no celular.
- Um cartão ao lado da tela mostra os passos e some quando o vídeo entra, no Espelhamento e na sessão.

### Correções
- Vídeo do celular sem espera na janela: alguns aparelhos ficavam até dez imagens atrasados.
- A tela do iPhone sem cabo só diz Ao vivo quando é ao vivo de verdade.

## v0.1.104 — 2026-12-28

### Correções
- O Android no Wi-Fi aparece na lista também depois que o Runner se atualiza; antes, no Mac, ele ficava sem ouvir a rede.
- A tela do iPhone no Wi-Fi não recomeça mais do zero no meio de uma foto lenta.

## v0.1.103 — 2026-12-28

### Correções
- O Android no Wi-Fi não some mais da lista: quando o Mac deixa a procura do Runner sem resposta, o Runner percebe e recomeça sozinho.
- **Procurar de novo** faz uma procura completa e só termina quando ela acaba.
- A tela do Android no Wi-Fi responde muito mais rápido ao toque: o Wi-Fi do celular não dorme mais enquanto a tela dele está aberta.
- Quando a rede oscila, a imagem do Android perde só um pouco de qualidade e volta ao normal sozinha.

## v0.1.102 — 2026-12-28

### Novidades
- A tela do Android ao vivo ficou fluida e sem atraso, no Espelhamento e na sessão: do toque à imagem em cerca de um décimo de segundo.
- Minimizar, ir para outro programa ou trocar de aba não interrompe mais a imagem do celular: ela já está lá quando você volta.

### Correções
- Se a conexão com o Android cai, a última imagem continua na tela e o Runner reconecta sozinho em segundos, sem voltar para "Abrindo a tela".
- O Runner não trava mais por até 2 segundos enquanto procura celulares no Wi-Fi, no Mac.
- O Android em economia de energia volta a aparecer rápido na lista pelo Wi-Fi.
- Com iPhone e Android juntos no Wi-Fi, o iPhone parado deixa a rede livre para o Android.
- No Windows e no Linux, a ajuda do Espelhamento não mostra mais uma linha que só vale no Mac.

## v0.1.101 — 2026-12-28

### Novidades
- A tela do iPhone aparece sozinha pelo Wi-Fi, na sessão e no Espelhamento, sem precisar do app Espelhamento do iPhone (iOS 17 ou mais novo).
- Dois iPhones no Wi-Fi aparecem lado a lado, e o print da tela funciona sem cabo.

### Correções
- Ver a tela do celular não depende mais da chave de Agentes.
- Android no mesmo Wi-Fi conecta direto e mais rápido, e não aparece mais "sem conexão" por causa de um caminho antigo.
- Quando o computador bloqueia a rede local, o Runner diz isso e como liberar, no Mac, no Windows e no Linux.
- Com a VPN ligada, o Android entra na lista mais rápido, e reabrir a tela dele leva cerca de um segundo.

## v0.1.100 — 2026-12-28

### Novidades
- O passo a passo do vídeo mostra o conteúdo da resposta HTTP e do evento de analytics, não só o nome.
- Dependências já instaladas não esperam mais a instalação de outra sessão.
- A primeira compilação que baixa peças do Android já é reaproveitada na sessão seguinte.
- O código do Runner foi reorganizado por assunto, para as próximas melhorias chegarem com mais segurança.

### Correções
- Cabo que cai não derruba mais o Runner, e o vídeo que não terminou de copiar continua no celular.
- Parar uma sessão logo no começo, ou enquanto o iPhone ainda prepara o controle, termina sem erro e sem deixar sobras.
- Emulador em preparo não é mais desligado por outra sessão.
- Dois Runners abertos: fechar um não encerra mais o que o outro está usando.
- Fechar o terminal encerra a sessão que ele iniciou, e a sessão Android não fica mais presa ao sair.
- O espelhamento não mostra mais um celular que já foi retirado.
- Projetos ligados: a versão escolhida em um não passa mais para o outro.
- No Linux, as sobras de sessão são limpas. No Windows, os textos de Ajustes falam do sistema certo.

## v0.1.99 — 2026-12-24

### Novidades
- Ajustes e o início das sessões não esperam mais o terminal a cada abertura do Runner: a leitura fica guardada e se renova sozinha.
- Com o computador ocupado, o Runner usa a última leitura boa do terminal em vez de seguir sem ela.
- A página do projeto ficou mais simples: a aba Telas conhecidas saiu. O agente continua lembrando os caminhos e avisos do app; é só pedir a ele.

### Correções
- As mensagens dizem só o que o Runner viu: download que não terminou, recusa de acesso e certificado não reconhecido agora são avisos diferentes.
- Repositório que não respondeu, que recusou o acesso ou que só aceita redes autorizadas aparece cada um com o seu motivo.
- Servidor de dependências que responde com erro não aparece mais como falta de internet ou de VPN.
- iPhone que recusa a assinatura do app não é mais descrito como aparelho fora do perfil sem prova disso.
- Falta de espaço ao instalar o CocoaPods não aparece mais como bloqueio de rede.
- No Windows, uma regra de firewall que bloqueia o Runner é percebida mesmo quando outra permite.
- Ver o iPhone pelo app Espelhamento do iPhone: os textos agora explicam por que a tela dele fica bloqueada, sem instruções que se contradizem.

## v0.1.98 — 2026-12-23

### Novidades
- Ajustes confere o que cada projeto pede: a versão do Java, a do Xcode e a conta Apple, sempre com o nome do projeto.
- Computador novo: um botão instala tudo que falta, na ordem certa, no Mac, no Windows e no Linux, com o Android Studio junto.
- Xcode e conta Apple: o Runner abre o lugar certo e confere sozinho quando você volta.

### Correções
- Cada projeto usa o Java que ele pede; se faltar, o Runner instala sem mudar o dos outros.
- Xcode instalado e não selecionado funciona sem senha de administrador.
- Rede que cai no meio de um download grande não perde o que já baixou; bloqueio da empresa aparece como bloqueio.

## v0.1.97 — 2026-12-23

### Correções
- Tela do iPhone pelo Wi-Fi abre bem mais rápido quando a primeira abertura do controle não responde: ele é instalado de novo na hora.
- Parar uma sessão volta a limpar tudo que era dela e a avisar a janela na hora, em navegador, Android e iPhone.
- A tela do iPhone e do Simulador abre cerca de 1 segundo antes a partir da segunda vez.

## v0.1.96 — 2026-12-23

### Correções
- Android pelo Wi-Fi: o Runner volta a achar sozinho o celular já liberado, sem cabo, com a tela desbloqueada.
- Quando o Android não aparece, a tela e o agente avisam para desbloquear o celular antes de repetir os passos.

## v0.1.95 — 2026-12-23

### Correções
- Preparar um Android: um caminho só. Conecte o cabo uma vez, marque Sempre permitir, e o celular passa a funcionar também pelo Wi-Fi.

## v0.1.94 — 2026-12-23

### Correções
- Android: a tela abre também nos celulares que não gravam no tamanho cheio, como alguns Samsung, em vez de ficar em "Abrindo".
- Android pelo Wi-Fi com a VPN ligada: a conexão vai direto ao celular pela rede local, como já era no iPhone.
- Espelhamento: o automatizador do iPhone só abre com a chave de Agentes ligada; com cabo, a tela aparece sem ele.
- Preparar um Android: passos mais claros, na ordem, com o que muda no Samsung.

## v0.1.93 — 2026-12-23

### Correções
- Preparar um iPhone: os passos separam o uso com cabo e sem cabo e não misturam mais opções de automação com ver a tela.
- Agentes: a explicação do iPhone diz quando o Runner usa o app dele no aparelho, para tocar e para mostrar a tela sem cabo.

## v0.1.92 — 2026-12-23

### Novidades
- Android sem cabo: na primeira vez, digite no Runner o código de seis números que o celular mostra. Depois, ele aparece sozinho.
- Os passos para preparar Android e iPhone ficam na própria tela, e o Runner mostra só o que ainda falta fazer no Android.
- Peça ao agente "meu Android não aparece" e ele diz o que falta no celular e o próximo passo.

### Correções
- Android no Wi-Fi é encontrado mesmo depois de trocar de rede ou de ligar a VPN.
- Android: o mesmo celular no cabo e no Wi-Fi aparece uma vez só, também na página Agentes.
- Android: ao tirar o cabo, tela, toques e logs seguem pelo Wi-Fi sozinhos, quando a Depuração por Wi-Fi está ligada no celular.
- iPhone no Wi-Fi: a tela abre mais rápido, e sair do Espelhamento e voltar leva cerca de um segundo.
- Imagem parada não aparece mais como se fosse ao vivo: o Runner avisa que está abrindo e volta sozinho.

## v0.1.91 — 2026-12-23

### Correções
- iPhone pelo Wi-Fi: a tela abre em alguns segundos, no Espelhamento e na sessão, sem depender da chave do agente.
- Se o app do Runner for fechado no iPhone ou perder a permissão, a tela volta sozinha.
- Ligar ou tirar o cabo no meio troca o caminho da imagem sem perder o lugar.
- Enquanto a tela abre há uma mensagem só; outro texto aparece apenas quando você precisa fazer algo no iPhone.

## v0.1.90 — 2026-12-23

### Novidades
- Você sempre clica e digita na tela do Simulador, do iPhone, do Android e do navegador, com o agente ligado ou desligado
- Uma chave só, "Agente pode tocar e digitar", e ela fala só do agente; o automatizador do iPhone passa a ser assunto do Runner
- A tela do iPhone aparece sozinha no Wi-Fi, na sessão e no Espelhamento, inclusive com dois iPhones

### Correções
- Live Reload no iPhone e no Android: salvar uma mudança volta a recarregar o app sozinho, mesmo se o projeto aponta para localhost
- VPN que liga no meio da sessão, ou iPhone em outra rede: o app muda sozinho para o túnel do iPhone e continua
- Cabo ou Wi-Fi que cai ao instalar ou abrir o app não encerra mais a sessão: ela espera o aparelho e continua
- Cabo do Android que oscila rápido não deixa mais o app sem alcançar o computador
- A tela do aparelho nunca para de tentar voltar enquanto está aberta
- App que demora a abrir a primeira tela não é mais dado como falha no primeiro minuto

## v0.1.89 — 2026-12-23

### Novidades
- A tela do iPhone aparece sem automatizador: pelo cabo, direto e mais fluida; pelo Wi-Fi, pelo app da Apple
- Uma chave só, "Agente pode tocar e digitar", igual no navegador, no Android e no iPhone; desligada, o agente fica só na leitura
- Automatizador só para tocar no iPhone ou Simulador: abre quando o agente age ou quando você pede
- Dois iPhones no Wi-Fi: o segundo oferece ligar o cabo ou abrir o automatizador só nele

### Correções
- Celular que perde o cabo, a rede ou a VPN volta sozinho na sessão e no Espelhamento
- Celular bloqueado vira aviso: desbloqueie e o Runner continua sozinho, sem erro e sem começar de novo
- Live Reload no iPhone usa a rede local e não abre mais o automatizador sem necessidade
- Aviso de atualização não quebra mais ao abrir as novidades
- Os logs abrem sempre na última linha, mesmo com o mouse parado sobre a lista

## v0.1.88 — 2026-12-23

### Novidades
- Espelhamento do iPhone mais fluido, com imagens bem mais leves para o Wi-Fi
- Chave do automatizador do iPhone também no Espelhamento, separada da geral e da sessão

### Correções
- Espelhamento do iPhone abre pelo Wi-Fi com a VPN ligada
- Celular que some por instantes volta sozinho no Espelhamento, e Tentar de novo sempre procura o aparelho outra vez
- Imagem parada não aparece mais como se estivesse ao vivo no iPhone
- Os textos do Espelhamento explicam como ligar por cabo e por Wi-Fi

## v0.1.87 — 2026-12-23

### Novidades
- Telas conhecidas: o agente salva o caminho até uma tela do seu app e volta direto nela quando você pede, como "vai para Meus favoritos".
- Avisos do app, como "Novidades da versão", podem fechar sozinhos enquanto o agente trabalha. Você escolhe quais, em Projetos.
- Evidências prontas para o ticket: o texto para colar, o que anexar e o que não deve sair do time.
- O agente segue o código da tela até a chamada e o servidor, e pergunta a pasta quando não tem o código do servidor.
- Ajuda com guias menores: o que pedir ao Claude, receitas prontas, propriedades do arquivo e telas conhecidas.

### Correções
- Achar o caminho no código ficou mais rápido em projetos grandes e agora mostra o endereço das chamadas.
- A leitura da tela não mistura mais a página que ficou por baixo de outra.
- Troca de rede no meio da sessão: o app volta com o mesmo endereço, sem atropelar outra ação no aparelho.
- Linhas repetidas nos Logs mostram a contagem também na janela pequena.
- Apagar uma sessão com arquivo preso responde em segundos.
- As senhas guardadas no Mac têm uma proteção a mais: nunca passam pela linha de comando.

## v0.1.86 — 2026-12-23

### Novidades
- O agente faz vários passos na tela numa chamada só, como um login inteiro, e conta onde parou, por quê e quanto cada passo demorou.
- O agente diz o que entrou e saiu da tela a cada toque, e escolhe entre botões iguais pelo que está perto ou dentro de quê.
- Ao abrir o app, o agente já devolve a primeira tela lida, e diz se cada parte do código é local ou publicada, com branch e commit.
- Aviso nos Logs quando o celular está com menos de 30% de bateria e fora do carregador.

### Correções
- Espelhamento com visual novo: celulares maiores e juntos, nome sempre inteiro, e a tela avisa enquanto procura os aparelhos.
- Todas as telas revistas em janela grande e pequena: nada cortado, espremido, um por cima do outro ou fora da janela.
- iPhone e celulares pela rede local abrem o app mais rápido: os arquivos vão compactados até o aparelho.
- A aba Rede mostra legível a resposta que o servidor do projeto já manda compactada.
- Tocar e esperar no iPhone usa menos leituras da tela, e "a tela não mudou" só é dito depois de uma segunda olhada.
- Espera que estoura o tempo diz o título, o diálogo aberto, o nome mais parecido e o que não para de mexer.
- Avisos do Xcode não aparecem mais como erro nos Logs: só o que falhou de verdade fica em vermelho.
- Rodar de novo logo depois de parar espera a porta ser solta, em vez de falhar com porta ocupada.
- iPhone que não responde por causa da VPN: a mensagem diz isso e o que fazer.
- Perguntar ao agente quais branches existem não é mais lido como nome de branch.

## v0.1.85 — 2026-12-23

### Novidades
- Espelhamento: até dois celulares de verdade lado a lado, por cabo ou Wi-Fi, sem projeto nem sessão, com Capturar, Gravar e Apresentar.
- Salvar passo a passo: junto do vídeo sai um arquivo com cada toque, o minuto, as chamadas e os erros, pronto para o ticket.
- A evidência da sessão inclui também as capturas e os vídeos que você fez pela janela.
- O agente acha uma tela ou um texto no código do projeto, e dos projetos ligados, em uma chamada.
- As habilidades do Copiloto leem um card ou roteiro em arquivo e respondem sempre no mesmo formato.
- Ajuda com tópicos, índice sempre à vista, exemplos por tipo de projeto e retornos de exemplo.
- O agente abre o Runner fechado também no Windows e no Linux.

### Correções
- O agente espera a tela que ainda está abrindo antes de dizer que não achou o botão.
- Toque, digitação e rolagem do agente só respondem sucesso quando confirmados, e uma notificação por cima não atrapalha mais.
- O agente lê campos e botões de páginas Ionic, e a leitura no meio da troca de página não mistura duas telas.
- O automatizador sai do iPhone e do Simulador quando ninguém mais o usa, e na hora ao desligar a chave.
- A sessão abre mais rápido: o servidor do app começa enquanto o aparelho liga.
- Com o teclado aberto e ao trocar de tela, o agente relê menos e responde mais rápido.
- Um erro inesperado não derruba mais as sessões abertas, e parar sempre encerra os processos.
- Trocar de branch durante o Live Reload não leva arquivo da outra branch para a sessão.
- Tamanho de tela do navegador: orientação certa, Ajustar acompanha a janela e os números cabem no campo.
- Porta ocupada diz por qual programa e oferece encerrar também no Windows e no Linux.
- A sessão e os Logs se ajustam a janelas estreitas, sem coluna vazia nem linha quebrada.
- Emulador com espaços na configuração não some mais da lista.
- Toda mensagem de erro diz o motivo e o que fazer.
- Parar uma sessão encerra o servidor do projeto mesmo com o computador muito carregado; antes ele podia ficar aberto.

## v0.1.84 — 2026-12-22

### Novidades
- iPhone de verdade alcança o computador pelo túnel do agente do aparelho, pelo cabo ou Wi-Fi, com ou sem VPN (inclusive GlobalProtect).
- Ligar ou desligar a VPN no meio da sessão não trava mais: o Runner refaz rota, pontes dos projetos ligados e o app sozinho, e diz no log o que fez.
- O DNS do emulador acompanha os servidores de DNS atuais depois da troca de rede.

### Correções
- O app do iPhone não fica mais preso na tela de abertura com a VPN ligada no Mac: a rede local desviada para o túnel é detectada de verdade.
- App reaberto sem passar pelo link da sessão não é mais recusado; requisição recusada aparece na lista de rede com o motivo.
- A página do app nunca vem do cache do aparelho, e resposta em partes não quebra mais ao receber o observador.
- "App fechado" falso depois de reinstalar o app limpo no iPhone de verdade.

## v0.1.83 — 2026-12-22

### Novidades
- Aba Agentes refeita em passos: conectar o Claude Code, Copiloto, acessos e controle do aparelho, cada um com estado e o que fazer.
- O Copiloto mostra o agente e as 7 habilidades que instala, cada uma com o que faz.
- Acessos do Mac e de cada celular aparecem sempre, como Liberado ou Falta liberar, com onde se faz e o passo a passo.
- Na sessão, a linha Agente nesta sessão mostra quando o agente está agindo ali.
- A chave do controle mostra Automático, Ligado ou Desligado, com o que cada um faz no navegador, no Android e no iPhone.

### Correções
- Em uso pelo agente só aparece quando o agente está de fato usando o Runner, não a cada resposta do Claude.
- O Voltar no iPhone não liga mais o automatizador com o controle desligado.
- Mensagens de erro sem comandos de terminal e sem afirmações que não valem mais.
- A aba Agentes não diz mais que está tudo pronto quando não conseguiu conferir os acessos.

## v0.1.82 — 2026-12-22

### Correções
- "Controle pelo agente" liga e desliga o controle no aparelho: desligado, nada do Runner roda no iPhone nem no Simulador; no Android seu toque funciona sempre.
- Com o controle desligado, o Simulador fica só para ver na sessão e o iPhone é usado no próprio aparelho, sem espelhamento.
- O print pedido pelo agente no iPhone usa o controle, sem o Espelhamento que travava o aparelho.
- No iPhone, enquanto o controle prepara, a sessão diz que está preparando em vez de espelhar.
- Aba Agentes só com o que falta liberar em cada aparelho conectado; aparelho pronto aparece como "Pronto para o agente".
- "Em uso pelo agente agora" só aparece quando o agente está agindo.
- Saíram da aba a equipe de assinatura, avisos de aparelho vazio e itens que o aparelho não informa.

## v0.1.81 — 2026-12-21

### Novidades
- O app é assinado com uma identidade fixa deste Mac: permissões como Gravação de Tela e Rede Local continuam valendo depois de cada atualização.

### Correções
- Seu toque na tela da sessão é sempre rápido e não depende do agente: o Runner prepara o toque ao abrir a tela, no Android e no iPhone.
- No iPhone e no Simulador, a tela da sessão já abre tocável; enquanto o toque prepara, aparece "Preparando o toque…" e o toque é entregue.
- A chave do agente vale só para o agente: desligá-la não derruba o controle que você está usando.
- Aba Agentes em quatro seções claras, só com os ajustes que o Runner usa em cada aparelho e textos verdadeiros por plataforma.

## v0.1.80 — 2026-12-21

### Correções
- Aba Agentes organizada por onde se faz cada ajuste: neste Mac e em cada aparelho conectado, com o nome dele.
- Cada item diz para que serve, mostra o estado real e só traz o caminho exato nos Ajustes quando falta liberar.
- Ver a tela do iPhone sem o controle aparece como opcional, no Mac, com o nome atual do ajuste e o que o Espelhamento do iPhone exige.
- O que o Runner não conseguiu conferir aparece como "Não conferido", nunca como falha.

## v0.1.79 — 2026-12-21

### Novidades
- Controle pelo agente: chave na sessão para ligar e desligar com o app rodando; a sessão nasce sem o controle e ele liga sozinho na primeira ação do agente.
- Aba Agentes: chave "Controle pelo agente em todas as sessões" e o caminho exato nos Ajustes para liberar o que falta em cada aparelho.
- A tela do Simulador aparece sem o controle; no iPhone físico, pelo Espelhamento do iPhone.
- Alertas do sistema (permissões, rastreamento) aparecem na leitura da tela e o agente toca nos botões deles, no Android e no iPhone.
- Nova skill operar no Copiloto: iniciar ou entrar na sessão, navegar e tocar a partir de pedidos informais.
- Erros e requisições apontam o arquivo e a linha do código do app; o inspetor diz o componente do elemento.
- Salvar logs e o pacote de evidências saem em Markdown com o mesmo cabeçalho e seções do Runner.
- Logs mostram o rastro do agente: reencontros, reconexões, desbloqueio, alertas tocados e o início da sessão.

### Correções
- Elemento que mudou ou sumiu é reencontrado na tela atual; sem candidato, o agente recebe a lista do que está na tela, sem erro.
- O agente não diz mais que a tela mudou quando não conseguiu confirmar.
- Controle que cai reconecta sozinho, sem repetir toques; aparelho bloqueado é dito como tal, com a ação exata.
- Iniciar pelo agente diz modo, branch, variante e aparelho, e pergunta a branch com as reais quando falta.
- Perguntas do Runner chegam como texto com opções numeradas, sem o formulário com "(not set)".
- O print da sessão sai em qualquer aparelho, sem ligar o controle.
- Os textos dizem "agente" em todo o produto.

## v0.1.78 — 2026-12-21

### Correções
- Digitar e limpar campos ficaram mais rápidos: o Runner não lê mais a tela inteira antes e depois de digitar ou limpar.
- Tocar pelo nome do elemento faz uma leitura da tela a menos.
- Esperar a tela confere logo e só espaça enquanto nada muda.
- A pilha dos logs começa no código do app; as linhas comuns mostram a origem e os erros, a pilha inteira.

## v0.1.77 — 2026-12-21

### Correções
- No iPhone, tocar, digitar e ler a tela não trava mais por minutos quando a rede oscila: a conexão volta sozinha em segundos, com cabo ou Wi-Fi.
- Esperar a tela respeita o tempo pedido mesmo quando uma leitura demora.

## v0.1.76 — 2026-12-21

### Correções
- Logs: objetos que o app registra como texto no console abrem formatados, como árvore, e copiam indentados.

## v0.1.75 — 2026-12-21

### Correções
- Tela do aparelho: o iPhone aparece pelo cabo ou Wi-Fi sem a permissão de Rede Local, dentro ou fora da VPN.

## v0.1.74 — 2026-12-19

### Correções
- Logs: rolar a lista não trava mais o Runner com linhas longas (JSON, tokens); a rolagem fica fluida mesmo em sessões paradas.

## v0.1.73 — 2026-12-19

### Correções
- Logs: subir para ler e voltar ao fim não trava mais; a lista volta a seguir as linhas novas, sem tela vazia.
- Logs: chamadas de API feitas pelo plugin de HTTP nativo do Cordova (advanced-http) agora aparecem na Rede.
- Logs: as linhas "native" e "result" das chamadas de plugin do Capacitor ficam ocultas até marcar App; erros sempre aparecem.
- Logs: escolher uma origem não abre mais todos os grupos à força.

## v0.1.72 — 2026-12-19

### Correções
- Logs: o histórico inteiro sempre aparece, com scroll, mesmo com o mouse na lista ou o detalhe aberto.
- Logs: linhas novas entram em tempo real, também com o detalhe aberto; lendo, a lista não anda sozinha e nada some do topo.
- Logs: o log do sistema do aparelho fica fora da lista por padrão (erros sempre aparecem); vai junto ao salvar.
- Logs: requisições buscadas pelo Runner aparecem com o endereço que o app pediu.
- Resposta grande no detalhe volta a abrir rápido; cabeçalho dos logs cabe em janela estreita.

## v0.1.71 — 2026-12-19

### Correções
- Simulador do iPhone com VPN: o app abre de novo depois de buscar o endereço público, sem travar no splash.
- O Runner lembra os endereços desviados e já os busca desde a abertura do app nas próximas sessões.

## v0.1.70 — 2026-12-19

### Correções
- Simulador do iPhone com VPN: endereço público que a DNS da VPN diz não existir agora carrega, sem senha e sem mudar nada no Mac ou no app.

## v0.1.69 — 2026-12-19

### Novidades
- Armazenamento: localStorage e sessionStorage agora aceitam adicionar, editar (com o valor inteiro) e apagar chaves, pela tela e pelo Claude.
- Inspetor: a seta de Elementos escolhe o elemento na tela do aparelho, com contorno ao passar o mouse, como no Chrome.
- Store: "O que mudou" também alterna entre Formatado e Original.

### Correções
- Com VPN que bloqueia DNS pública, o app achava endereços públicos de novo no navegador e no emulador (consulta por HTTPS).
- Detalhe dos logs ocupa o painel inteiro, sem caixas de rolagem que escondiam parte da resposta.
- Cabeçalho do aparelho numa linha só, sem repetir a versão do sistema.
- Dados do app: Limpar dados e Desinstalar em linhas separadas, cada uma dizendo o que faz.

## v0.1.68 — 2026-12-19

### Correções
- O detalhe do log usa a altura do painel: respostas grandes aparecem inteiras até o fim, com rolagem só quando passam disso.
- Um só botão Copiar no detalhe da requisição, com todas as opções; o cURL já sai no formato do seu sistema (Windows ou Mac/Linux).
- O Store mostra o estado Formatado ou Original, como na requisição.

## v0.1.67 — 2026-12-18

### Novidades
- Detalhe dos logs num painel ao lado, sem cobrir a lista: setas e Esc navegam, largura ajustável.
- Corpo de rede e valores do console formatados como no DevTools (JSON, XML, formulário, base64), com Formatado/Original.
- Copiar cURL, e no menu Copiar como: fetch, cURL do Windows, URL, resposta, requisição e resposta.
- "Mostrar só isso" e "Esconder isso" em qualquer campo viram filtros removíveis.
- Grupos do console aparecem como no Chrome, com as cores do app e sem linhas vazias.

### Correções
- Logs abrem na hora (antes levavam até 2 segundos) e a lista não pula sob o mouse com logs correndo.
- O espelho do aparelho roda fora da tela principal: clique responde na hora mesmo com logs em rajada.
- Ao voltar de outra janela, a tela do aparelho se atualiza em menos de meio segundo, sem rajada de leituras.
- Inspecionar destaca o elemento sob o mouse no Android e volta a selecionar no iPhone.
- O Store encontra o NgRx em apps de produção sem mudar o app.
- Parar um app com projeto ligado pergunta se para o projeto também, já marcado quando só ele o usa.
- Espelho do iPhone mais leve: a imagem vem no tamanho exibido.

## v0.1.66 — 2026-12-18

### Novidades
- Projetos ligados num seletor compacto, uma linha por projeto, com o resumo de quantos estão no seu código.
- Capturar e Gravar viram ícones na barra de baixo do aparelho e do navegador, com dica ao passar o mouse.
- O Store mostra apps com NgRx sem o app precisar ligar o Redux DevTools.
- Logs com Origem e Nível separados, contagens que respeitam o filtro e resumo do que está na tela.

### Correções
- Login que cifra a senha volta a funcionar no emulador Android: todo Android abre o app pelo endereço local, com ou sem VPN.
- No iPhone físico, se o app exige endereço seguro, o Runner passa sozinho para o app empacotado e lembra disso.
- Parar um projeto que outro app usa diz quem usa e deixa escolher o que parar junto; o app segue com o publicado.
- O app de Desenvolver ou Testar uma branch sai do aparelho ao parar ou quando a sessão falha.
- Gravar com a tela parada gera vídeo; gravação sem imagens explica o que fazer.
- Os filtros e o topo dos logs não somem mais quando o app recarrega.
- Quando o aparelho recusa o certificado do servidor numa conexão nativa, o log explica a causa.

## v0.1.65 — 2026-12-18

### Correções
- Tela do iPhone pelo Wi-Fi: a conexão sai do próprio app, que é o que o macOS libera em Rede Local, e a tela aparece assim que o app abre.
- O app declara o uso de Rede Local: na primeira vez o macOS pede com uma frase clara, e a permissão fica no app que aparece nos Ajustes.

## v0.1.64 — 2026-12-18

### Correções
- Tela do iPhone pelo Wi-Fi, com ou sem VPN: o Runner conecta no endereço que o próprio aparelho anuncia e a tela abre em segundos.
- O controle da tela que fecha sozinho reabre na hora; o log diz quando a tela ficou pronta ou por que não abriu, sem mensagens enganosas.
- Etapas longas do build dizem o que estão fazendo, com a porcentagem dos downloads; falhas que o Runner corrige aparecem como tratadas.

## v0.1.63 — 2026-12-18

### Correções
- Projeto ligado numa versão que não oferece o que o app usa: a linha avisa na hora e Iniciar fica desativado até trocar a versão ou desligar.
- O plano diz qual projeto e qual versão não servem e por quê, em vez de uma mensagem genérica.

## v0.1.62 — 2026-12-18

### Correções
- Disco cheio durante a instalação das dependências agora mostra a causa clara e a instalação para na hora, em vez de falhar minutos depois.
- A limpeza automática tira instalações interrompidas e registros de falha antigos; as dependências que aceleram a próxima execução continuam guardadas.

## v0.1.61 — 2026-12-18

### Novidades
- Aparelho aberto fora do Runner: "Fechar a janela" no Simulador e "Trazer de volta para o Runner" no emulador, sem parar a sessão.
- "Ligar o aparelho de novo" quando o emulador ou o Simulador desliga: religa e reabre o app sem parar a sessão.
- "Começar do zero": apaga o app do aparelho, instala o build da sessão e abre sem login.
- Editar CSS no inspetor como no Chrome também no iPhone e no Simulador, inclusive regras em @media, seletor e regra nova.
- Desempenho e cookies de login no inspetor do iPhone e do Simulador; cada aba diz antes o que o modo não tem.

### Correções
- O controle do iPhone tenta de novo sozinho quando o serviço do sistema cai, e a mensagem diz o que de fato aconteceu.
- Quando o aparelho volta, o controle, a tela e a ligação com o computador se refazem sozinhos; só um aviso aparece.
- A sessão abre mais rápido: aparelho e servidor sobem em paralelo, o app não é reinstalado à toa e a tela em branco é conferida depois.
- A sessão não mostra mais a imagem da primeira tela.
- Runner mais leve: nada é consultado com a janela escondida e a tela do aparelho mostra sempre o quadro mais novo.

## v0.1.60 — 2026-12-17

### Correções
- Projeto ligado por branch volta a preparar em segundos: o Runner reaproveita o que o seu checkout já tem e baixa só o novo.

## v0.1.59 — 2026-12-17

### Correções
- Projetos ligados começam junto com a sessão e aparecem em Sessões na hora, sem esperar o app preparar o código.
- Voltar para a janela ou tocar em Reconectar mostra a tela do aparelho de novo, sem o erro de argumentos inválidos.

## v0.1.58 — 2026-12-17

### Correções
- O Claude passa a usar a versão nova do Runner assim que ela é instalada, sem recarregar a conversa.
- Projetos ligados na sessão ficam em um bloco só, com uma linha por projeto e a escolha entre o seu código e o publicado.
- O aviso de projeto ligado que continua rodando mostra o botão Parar separado do texto.

## v0.1.57 — 2026-12-17

### Novidades
- Projetos ligados sobem juntos: o app espera só o mais lento, e cada um aparece em Sessões na hora.

### Correções
- Versão com o package.json de outro projeto diz os dois nomes, o da branch e o da pasta cadastrada.
- O tempo de cada etapa no log não mostra mais duração falsa enquanto os projetos ligados sobem.

## v0.1.56 — 2026-12-17

### Novidades
- No Desenvolver, um pacote local fora da pasta do projeto (pasta ou .tgz) é instalado como no npm da sua máquina; trocar o arquivo reinstala.

### Correções
- Dependência que aponta para fora do projeto diz qual pacote e qual caminho, em vez de uma mensagem genérica.
- O plano mostra a causa exata dos erros de caminho e de arquivo do projeto.

## v0.1.55 — 2026-12-17

### Novidades
- Ler a tela ficou muito mais rápido no iPhone e no Android: a parte nativa só é relida quando algo muda por cima (teclado, alerta).
- O controle do iPhone é reaproveitado entre sessões no mesmo aparelho: a segunda sessão já começa com o toque pronto.
- Seu toque e sua digitação na tela do Runner não esperam mais o trabalho do agente.

### Correções
- O aviso do controle do iPhone diz a verdade: só falha por silêncio real e diz se o agente abriu mas o Mac não o alcança pela rede.
- O aparelho mostra a conexão de agora (USB ou Wi-Fi), também depois de trocar no meio da sessão.
- Aba Agentes: o Copiloto aparece com o estado certo no perfil do Claude que você usa, e a aba carrega tudo junto.
- O que liberar mostra o caminho completo de cada ajuste no iPhone, no Android e no computador.
- Uma mensagem de log que o aparelho não consegue exibir não quebra mais o app; o motivo fica nos logs.
- Armazenamento e Desempenho não mostram mais "app parou" com o app aberto.

## v0.1.54 — 2026-12-17

### Novidades
- Projeto ligado que não sobe não derruba mais o app: ele segue com o publicado, mostra o motivo e volta para o seu código depois.
- O token do npm fica sempre em Ajustes, para trocar quando mudar.

### Correções
- Falhas mostram a causa exata dita pela ferramenta (npm, build, simulador, adb), na sessão e nos logs.
- A instalação das dependências segue o .npmrc do próprio projeto, como a esteira; sem .npmrc, vale o padrão do npm.
- Certificado da empresa: o Runner só diz qual falta ou venceu, e só para servidores que os projetos usam.
- O token salvo em Ajustes passa a ser reconhecido na verificação.

## v0.1.53 — 2026-12-16

### Novidades
- Print da sessão no navegador: session_capture salva a tela da web como nas outras plataformas.
- Capturar e Gravar na sessão de navegador, na barra de endereço; o Claude grava com session_record_start e session_record_stop.
- Guia do Claude mostra como chamar o agente e as skills do Copiloto, com um exemplo real da resposta de cada uma.

### Correções
- O Claude só diz que o app está pronto quando ele abriu; se a conferência falhar, diz o motivo.
- Projetos, plataformas e ambientes vêm do .mobile-runner.json da pasta, igual à execução: nada oferecido que não roda.
- Quando o código escolhido não pode ser lido, o plano não acusa ambiente, script ou porta por engano.
- Sessão removida enquanto a lista é lida não derruba mais a resposta nem vira "sessão informada".
- Copiloto aceita prova de print, confere de verdade a prova do Store e guarda o plano pela raiz do projeto.
- Régua do Copiloto não barra resposta honesta ("ainda não está pronto", "não verificado").
- Runner lento não é mais tratado como fechado, e o Copiloto abre o Runner sozinho antes de pedir ajuda.
- Pedidos informais vão para a ferramenta certa: "o app está pronto?", "quanto tempo levou", id de requisição na frase.
- Pasta de evidências mostra o nome do projeto, a branch e "em andamento" quando a sessão ainda roda.
- Uma instância de teste do Runner não troca mais a ligação do Claude de nenhum perfil.

## v0.1.52 — 2026-12-16

### Correções
- Runner Copiloto liga em cada perfil do Claude, também quando os perfis dividem a mesma pasta de plugins.

## v0.1.51 — 2026-12-16

### Correções
- Runner Copiloto funciona quando a pasta de plugins do Claude é um atalho (symlink).

## v0.1.50 — 2026-12-16

### Novidades
- Runner Copiloto na aba Agentes: agente opcional do Claude que investiga, testa e corrige, e só diz pronto com prova do Runner.

### Correções
- MCP entende o pedido de primeira: palavras como "sessão" não atrapalham o nome do projeto e a plataforma pedida desempata nomes parecidos.
- Quando o MCP precisa perguntar, mostra uma pergunta curta com as opções pelo nome, sem códigos.
- Filtros dos logs não piscam mais com muitos eventos chegando.
- Toque do MCP acerta botões dentro de componentes com shadow DOM e espera um overlay passageiro sumir antes de desistir; a falha diz o motivo.
- MCP entende pedidos informais em todas as ferramentas: erro de digitação no nome, sessão que já terminou, aparelho dito só pelo nome e ambiente único.

## v0.1.49 — 2026-12-16

### Correções
- Todo emulador Android da sessão sai com internet, também atrás de VPN ou proxy; se ficar sem rede, a sessão avisa a causa.
- Store e Armazenamento mostram os dados como o console: objetos recolhíveis, JSON de texto aberto e cores nos dois temas.

## v0.1.48 — 2026-12-16

### Correções
- Quando o app fecha logo depois de abrir, a sessão mostra a causa exata registrada pelo aparelho (Android e Simulador iOS).
- No modo Instalar, o aviso de que o app abriu e fechou também traz a causa.

## v0.1.47 — 2026-12-16

### Correções
- O inspetor funciona também em apps que têm o próprio carregador de módulos.
- Novo aparelho: a lista mostra só o que é da plataforma escolhida, e o Runner não mexe na outra.
- O status do app no iPhone ficou mais leve e rápido.
- O controle do aparelho, no iPhone e no Android, já é preparado durante a instalação do app.
- Reconectar tenta de novo na hora, sem esperar.
- No iPhone por Wi-Fi, o espelho da tela faz menos consultas de rede e o controle não fica preso esperando o aparelho.
- A tela não avisa "controle não ficou pronto" enquanto o iPhone ainda está abrindo: mostra preparando e, se falhar, a causa.
- Ao fechar o Runner, nada que ele abriu fica rodando: agente do iPhone, compilador do Android e emulador que ele ligou.
- Logs do app formatados como no Chrome: cada valor separado, objetos recolhíveis, JSON de texto aberto e cores legíveis nos dois temas.
- Salvar logs e o MCP mostram os objetos do console em várias linhas, com o JSON já aberto.

## v0.1.46 — 2026-12-16

### Correções
- No iPhone de verdade, o Runner usa sozinho a equipe de assinatura certa do seu Mac, pelo perfil que cobre o app, como o Xcode.
- Falhas de assinatura, de build e de instalação dizem a causa real e o que fazer, sem mensagem genérica.
- O projeto nativo da sua pasta, fora do Git, é usado também em Testar branch e Instalar, como no Xcode e no Android Studio.
- Nova sessão: andamento e mensagens ficam fora do Resumo, e a falha antiga some quando você muda a escolha.
- Abrir Ajustes não aparece mais em erros que o Ajustes não resolve.
- Variáveis: fica claro que cada valor chega aos scripts como variável de ambiente, e a importação mostra um aviso curto.

## v0.1.45 — 2026-12-16

### Correções
- Store, Armazenamento e Elementos no celular se reconectam sozinhos quando o app fecha e abre de novo, sem ficar esperando.
- As abas do inspetor explicam o problema em linguagem simples, sem códigos internos.
- O botão Abrir só aparece em sessão de navegador do app principal, onde ele abre o app de verdade.
- Capturar e Salvar logs não são mais barrados pelo aviso de espaço do vídeo; só falham se o arquivo não couber.
- Botões sozinhos num grupo não ficam mais esticados na tela.
- O Runner ocupa menos disco: arquivos iguais entre projetos são guardados uma vez e apps antigos já gerados são limpos sozinhos.

## v0.1.44 — 2026-12-15

### Correções
- No iPhone, arrastar no espelho segue o caminho e a velocidade da sua mão; subir pela borda de baixo leva à tela de início.
- Toques, rolagem e voltar no iPhone respondem mais rápido.
- Os logs não se enchem mais de "send gesture actions", e o texto das linhas pode ser selecionado e copiado.
- O Live Reload mostra "conectado" enquanto o app está em uso, sem o falso "ocioso".
- A aba Elementos não fica mais presa esperando a página responder.
- Layout da aba Armazenamento corrigido, no tema claro e no escuro.
- Store e Desempenho não ficam mais carregando para sempre: dizem o motivo e oferecem tentar de novo.
- Em pé/Deitado saiu do painel Ambiente, porque não funcionava em todos os aparelhos.

## v0.1.43 — 2026-12-15

### Correções
- App no Simulador do iPhone volta a abrir: o Runner assina o app como o Xcode, e Firebase, login seguro e biometria funcionam.
- O aparelho escolhido em Nova sessão é sempre respeitado; se ele sumir, a sessão avisa em vez de usar outro.
- Preparar as variáveis ficou bem mais rápido.
- O build usa proxy, certificado corporativo e keystore como no seu terminal.
- No Android, sem escolha de perfil, o app vai para o perfil pessoal, como no Android Studio.
- A sessão não cai mais por não conseguir confirmar a porta com o servidor no ar.
- O app instalado é sempre o da variante escolhida.
- Logs mais limpos e claros: linguagem simples, sem códigos internos, e o log do sistema separado do log do app.
- Arquivos gerados pelos scripts do projeto não aparecem mais como alteração sua no Live Reload.

## v0.1.42 — 2026-12-15

### Correções
- iPhone físico assina com o perfil certo do app, e o Xcode cria o perfil quando falta.
- Uma falha de assinatura mostra uma só mensagem, com a causa real.

## v0.1.41 — 2026-12-15

### Novidades
- O Claude entende pedidos em linguagem natural em qualquer ferramenta e pergunta com opções quando há dúvida.
- O Claude pode liberar espaço, excluir sessões, liberar portas, cadastrar projetos, editar a configuração e atualizar o Runner, com sua aprovação.
- A instalação no aparelho é sempre limpa; apps de ambientes diferentes convivem e app da loja pede confirmação.
- Instalação no iPhone e no Android mostra o progresso, percebe travamento em segundos e diz a causa real.
- Logs de build organizados e legíveis no iPhone e no Android, com o log original completo salvo na sessão.
- Requisições do service worker aparecem uma vez, marcadas, e repetições viram uma linha com contagem.
- Quando o app fica em loop na abertura, a sessão diz a causa provável.

### Correções
- O build Android usa o ambiente e os arquivos locais da sua máquina, como no terminal.
- Variável sem valor no Runner não sobrescreve a do projeto e não aparece como vazia.
- Versões do projeto usam o mesmo login do Git do seu terminal.
- Android SDK sem as ferramentas de linha de comando aparece como Atualizar, sem bloquear.
- Falha de build mostra a causa real do Gradle ou do Xcode.
- Perfil de trabalho do Android sem bloqueios falsos.
- Parar a sessão desliga o emulador ou Simulador que o Runner ligou para ela.
- Lista de projetos atualiza sozinha ao adicionar ou remover.
- Modal de Parar mais claro, e telas sem quebra de layout com textos longos.

## v0.1.40 — 2026-12-15

### Novidades
- Troque um projeto ligado entre o seu código e o endereço publicado na sessão do app: só o servidor reinicia, sem reinstalar no aparelho.
- Ao parar um projeto ligado, escolha se os apps que o usam passam ao endereço publicado ou esperam ele voltar.

## v0.1.39 — 2026-12-14

### Novidades
- Testar uma branch no celular roda pelo Runner, acompanhado e com projetos ligados de qualquer branch; trocar de branch não recompila o app.
- A Nova sessão explica cada modo na hora de escolher: o que roda, se precisa do Runner aberto, o que acompanha e de onde vêm os projetos ligados.

### Correções
- Fora da rede da empresa, a branch já baixada roda com aviso de qual versão é; o motivo diz VPN quando o servidor só aceita a rede da empresa.
- O plano mostra a causa e o que fazer em vez de "não foi possível verificar", e a branch que só existia na cópia interna volta a funcionar.
- O Store mostra o nome real de cada ação, como o Redux DevTools.
- O inspetor fica mais leve: não recebe mais o fluxo de console e rede, que fica nos Logs.
- Cópias internas de projetos que não estão mais cadastrados são removidas sozinhas.

## v0.1.38 — 2026-12-14

### Correções
- O Runner procura atualizações no repositório oficial do produto, mesmo que tenha sido instalado de outro lugar ou fora da VPN.

## v0.1.37 — 2026-12-14

### Novidades
- Criar aparelho: escolha o modelo (Pixel, tablets, iPhone, iPad) e o sistema, com o tamanho de tela; o Runner cria e usa. Só apaga os que ele criou.
- Abrir fora do Runner: o Simulador abre no app Simulator; o emulador Android reinicia com janela própria, após confirmação.

### Correções
- O navegador da sessão abre o app em vez de ficar em branco, e os Logs voltam a mostrar o console e a rede da página.
- Fechar a janela do navegador da sessão não fecha mais o Runner.
- Fechar o Runner com sessões rodando fecha a janela na hora; as sessões terminam de parar por trás.
- Projetos ligados não abrem janelas de navegador sozinhos: a janela só aparece quando você abre o app.
- Quando o app recarrega sem parar, a sessão avisa com a causa provável.
- Mostrar na pasta volta a funcionar na página do projeto.

## v0.1.36 — 2026-12-14

### Correções
- Toques e arrastos no Android respondem na hora: o toque caiu de cerca de 80 ms para 20 ms e o arrasto segue o mouse ao vivo, sem escorregar.
- No iPhone, o arrasto mostra o rastro enquanto você move o mouse e é aplicado ao soltar.
- Soltar o mouse fora da imagem do aparelho completa o gesto no último ponto, em vez de descartá-lo.

## v0.1.35 — 2026-12-14

### Correções
- O instalador coloca o app na pasta Aplicativos, remove a cópia de uma instalação anterior e abre o app no fim.
- Instalação e atualização pelo GitHub, sem depender de VPN; quem usa registro npm privado ou VPN vê o que fazer.
- Falha ao assinar o app ou o controle do iPhone mostra a causa real (conta, certificado ou keystore) no iPhone e no Android.
- O Claude encontra o Runner instalado em qualquer uma das pastas de aplicativos.

## v0.1.34 — 2026-12-12

### Correções
- Branch recém-enviada pode ser escolhida pelo nome, e a lista mostra o último commit e há quanto tempo.
- Captura, gravação e logs dizem onde foram salvos, com Mostrar na pasta e nome com projeto, branch e data.
- O arquivo de logs traz aparelho, sistema, variante, versão do app, tipo e início, para quem recebe reproduzir.
- Nova sessão lembra por projeto se você roda Live Reload, Branch ou instala um app.
- Parar só pergunta quando afeta outra sessão, uma gravação ou um compartilhamento; Salvar logs fica visível na barra.
- A aba de rede e localização da sessão se chama Aparelho e rede, e a aba escolhida continua ao trocar de sessão.
- Instalar um app pronto escolhe o único aparelho, troca a plataforma pelo arquivo e diz por que não vale no navegador.
- Compartilhar fica junto das ações da sessão e diz que o celular precisa estar no mesmo Wi-Fi e até quando vale.
- O progresso mostra o tempo e a fase atual, e a busca de sessões acha por branch, versão e ambiente.

## v0.1.33 — 2026-12-12

### Correções
- No Windows, os programas que o Runner usa por baixo não abrem mais janelas pretas, e um PowerShell lento não impede o Runner de abrir.
- No Windows, dependências, Git e build recebem as variáveis do sistema, e parar ou excluir sessão tenta de novo se um arquivo estiver preso.
- Android no Linux sem permissão de USB aparece na lista com o que fazer, em vez de sumir.
- Instalar um app Android com outra assinatura, versão menor ou arquitetura incompatível diz a causa e o que fazer.
- Salvar ajustes, projetos e senhas ao mesmo tempo não dá mais "Outra operação em andamento", nem depois de o Runner fechar no meio.
- Console e rede não perdem eventos com respostas grandes ou rajadas; se algo não puder ser registrado, o log diz quantos.
- Conectar ao Claude funciona com a instalação por npm no Windows e em computador sem Node instalado.
- Gravações longas vão direto para o disco, sem ocupar a memória; a tela do aparelho pausa com a janela minimizada.
- A lista de sessões fica leve com muitas sessões, mostrando 50 por vez, e respostas JSON grandes abrem sem travar.

## v0.1.32 — 2026-12-12

### Correções
- Live Reload no Windows e no Linux leva cada arquivo salvo ao app; antes só funcionava no Mac.
- Runner fechado no meio da instalação das dependências não deixa mais todas as sessões em "Outra operação em andamento".
- iPhone desconectado é avisado antes do build, como no Android; o controle do iPhone volta ao modo completo depois de uma falha.
- Dois emuladores ligando juntos não trocam de sessão, e ligar um emulador não derruba o Live Reload por cabo de outra sessão.
- Editar o arquivo do projeto e trocar de aba não perde mais o texto; Esc libera o Tab no editor.
- Ler os termos do Android SDK e Ver como fazer abrem a página; Store, Ambiente e Compartilhar mostram o estado real.
- Cadastrar o primeiro projeto funciona com pasta de vários apps e explica quando a pasta não é a raiz do Git.
- Desempenho e Store param de consultar o app com a tela Sessões escondida.

### Novidades
- A Ajuda tem os 20 guias reescritos com passo a passo, exemplos em cada item e pedidos prontos para o Claude.

## v0.1.31 — 2026-12-12

### Correções
- Liberar espaço mostra só o que pode sair, com textos claros; Sobras de versões antigas saiu, porque o Runner já limpa sozinho.
- Cópias do Live Reload de projetos removidos, sem alterações suas, e pastas temporárias esquecidas saem sozinhas.
- Ajustes não refaz a verificação sozinho com tudo pronto; com algo faltando, confere ao voltar à janela.
- A gravação da tela continua com imagem ao trocar de tela, em vez de congelar no último quadro.
- Fechar o Runner com sessão em andamento pede confirmação antes de parar tudo.
- Quando o serviço do Runner para de vez, a tela avisa e oferece Reabrir o Runner.
- Iniciar novamente mostra o que falta em vez de um erro genérico.
- Salvar logs leva a sessão inteira, não só as últimas 1.000 linhas.

## v0.1.30 — 2026-12-12

### Correções
- Liberar espaço mostra e apaga também o emulador Android que o Runner criou; emuladores seus ficam e nada sai com um emulador ligado.
- Liberar espaço lista só o que pode sair: o item Runner, que não podia ser apagado, saiu.
- Plataformas sem configuração no ambiente aparecem numa frase só ("Android nem iPhone"), sem repetir a linha.
- O Tipo no Resumo e no detalhe da sessão fica alinhado com os outros campos.

## v0.1.29 — 2026-12-12

### Correções
- Builds, downloads e passos longos não param mais num tempo fixo enquanto avançam: param só se ficarem parados, e a mensagem diz o que estava esperando.
- Ligar emulador e Simulador mostra em que etapa parou, quando trava.
- Logs chegam por aviso em vez de leitura repetida, inclusive de sessões iniciadas pelo terminal.
- Verificações de aparelho, rede e app aberto ficam mais leves e param com a janela escondida.
- Console e rede dos primeiros segundos do app não se perdem.

## v0.1.28 — 2026-12-11

### Correções
- O Runner não leva mais nome de empresa nem de projeto em lugar nenhum; sessões, senhas e ajustes continuam como estavam.

## v0.1.27 — 2026-12-11

### Novidades
- Barra de navegação acima da tela do app: Voltar, Avançar, Recarregar e o endereço atual, que acompanha o app.
- No Inspetor, o botão Selecionar destaca o elemento sob o mouse na tela do aparelho e o abre em Elementos com um clique.
- Localização editável no Ambiente, começando na posição atual do aparelho quando ele a informa.
- "Janela inteira" maximiza a janela do navegador da sessão.
- Mais modelos de aparelho no seletor de tamanho.

### Correções
- Trocar de aba na sessão não trava mais o Runner, e os logs não somem ao voltar.
- Cada sessão usa uma só janela de navegador: Inspecionar e Abrir reaproveitam a que está aberta.
- O store do app aparece no Inspetor desde o início, e a conexão de depuração se refaz sozinha.
- Armazenamento mostra o motivo quando não consegue ler os bancos do app.
- Abas e leituras fora de vista param de consumir CPU.
- Saíram Idioma, Aparência e a aba Fontes, que não serviam ao uso.

## v0.1.26 — 2026-12-11

### Novidades
- Instalações entram na lista de Sessões, com a tag do tipo (Desenvolver, Testar uma branch, Instalação), e abrem na mesma tela, só com as etapas da instalação.
- Projeto, versão, código, ambiente e aparelho aparecem em campos com rótulo, na lista, no detalhe e no Resumo da Nova sessão.
- Repetir as mesmas escolhas não duplica: mostra "Instalando…" ou "Abrir a sessão em andamento"; outro aparelho, branch ou commit começa normalmente.
- Ao instalar, o Runner abre a instalação em Sessões para você acompanhar.

### Correções
- A versão do app aparece nas sessões em andamento e encerradas.
- Uma sessão de branch aparece como "Testar uma branch" desde o início, mesmo quando falha cedo.
- O nome do app instalado é o mesmo na Nova sessão e em Sessões.

## v0.1.25 — 2026-12-11

### Novidades
- A versão do app (do package.json, ou a do próprio .apk/.ipa) aparece junto da branch nas Sessões, na Nova sessão e nas Instalações.
- Liberar espaço: cada item pode ser limpo, inclusive registros das sessões, cópias do Live Reload e sobras de versões antigas.
- Instalações têm seleção e Excluir como em Sessões, e um card mais enxuto, com as etapas em "Ver etapas".
- O Android aparece pelo modelo do aparelho, como o iPhone aparece pelo nome.

### Correções
- iPhone no cabo ou no mesmo Wi-Fi não aparece mais como "Sem conexão"; Android e iPhone seguem a mesma regra.
- As telas acompanham na hora quando um aparelho é conectado, autorizado ou desconectado, sem verificações repetidas pesando no computador.
- Os textos de rede só falam em VPN quando o registro é privado; com o registro público, pedem para conferir a internet.
- Cópias do Live Reload com alterações suas, inclusive stash, ficam guardadas ao liberar espaço.

## v0.1.24 — 2026-12-11

### Correções
- Atualizar não mostra mais o aviso de demora: a troca de versão leva milissegundos e o Runner reinicia sozinho na versão nova.
- Se a atualização falhar, o aviso diz a causa real e a versão atual continua funcionando.
- As notas de cada versão ficaram curtas e organizadas em Novidades e Correções.

## v0.1.23 — 2026-12-11

### Novidades
- Nova sessão organizada pelo que você quer fazer: Desenvolver, Testar uma branch ou Instalar o app, com um resumo ao lado e um botão só.
- Preparar a máquina do zero com Java, Android SDK, emulador e Xcode detectados de verdade e instalados na ordem certa, também no Windows e no Linux.
- As ferramentas do Android usam o certificado da empresa configurado em Ajustes.

### Correções
- A atualização não trava mais apagando a versão antiga, e as sobras de versões anteriores são apagadas sozinhas.
- O Runner ficou mais leve: lista de sessões, logs e progresso não trabalham com a janela escondida.
- O app Android é recompilado quando o Java ou as ferramentas do SDK mudam.
- Cancelar enquanto o app abre diz que a abertura foi cancelada, sem culpar o bloqueio da tela.
- A tela de verificação mostra o botão certo para cada item e nenhum falso bloqueio.

## v0.1.22 — 2026-12-09

### Novidades
- sessão em andamento organizada (sessão no cabeçalho, Capturar e Gravar junto do aparelho, Logs, Inspetor, Ambiente e Desempenho em abas), tela de verificação verdadeira (uma causa por item, ação certa, "Download das dependências (npm)", disco com uma regra só, atualização ao voltar a rede), atualização sem volta de versão e sem sobra da anterior, inspetor estável (sem frames gigantes, armazenamento lido de verdade, abertura única), rede com as chamadas nativas do app, toque que não cai no teclado, aviso de página parada com Recarregar o app e Abrir de novo, parada limpa do controle do iPhone, sessões órfãs reconciliadas, avisos falsos de boot removidos, Live Reload atualizado na hora, app nativo reaproveitado pelas entradas nativas, core sem travar durante o build, todas as ações cobertas por teste, matriz de provas e Ajuda reescrita com exemplos de projetos Angular e Ionic

## v0.1.21 — 2026-12-07

### Novidades
- instalar no aparelho sem sessão (Branch ou .apk/.ipa/.app, seguindo a plataforma escolhida), app de Branch independente do Runner com observação quando alcançável, Liberar espaço só com escolhas de produto e limpeza automática do que é interno (versões antigas, apps antigos, cópias de sessões), Windows e Linux com sessão, plano, build Android e instalação de ferramentas corrigidos, aparelho físico Android e iPhone com a mesma regra (só quando escolhido, motivo quando indisponível, nome do modelo), textos da Nova sessão e guias claros por sistema, layout estreito sem faixa vazia e emulador que se recupera de trava antiga

## v0.1.20 — 2026-12-06

### Correções
- app passa do splash (sincronismo só aplica mudança real e não sobrescreve o que o build gera), log do aparelho filtrado na origem sem perder linhas, painel Ambiente funcionando e sempre visível, filtro e rolagem dos logs rápidos, avisos do inspetor e da Store organizados, aparelho encontrado pelo nome, falhas de abertura explicadas e guia Como o Runner funciona na Ajuda

## v0.1.19 — 2026-12-05

### Novidades
- inspetor completo (Elementos, Fontes, Armazenamento, Desempenho, Store) com as cores do Runner, painel Ambiente organizado com só o que a plataforma faz, log nativo do aparelho no mesmo fluxo, cabeçalho de colunas e abertura rápida dos logs, Claude alcança tudo pelo MCP e entende pedido informal, tela do aparelho com VPN, app mais leve e teste igual ao pacote instalado

## v0.1.18 — 2026-12-04

### Novidades
- tela de sessão única para navegador, Android e iPhone, saída dos scripts do projeto inteira em blocos, logs incrementais, aviso do iPhone com a causa real e O que liberar em tempo real por aparelho, com ícones em todo o produto

## v0.1.17 — 2026-12-03

### Correções
- aparelho físico se ajusta sozinho quando a rede do Mac muda, console e rede do app chegam pelo Runner sem depender do Inspetor Web, e os avisos de rede, DNS, VPN e controle do iPhone dizem a causa real

## v0.1.16 — 2026-12-03

### Novidades
- iPhone e Simulador aparecem e respondem ao toque dentro do Runner, e a troca de branch, pull ou edição do arquivo do projeto chega na hora à tela

### Correções
- no Live Reload as alterações da pasta entram antes dos scripts do projeto, e a falha do app aponta também as variáveis opcionais vazias

## v0.1.15 — 2026-12-03

### Novidades
- aba Agentes com o estado real do Mac, do iPhone e do Android e os nomes exatos dos ajustes
- aba Agente mostra o que liberar neste computador, no iPhone e no Android, com o estado real e o botão que libera

### Correções
- verificação do servidor de pacotes usa o Node do Runner quando o app não tem npm no PATH, sem aviso falso de rede
- sessão que cai deixa a causa como erro nos logs, e Ver erros mostra o motivo
- MCP recusa campo errado, print do iPhone físico pelo controle, digitação não afirma tela parada e falha do controle do iPhone diz o que liberar
- MCP recusa campo com nome errado e diz os campos aceitos, em vez de ignorar em silêncio

## v0.1.14 — 2026-12-03

### Novidades
- Claude roda o pedido inteiro com session_run e a ligação do MCP acompanha cada versão

### Correções
- tela do aparelho alinhada — imagem sem faixas pretas, cabeçalho na linha da busca, teclas centradas abaixo e iPhone com a mesma moldura
- session_run escolhe a variante pelo nome que a pessoa usou e explica quando há mais de uma

## v0.1.13 — 2026-12-03

### Novidades
- Claude controla navegador, Android e iPhone pelo MCP, aba Logs repaginada e avisos sem alarme falso

## v0.1.12 — 2026-12-02

### Correções
- Sessões leva os detalhes do suporte no arquivo de Salvar logs e mostra branch e commit sob o seletor

### Outros
- deps-link lê o valor sem cor, mesmo com FORCE_COLOR no terminal

## v0.1.11 — 2026-12-02

### Correções
- app que falhou porque o projeto ligado não subiu leva aos erros desse projeto
- projeto que não compila encerra na hora com a causa, sem esperar o tempo limite

## v0.1.10 — 2026-12-02

### Correções
- Projetos ligados explica o que a chave faz, mostra se o projeto inicia e alinha versão e origem aos campos

## v0.1.9 — 2026-12-02

### Novidades
- sessão que falhou mostra a causa e leva direto aos erros

### Correções
- versão e origem dos projetos ligados em campos alinhados, com em execução sempre visível
- disco quase cheio sem dados do Runner diz onde liberar espaço
- name abre cada variante e variável ao salvar o contrato

### Outros
- Ajuda explica como o valor chega ao app e usa só exemplos genéricos

## v0.1.8 — 2026-12-01

### Correções
- versão dos projetos ligados na largura do formulário, sem cortar o texto

## v0.1.7 — 2026-12-01

### Novidades
- versão de cada projeto ligado e branch atual visível

### Outros
- erro de versão inexistente traz o nome do projeto
- remove planos antigos

## v0.1.6 — 2026-12-01

### Novidades
- projetos ligados por contrato, iniciados e compartilhados pelo Runner

## v0.1.5 — 2026-12-01

### Correções
- informação da sessão só o que é verdade

## v0.1.4 — 2026-12-01

### Novidades
- vários projetos ligados na mesma sessão e variáveis com escopo por variante e plataforma

### Outros
- Ajuda reescrita para quem nunca usou o Runner, conferida no código, com vínculo de vários projetos e escopo de variáveis

## v0.1.3 — 2026-12-01

### Correções
- aviso de VPN no plano só para aparelho físico em Live Reload fora do cabo USB
- espelhamento indisponível diz qual app falta em vez do erro genérico
- Gravar confere o espaço antes de começar e o selo do Live Reload só fala de aparelho quando há aparelho
- atualizar termina mesmo quando o macOS não deixa apagar a cópia antiga do app

### Outros
- a release publica na branch atual e no main juntos
- Ajuda revisada contra o código; Configurar o projeto vira referência completa do contrato

## v0.1.2 — 2026-12-01

### Correções
- a Visão geral verifica a versão escolhida e o aviso do Git diz se falta acesso ou rede

## v0.1.1 — 2026-12-01

### Novidades
- produção é um ambiente como os outros

### Correções
- Configurar servidor de pacotes só aparece quando falta o token
- o app compilado durante a instalação ou atualização não fica registrado no macOS

### Outros
- produção como ambiente comum e token só quando falta

