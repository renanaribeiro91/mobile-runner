# Executar no navegador

## Para que serve

**O que é:** rodar o app do projeto como página web, numa janela do próprio Runner, a partir de uma cópia isolada do código.

**Quando usar:** para ver o app rápido, antes de levá-lo ao celular. É o ponto de partida dos outros guias: se o app não sobe no navegador, ele também não sobe no aparelho.

Por baixo, o Runner faz quatro coisas, nesta ordem:

- usa o Node que o projeto pede (o programa que roda JavaScript fora do navegador);
- instala as dependências (os pacotes de que o app precisa);
- entrega as variáveis do ambiente (valores como o endereço da API);
- roda os scripts do projeto. O último é o servidor do app, que fica no ar enquanto a sessão existir.

A sua pasta do projeto não é alterada em nenhum momento. Os termos sessão, ambiente, script e variável estão em [Primeiros passos](../comecar/primeiros-passos.md), e o que o Runner assume em cada etapa está em [O que o Runner faz](../projetos/o-que-o-runner-faz.md).

### Palavras deste guia

| Palavra | O que significa | Exemplo |
| --- | --- | --- |
| **Servidor do app** | O programa que entrega a página do app ao navegador. Roda no seu computador. | `ng serve`, na porta 4200 |
| **Porta** | O número que separa um programa do outro no mesmo computador. | `4200` |
| **Console** | Onde o app escreve mensagens para quem desenvolve. | "Usuário carregado" |
| **Requisição** | Um pedido do app a um servidor, como buscar a lista de produtos. | `GET /api/produtos` |
| **Status** | O número com que o servidor responde. De 200 a 299, deu certo. De 400 a 499, o pedido tem um problema. De 500 em diante, o servidor falhou. | `200`, `404`, `500` |

## Antes de começar

- Projeto cadastrado, com a plataforma **Navegador** configurada para o ambiente ([Cadastrar projeto](../projetos/cadastrar-projeto.md) e [Configurar o projeto](../projetos/arquivo-do-projeto.md)).
- As ferramentas do grupo **Para rodar no navegador** em ordem, em **Ajustes** ([Ferramentas deste computador](../comecar/pre-requisitos.md)).
- Os valores das variáveis do ambiente, na aba **Variáveis** do projeto ([Escolher ambiente](../projetos/ambientes.md)).
- A VPN ligada, se a empresa a exige para o registro npm, de onde vêm as dependências ([Rede e VPN](rede-e-vpn.md)).

O exemplo deste guia usa o projeto `loja-web`, um app Angular, no ambiente **Homologação** (`homologacao`).

## Passos

### Escolher o que rodar

1. Abra **Nova sessão** e escolha o **Projeto**. Resultado esperado: aparecem os campos do projeto. O Runner lembra a última plataforma e o último ambiente que você usou em cada projeto.
2. Em **O que você quer fazer**, escolha **Desenvolver** para rodar a sua pasta como ela está agora ([Live Reload](live-reload.md)), ou **Testar uma branch** para rodar um commit fixo. Resultado esperado: a linha **Última alteração** mostra a mensagem do último commit e há quanto tempo ele foi feito. Ela avisa "ainda não enviada" quando o commit ainda não foi enviado ao servidor Git.
3. Com **Testar uma branch**, use o campo **Branch ou tag**. Clique nele e digite parte do nome. A lista tem os grupos **Branches** e **Tags**, e aceita um SHA colado, o código de 7 caracteres ou mais que identifica um commit, que aparece no grupo **Commit**. Resultado esperado: o campo abre já na branch da sua pasta, e cada branch ou tag traz o último commit e há quanto tempo. Se a branch foi enviada depois da última atualização e não está na lista, digite o nome inteiro e escolha **Usar a branch** com esse nome: o Runner busca a branch no servidor ao verificar e avisa se ela não existe.
4. Escolha o **Ambiente**, a **Variante** e, em **Plataforma**, **Navegador**. O **Ambiente** só aparece quando o projeto tem mais de um. A **Variante** só aparece quando o projeto define alguma, e é a versão do app a gerar, como a marca ou o público. Resultado esperado: as opções ficam marcadas, e uma plataforma que o arquivo do projeto não configura fica desabilitada, com o link **Como configurar**.
5. Se aparecer a seção **Projetos ligados**, ligue a chave dos projetos que o app deve rodar do seu código ([Projetos ligados](../projetos/projetos-ligados.md)). Resultado esperado: o app recebe o endereço do outro projeto.

Qual modo escolher:

| Você quer | Escolha | O que roda |
| --- | --- | --- |
| Ver o que acabou de editar | **Desenvolver** | A sua pasta, com as alterações ainda sem commit. Cada arquivo salvo atualiza o app. |
| Ver a versão que está na `develop` | **Testar uma branch** e `develop` | O último commit da `develop`, sem as suas alterações locais. |
| Ver uma versão já lançada | **Testar uma branch** e a tag `v1.4.0` | O commit marcado com essa tag. |

### Iniciar e conferir

1. Clique em **Iniciar sessão**. Resultado esperado: o botão mostra **Verificando…**. Sem pendências, a sessão começa e **Sessões** abre.
2. Se a lista **Verificações** aparecer, leia cada linha. Resultado esperado: **Falta** impede a sessão, e **Atenção** avisa e deixa iniciar. Os botões da linha resolvem o problema: **Abrir Ajustes** leva às ferramentas e **Parar sessão** ou **Encerrar processo** libera uma porta ocupada. As verificações sem problema ficam recolhidas em "1 verificação ok" ou, com mais de uma, em "N verificações ok", onde N é a quantidade.

### Acompanhar e usar

1. Em **Sessões**, acompanhe o estado e as etapas **Copiar código**, **Dependências**, **Preparar** e **Iniciar**. Resultado esperado: o estado passa de **Iniciando** para **Em execução**. Ao lado, **Abrindo a tela…** indica que o servidor respondeu e o Runner confere a tela, e **Pronto no navegador** indica que a tela carregou. A primeira preparação demora mais, porque as dependências ainda não foram baixadas.
2. Clique em **Abrir**. Resultado esperado: o app abre numa janela do Runner chamada Mobile Runner, que registra o console, as requisições e os erros enquanto você usa o app.
3. Nos logs, clique em **Rede**, entre os botões de origem. Resultado esperado: você vê as chamadas do app, cada uma com método, endereço, servidor, status, duração e tamanho. Clicar numa linha mostra os cabeçalhos e o conteúdo enviado e recebido ([Gerenciar sessões](../acompanhar/sessoes-e-aparelhos.md)).
4. Para mostrar o app a alguém na mesma rede, clique em **Compartilhar na rede local** ([Gerenciar sessões](../acompanhar/sessoes-e-aparelhos.md)). Resultado esperado: aparecem um link, um QR code e o horário em que o link expira.
5. Ao terminar, clique em **Parar**; se a pergunta **Parar esta sessão?** aparecer, confirme em **Parar sessão**. Resultado esperado: o estado muda para **Parando** e depois **Parada**.

Se você fechar a janela do app, o registro de console e rede para até você clicar em **Abrir** de novo. Em **Mais ações**, **Copiar endereço** copia o endereço para abrir o app em outro navegador, mas esse outro navegador não registra nada nos logs.

### Usar a barra de endereço do app

Acima da tela do app, a barra **Navegação do app** mexe na página que está aberta:

| Controle | O que faz |
| --- | --- |
| **Voltar** e **Avançar** | Andam no histórico da página, como no navegador. Ficam desabilitados quando não há página anterior ou seguinte. |
| **Recarregar** | Carrega a página de novo. |
| **Endereço do app** | Mostra o endereço atual e acompanha o app. Digite outro endereço e aperte Enter para ir até ele. |

### Ver a página no tamanho de um aparelho

Na aba **Aparelho e rede** de uma sessão do navegador, o grupo **Tela** traz a barra **Tamanho da página**. Ela faz o navegador da sessão se comportar como um aparelho, sem recarregar a página. Serve para conferir o layout de celular sem pegar um celular.

1. Abra a aba **Aparelho e rede** e, no grupo **Tela**, escolha o **Aparelho**. Resultado esperado: o campo lista **Janela inteira** (sem emulação), **Responsivo** (largura e altura suas), os celulares e tablets do catálogo e, depois que você salvar algum, **Meus aparelhos**. Ao escolher um aparelho, a largura e a altura dele aparecem nos campos **Largura** e **Altura**.
2. Ajuste, se quiser. Resultado esperado: editar a largura ou a altura leva o campo **Aparelho** para **Responsivo**. **Girar** troca largura e altura. **Zoom** (**Ajustar**, 100%, 75%, 50%) muda só o tamanho na tela, nunca o layout. **DPR** mostra a densidade de pixels do aparelho. Em **Ajustar**, a página inteira continua visível quando você muda o tamanho da janela.
3. Para guardar as medidas, clique em **Salvar aparelho**, escreva um nome em **Nome do aparelho** e confirme. Resultado esperado: o aparelho entra em **Meus aparelhos**, com **Remover** ao lado para apagá-lo.
4. Se aparecer o botão **Aplicar**, clique nele: a janela do navegador está fechada ou em outro tamanho. Resultado esperado: ela abre no tamanho escolhido.

A escolha fica guardada por projeto: ao voltar para uma sessão do mesmo projeto, a barra mostra a escolha anterior. O tamanho vale para a janela do navegador da sessão: ao fechar essa janela, a emulação some. O Claude faz o mesmo com `device_environment` ([Usar com o Claude](../claude/claude.md)).

### O que você vê

- Em **Sessões**, o estado **Em execução** e, ao lado, **Pronto no navegador**.
- No botão **Abrir**, que passa a existir quando o servidor responde.
- Nos logs, as origens **Runner**, **Build**, **App** e **Rede**, com a quantidade de linhas de cada uma.

### Exemplo real

Projeto `loja-web`, ambiente `homologacao`, plataforma **Navegador**:

- Em **Nova sessão**, escolha `loja-web`, mantenha **Desenvolver**, escolha **Homologação** em **Ambiente** e **Navegador** em **Plataforma**. Resultado esperado: a linha **Última alteração** mostra o commit da sua pasta.
- Clique em **Iniciar sessão**. Resultado esperado: a sessão aparece em **Sessões** e, quando aparecer **Pronto no navegador**, o botão **Abrir** leva à tela de login.
- Nos logs, filtre por **Rede** e confira que as chamadas vão para a API de homologação. Uma linha como `GET 200 /api/produtos` com o servidor `api.homologacao.exemplo.com.br` confirma que o app fala com o ambiente certo.
- Para ver a tela de pagamento como num celular, abra a aba **Aparelho e rede**, escolha um celular em **Aparelho** e clique em **Aplicar**, se o botão aparecer.

## Se der errado

### “O servidor do projeto não ficou pronto.”

O servidor do app não respondeu a tempo. Selecione a sessão e procure, nos logs de **Build**, a falha de compilação ou de inicialização. Em geral é um erro de código ou uma variável que falta.

### “Não foi possível acessar o registro npm.”

O registro npm é o lugar de onde vêm as dependências. Confira a internet e, se o registro fica numa rede privada, ligue a VPN. Veja [Rede e VPN](rede-e-vpn.md).

### “O projeto mudou depois da verificação”

Algo mudou no projeto entre a verificação e o início, por exemplo o arquivo `.mobile-runner.json`. Clique em **Iniciar sessão** de novo.

### A tela abre em branco ou com erro

O estado mostra “A tela do app deu erro ao carregar.” com o botão **Ver erros**, que deixa só os erros nos logs.

### A porta está ocupada

Outro programa, ou outra sessão, usa a porta fixa que o projeto pediu. A verificação **Porta do servidor** diz quem a usa e oferece **Parar sessão** ou **Encerrar processo**. Veja também [Configurar o projeto](../projetos/arquivo-do-projeto.md).

### O outro navegador não mostra nada nos logs

Só a janela aberta pelo botão **Abrir** registra console e rede. Um endereço copiado e aberto em outro navegador funciona, mas não deixa registro. Para registrar, use **Abrir**.

### Relacionados

- [Gerenciar sessões](../acompanhar/sessoes-e-aparelhos.md): logs, rede, parar e compartilhar.
- [Live Reload e Branch](live-reload.md): o que muda entre **Desenvolver** e **Testar uma branch**.
- [Resolver problemas](../problemas/problemas.md): a tabela de mensagens e causas.
