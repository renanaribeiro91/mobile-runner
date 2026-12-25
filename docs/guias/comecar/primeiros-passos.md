# Primeiros passos

## Para que serve

**O que é:** o caminho completo do Runner recém-aberto até o app rodando no navegador.

**Quando usar:** na primeira vez em que você usa o Runner, ou quando quer confirmar que um projeto novo roda do começo ao fim.

São cinco etapas: conferir o computador, cadastrar o projeto, preencher as variáveis, iniciar uma sessão e acompanhá-la.

Uma **sessão** é uma execução do projeto dentro do Runner. O Runner copia o código para uma pasta de trabalho, instala as dependências, roda os scripts do ambiente escolhido e abre o app. A sua pasta do projeto não é alterada.

### Palavras que aparecem o tempo todo

| Palavra | O que significa | Exemplo |
| --- | --- | --- |
| **Projeto** | Uma pasta de app com Git, cadastrada no Runner. | `~/Projetos/loja-app` |
| **Ambiente** | Um cenário de uso do app, com endereços e chaves próprios. | Desenvolvimento, Homologação, Produção |
| **Script** | Um comando com nome, guardado no `package.json` do projeto. | `start`, que roda `ng serve` |
| **Variável** | Um valor que o app recebe de fora, como o endereço da API. | `API_URL` |
| **Plataforma** | Onde o app roda: navegador ou Android. | Navegador |
<!--mac-->
| **Plataforma** | No Mac, também o iPhone e o simulador. | iPhone |
<!--/mac-->
| **Branch** | Uma linha de trabalho do Git, com seus commits. | `main`, `develop` |
| **Commit** | Um conjunto de alterações salvo no Git. | O último commit da `develop` |
| **Dependências** | As bibliotecas que o app usa, baixadas do registro npm, o servidor público de pacotes JavaScript. | Angular, Ionic |

O exemplo deste guia usa um app chamado Loja, clonado em `~/Projetos/loja-app`, no ambiente de desenvolvimento. O que o Runner faz por você em cada etapa está em [O que o Runner faz](../projetos/o-que-o-runner-faz.md).

## Antes de começar

- O Mobile Runner está instalado e aberto ([Instalar e atualizar](instalar-e-atualizar.md)).
- Não é preciso rodar `npm install` no projeto: o Runner instala as dependências numa cópia, em cada sessão, e as reaproveita na próxima.
- Você tem uma pasta local com um projeto Git de um app Angular ou Ionic. Para conferir, abra a pasta no Terminal e rode `git status`: se aparece a branch, a pasta é um projeto Git.
- Se a empresa exige VPN (a conexão segura com a rede interna) para o registro npm, de onde vêm as dependências, e para o Git, ligue-a antes ([Rede e VPN](../rodar/rede-e-vpn.md)).
- O projeto tem um arquivo `.mobile-runner.json`, que diz ao Runner o que rodar. Se não tiver, a etapa 2 abre o editor com um modelo ([Configurar o projeto](../projetos/arquivo-do-projeto.md)).

O menu lateral do Runner tem seis telas, e este guia usa quatro delas:

| Tela | Para que serve |
| --- | --- |
| **Ajustes** | Ver e instalar as ferramentas do computador. |
| **Projetos** | Cadastrar, configurar e remover projetos. |
| **Nova sessão** | Escolher o que rodar e iniciar. |
| **Sessões** | Acompanhar, abrir e parar o que está rodando. |

As outras duas são **Agentes** (usar o agente, em [Usar com o agente](../claude/claude.md)) e **Ajuda** (estes guias).

## Passos

### 1. Conferir o computador

O Runner precisa de algumas ferramentas instaladas. Esta etapa mostra o que falta e instala o que for possível.

1. Abra **Ajustes** no menu lateral. Resultado esperado: o Runner confere o computador sozinho e mostra um contador, como "5 de 7 prontos", com as ferramentas em grupos: **Para rodar no navegador**, **Para rodar no Android** e **Rede e segurança**. Cada item tem um estado: **Pronto**, **Atenção** ou **Falta**.
2. Em cada item que falta, clique no botão do item. Para o Node, o botão é **Instalar Node** seguido da versão que o projeto pede (por exemplo, Instalar Node 22). Resultado esperado: a linha mostra o andamento e, no fim, o item sai das pendências. Itens de rede trazem outros botões, como **Informar token**; eles estão em [Ferramentas deste computador](pre-requisitos.md).
3. Clique em **Verificar de novo**. Resultado esperado: o contador sobe e nenhum item dos grupos **Para rodar no navegador** e **Rede e segurança** fica com **Falta**. O grupo do Android só importa se você vai rodar no Android.

O Node é o programa que roda JavaScript fora do navegador. O Angular e o Ionic precisam dele para instalar dependências e subir o servidor de desenvolvimento.

### 2. Cadastrar o projeto

Cadastrar é dizer ao Runner onde está a pasta do projeto. O Runner só lê a pasta nesse momento.

1. Abra **Projetos**, clique em **Adicionar projeto** e escolha a pasta `loja-app`. Resultado esperado: o botão mostra **Analisando…**, aparece **Projeto adicionado.** e a página do projeto abre, com as abas **Visão geral**, **Configuração** e **Variáveis**.
2. Se a pasta tiver mais de um app, escolha o certo em **Qual app?** e clique em **Adicionar**. Resultado esperado: a página do app abre.
3. Na aba **Visão geral**, espere a verificação. Resultado esperado: o título mostra **Pronto para rodar** ou o que falta, e os itens que já estão certos ficam em **Itens verificados**.
4. Se aparecer "Esta branch não tem configuração.", clique em **Criar configuração**, confira o modelo na aba **Configuração** e clique em **Criar configuração** de novo. Resultado esperado: o arquivo `.mobile-runner.json` é gravado na pasta do projeto ([Configurar o projeto](../projetos/arquivo-do-projeto.md)).

Um modelo mínimo para um app Angular que sobe com `npm run start` tem este formato:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["start"], "port": 4200 }
    }
  },
  "variables": [
    { "name": "API_URL" },
    { "name": "AUTH_CLIENT_ID" }
  ]
}
```

Mais sobre o cadastro em [Cadastrar projeto](../projetos/cadastrar-projeto.md).

### 3. Preencher as variáveis

A Loja declara duas variáveis, `API_URL` e `AUTH_CLIENT_ID`. Os valores ficam guardados no Runner, nunca no repositório.

1. Na aba **Variáveis**, escolha o **Ambiente** **Desenvolvimento**. Resultado esperado: cada variável aparece como **Vazia** ou **Preenchida**.
2. Digite o valor de cada uma e clique em **Salvar**. Por exemplo, `https://api.exemplo.com.br` em `API_URL`. Resultado esperado: o estado muda para **Preenchida**.
3. Se você já tem um arquivo `.env` com os valores, clique em **Importar de arquivo** e escolha o arquivo. Resultado esperado: as variáveis que estão no arquivo passam a **Preenchida**, e a tela lista os nomes importados. Mais em [Escolher ambiente](../projetos/ambientes.md).

Um arquivo `.env` é um texto simples com uma variável por linha:

```
API_URL=https://api.exemplo.com.br
AUTH_CLIENT_ID=loja-web-dev
```

### 4. Iniciar a sessão

1. Abra **Nova sessão** e escolha o **Projeto** `Loja`. Resultado esperado: aparecem **Plataforma**, **O que você quer fazer** e **Detalhes**, com o **Resumo** ao lado.
2. Em **O que você quer fazer**, escolha **Desenvolver** ou **Testar uma branch**. Resultado esperado: a linha **Última alteração** mostra o commit que será usado, e o **Resumo** diz em uma frase o que vai acontecer. **Desenvolver** usa o código desta pasta, com as alterações que ainda não têm commit, e atualiza o app a cada arquivo salvo (Live Reload). **Testar uma branch** gera o app a partir do último commit da **Branch ou tag** escolhida.
3. Escolha a **Plataforma** **Navegador** e, em **Detalhes**, o **Ambiente** **Desenvolvimento** (quando o projeto tem mais de um). Resultado esperado: a plataforma fica marcada. Uma plataforma que o arquivo do projeto não configura aparece desabilitada, com o motivo "O arquivo do projeto (.mobile-runner.json) não configura esta plataforma para o ambiente e a variante escolhidos." e o link **Como configurar**.
4. Clique em **Iniciar sessão**, no **Resumo**. Resultado esperado: o botão mostra **Verificando…** e, sem pendências, a tela vai para **Sessões** com a sessão em andamento. Com pendências, a lista **Verificações** diz o que corrigir; resolva e clique em **Iniciar sessão** de novo.

Qual opção escolher no primeiro uso:

| Você quer | Escolha |
| --- | --- |
| Ver o app que está na sua pasta agora, com o que você acabou de editar | **Desenvolver** |
| Ver o app como está na `develop`, sem as suas alterações locais | **Testar uma branch** e a `develop` em **Branch ou tag** |

### 5. Acompanhar a sessão

1. Em **Sessões**, observe as etapas **Copiar código**, **Dependências**, **Preparar** e **Iniciar**. Resultado esperado: as etapas avançam. A primeira instalação de dependências é a mais demorada, e as seguintes reaproveitam o que já foi baixado.
2. Quando o estado for **Em execução** e aparecer **Pronto no navegador**, clique em **Abrir**. Resultado esperado: o app abre numa janela do Runner, e o console e as requisições dele entram nos logs da sessão.
3. Para encerrar, clique em **Parar**. Resultado esperado: o estado muda para **Parando** e depois **Parada**, e o botão passa a ser **Iniciar novamente**.

O que cada etapa faz:

| Etapa | O que acontece | Quanto tempo leva |
| --- | --- | --- |
| **Copiar código** | O Runner copia o código para uma pasta de trabalho só da sessão. | Segundos. |
| **Dependências** | O Runner instala as dependências pela lista fixa do projeto. | Minutos na primeira vez; depois reaproveita o que baixou. |
| **Preparar** | O Runner entrega as variáveis e roda os scripts que precedem o servidor. | Depende dos scripts. |
| **Iniciar** | O servidor sobe e o Runner espera a primeira tela. | Segundos. |

### Próximos passos

- Rodar no celular: [Executar no Android](../rodar/android.md).
<!--mac-->
- Rodar no simulador ou no iPhone: [Executar no iPhone e simulador](../rodar/iphone-e-simulator.md).
<!--/mac-->
- Ver alterações de código na hora: [Live Reload](../rodar/live-reload.md).
- Entender os logs e as sessões antigas: [Gerenciar sessões](../acompanhar/sessoes-e-aparelhos.md).

O tema do Runner muda pelos três ícones no rodapé do menu lateral: escuro, claro e automático, que segue o sistema.

### O que você vê

- Em **Ajustes**, o contador de itens prontos (por exemplo, "5 de 7 prontos").
- Em **Projetos**, o título **Pronto para rodar** quando o projeto está verificado.
- Em **Sessões**, o estado passa de **Iniciando** a **Em execução**, com **Pronto no navegador** quando a tela carrega.

### Exemplo real

Projeto `loja-web`, ambiente `dsv`, plataforma **Navegador**:

- Você cadastra a pasta em **Projetos**.
- Preenche `API_URL` no ambiente `dsv`, na aba **Variáveis**.
- Em **Nova sessão**, escolhe **Desenvolver** e clica em **Iniciar sessão**.
- Em **Sessões**, espera **Pronto no navegador** e clica em **Abrir**.

Se algo falhar, a etapa e a causa aparecem em **Sessões**, como descrito em [Resolver problemas](../problemas/problemas.md).

## Se der errado

### “O projeto mudou depois da verificação”

Alguma coisa do projeto mudou entre a verificação e o início, por exemplo o arquivo `.mobile-runner.json`. Clique em **Iniciar sessão** de novo.

### “Não foi possível instalar as dependências”

Selecione a sessão em **Sessões** e leia os logs da etapa **Dependências**. Confira a VPN e o acesso ao registro npm ([Rede e VPN](../rodar/rede-e-vpn.md)).

### “O Node que o projeto usa não está instalado.”

Abra **Ajustes**, clique em **Instalar Node** e depois em **Verificar de novo** ([Ferramentas deste computador](pre-requisitos.md)).

### A plataforma que eu quero está desabilitada

O arquivo do projeto não configura essa plataforma para o ambiente escolhido. Clique em **Como configurar** ([Configurar o projeto](../projetos/arquivo-do-projeto.md)).

### O botão **Iniciar sessão** não avança

Leia a lista **Verificações**: cada linha diz o que falta e traz o botão que resolve. Corrija e clique de novo.

Para outros erros, veja [Resolver problemas](../problemas/problemas.md).

### Relacionados

- [Resolver problemas](../problemas/problemas.md): a tabela de mensagens e causas.
- [Live Reload e Branch](../rodar/live-reload.md): o que muda entre **Desenvolver** e **Testar uma branch**.
- [Exemplos de projetos](../projetos/exemplos-de-projetos.md): configurações completas para copiar.
