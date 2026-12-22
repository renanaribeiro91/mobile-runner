# Instalar e atualizar

## Para que serve

**O que é:** o caminho para colocar o Mobile Runner no Mac e mantê-lo em dia.

**Quando usar:** na primeira instalação e sempre que o rodapé do menu avisar que há versão nova.

Você instala uma vez. Depois, o aplicativo avisa quando há versão nova e atualiza com um clique.

O instalador compila o app na sua máquina. Por isso ele precisa de Git, Node.js e npm:

| Ferramenta | O que é |
| --- | --- |
| **Git** | O programa que guarda o histórico do código. O instalador o usa para ler o repositório do Runner. |
| **Node.js** | O programa que roda JavaScript fora do navegador. O instalador o usa para compilar o app. |
| **npm** | O gerenciador de pacotes que vem com o Node.js. Ele baixa as dependências, que são as bibliotecas que o Runner usa. |

O instalador (`scripts/install.sh`) é só para macOS, o único sistema validado em máquina real. Windows e Linux rodam navegador e Android pelo mesmo código, conferido por testes de caminhos e comandos, sem execução em máquina real e sem instalador.

## Antes de começar

- Um Mac com Git, Node.js 22 ou mais novo e npm. Para conferir, abra o Terminal e rode `node -v`: a resposta deve começar com `v22` ou mais.
<!--mac-->
- As Ferramentas de Linha de Comando do Xcode, que o Mac instala com `xcode-select --install`. O Git vem com elas.
<!--/mac-->
- Internet. O código vem do GitHub e as dependências, do registro npm público; não é preciso conta no GitHub.
- Se a sua rede ou os pacotes exigem VPN ou login num registro npm privado, conecte-se e faça o login (`npm login`) antes de instalar.
- Para atualizar depois: a pasta `mobile-runner` usada na instalação. As atualizações saem dela, então não a apague nem a mova.

## Passos

### Instalar

1. Abra o Terminal e execute `git clone https://github.com/renanaribeiro91/mobile-runner.git mobile-runner`. Resultado esperado: a pasta `mobile-runner` é criada.
2. Entre na pasta com `cd mobile-runner` e execute `scripts/install.sh`. Não rode `npm install` antes: o script já instala as dependências. Resultado esperado: o script confere as ferramentas, instala as dependências, compila o app, o instala na pasta Aplicativos (`/Applications`; se o seu usuário não pode gravar ali, em `~/Applications`) e o abre. No fim, mostra uma linha como "Pronto: Mobile Runner 0.1.34 instalado em /Applications/Mobile Runner.app (240s)." com a versão, o caminho e o tempo. Se havia uma instalação em outra pasta, ela é removida.
3. Abra o Mobile Runner pelo Launchpad e entre em **Ajustes**. Resultado esperado: a tela mostra as ferramentas encontradas e o contador de itens prontos.
4. Siga [Primeiros passos](primeiros-passos.md). Resultado esperado: você cadastra um projeto e roda a primeira sessão.

Os comandos de um terminal, do começo ao fim:

```
git clone https://github.com/renanaribeiro91/mobile-runner.git mobile-runner
cd mobile-runner
scripts/install.sh
```

Tudo leva alguns minutos. O Terminal mostra cada etapa com `==>`, e o script faz todas sozinho:

| Etapa no Terminal | O que o script faz por você |
| --- | --- |
| **Verificando pré-requisitos** | Confere o sistema, o Git, o Node.js e o npm. |
| **Instalando dependências (npm ci)** | Baixa as bibliotecas do Runner. O `npm ci` é o `npm install` que respeita as versões exatas gravadas no projeto. |
| **Compilando o app** | Roda `npm run build` e monta o aplicativo. |
| **Assinando o app** | Dá ao app a identidade que o sistema reconhece nas próximas versões. |
| **Instalando em** /Applications | Copia o app para a pasta Aplicativos e o abre. |

Os seus projetos também não pedem `npm install`: em cada sessão, o Runner instala as dependências numa cópia do projeto, pelo lockfile, e as guarda para a próxima.

O app é assinado com uma identidade própria do Mobile Runner, criada uma vez no chaveiro de login deste Mac (sem conta Apple, sem senha e sem confirmação). Como todo build, instalação ou atualização, recebe a mesma identidade, o macOS continua reconhecendo o app e mantém as permissões já dadas (Gravação de Tela, Rede Local). Se o Mac não permitir criar a identidade, o instalador avisa e o app segue com a assinatura temporária: nesse caso o macOS pode pedir as permissões de novo a cada atualização. Na primeira atualização depois de uma versão com assinatura temporária, remova o Mobile Runner da lista de Gravação de Tela e adicione de novo, uma vez.

Rodar o instalador de novo:

- reinstala a versão que está na pasta;
- não toca nos projetos, nas variáveis e nas sessões, que ficam na pasta de dados `~/.mobile-runner`;
- aceita variáveis opcionais, listadas no cabeçalho de `scripts/install.sh`.

As variáveis opcionais do instalador são estas. O cabeçalho de `scripts/install.sh` lista também uma terceira, para baixar as dependências de um espelho npm próprio quando a sua rede exige.

| Variável | Para que serve | Exemplo |
| --- | --- | --- |
| `MR_DATA_DIR` | Muda a pasta de dados do app. O padrão é `~/.mobile-runner`. | `MR_DATA_DIR=~/dados-runner scripts/install.sh` |
| `MR_APPS_DIR` | Muda a pasta onde o app é instalado. O padrão é `/Applications`, ou `~/Applications` sem permissão nela. | `MR_APPS_DIR=~/Apps scripts/install.sh` |

### Atualizar

As versões são as tags `vX.Y.Z` do repositório do Runner. Uma tag é um marcador fixo de uma versão no Git, como `v0.1.31`. O Runner procura uma tag nova ao abrir e uma vez por dia.

1. Olhe o rodapé do menu lateral. Ele mostra **Versão** com o número e, ao lado, **mais recente** ou **nova versão** com o número novo. Clique em **Verificar** para consultar de novo. Resultado esperado: o texto reflete a consulta. Se a consulta falhar, o rodapé diz **não foi possível verificar**; numa cópia que não veio do instalador, diz **sem atualização automática**.
2. Quando houver versão nova, um aviso aparece no topo da tela com **O que mudou**. Clique em **Atualizar**. Resultado esperado: o Runner baixa e prepara a nova versão (**Baixando a nova versão…**, **Preparando os arquivos necessários…**, **Preparando o aplicativo…**, **Finalizando…**) enquanto você continua usando a atual. Ao terminar, ele reinicia sozinho na versão nova.
3. Se houver sessões em andamento, o aviso diz “Pare as sessões em andamento para atualizar.” e o botão **Atualizar** fica desabilitado. Pare as sessões em **Sessões**. Resultado esperado: o botão liga e o Runner troca de versão e reinicia, sem novo clique se você já tinha pedido a atualização.
4. Confira a versão no rodapé do menu. Resultado esperado: ela mostra a versão nova, e o Runner não guarda cópia da anterior; para outra versão, rode o instalador de novo.

Uma sessão em andamento é uma execução ainda ativa. Pare cada uma com **Parar**; se a pergunta **Parar esta sessão?** aparecer, confirme em **Parar sessão**.

### O que o rodapé do menu mostra

| Texto do rodapé | O que significa | O que fazer |
| --- | --- | --- |
| **Versão** 0.1.31 · **mais recente** | Você está na última versão. | Nada. |
| **Versão** 0.1.31 · **nova versão** 0.1.32 | Há versão nova. | Clique em **Atualizar** no aviso do topo. |
| **não foi possível verificar** | A consulta ao repositório falhou. Passe o mouse no texto para ver o motivo. | Confira a internet e clique em **Verificar**. |
| **sem atualização automática** | A cópia não veio do instalador. | Reinstale com `scripts/install.sh`. |

## Se der errado

### “Esta cópia do Runner não veio do instalador.”

A atualização automática só funciona em cópias instaladas por `scripts/install.sh`. Reinstale pelos passos acima.

### “Não foi possível preparar a atualização.”

A versão atual continua funcionando. Clique em **Tentar de novo** no aviso. Se repetir, confira a internet e o acesso ao registro npm.

### “Não foi possível baixar a atualização. Confira a conexão e tente de novo.”

O download da versão falhou. Confira a internet e clique em **Tentar de novo**.

### “O repositório do Runner pediu credenciais. Confira seu acesso.”

O Git não conseguiu ler o repositório do Runner. Confira se a pasta `mobile-runner` ainda aponta para o GitHub (`git -C mobile-runner remote -v`) e tente de novo.

### “A instalação do Runner está incompleta. Execute o instalador novamente.”

Rode `scripts/install.sh` de novo, a partir da pasta `mobile-runner`.

### “Há sessões em andamento.”

Pare as sessões em **Sessões** (**Parar** e, se perguntar, **Parar sessão**) e tente de novo.

### O instalador falhou no Terminal

Leia a mensagem no Terminal. Ela começa com `ERRO:` e vem seguida de `Como resolver:`, que diz o requisito que faltou. Por exemplo, "Node.js não encontrado." pede instalar o Node.js LTS. Corrija e execute `scripts/install.sh` de novo. As mensagens do instalador são diferentes das da interface.
