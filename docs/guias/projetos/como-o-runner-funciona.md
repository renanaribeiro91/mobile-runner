# Como o Runner funciona

## Para que serve

**O que é:** o mapa das partes do Runner, do caminho de uma sessão e da tela da sessão.

**Quando usar:** quando você começa a usar o Runner, ou quer entender por que algo aconteceu.

Mostra, sem detalhe técnico, as partes do Mobile Runner, o caminho que uma sessão percorre até o app abrir e onde fica cada coisa na tela. Serve para quem chega agora ao time e para quem quer entender por que algo aconteceu.

O Runner tem quatro partes:

- **Janela:** o que você vê e clica.
- **Núcleo:** quem de fato prepara o código, compila, instala, observa e guarda os registros.
- **Aparelhos:** o navegador da sessão e o Android (emulador ou celular).
<!--mac-->
- **iPhone:** o simulador ou o aparelho, no Mac.
<!--/mac-->
- **Claude:** pede ao núcleo as mesmas coisas que você pede pela janela. Veja [Usar com o Claude](../claude/claude.md).

Um exemplo para fixar as partes. Você clica em **Iniciar sessão** na **janela**. A janela pede ao **núcleo** que prepare a Loja. O núcleo copia o código, instala as dependências e compila. Depois instala o app no **aparelho**, um emulador Android, e passa a ler o console e a rede dele. Você vê tudo na janela. Se o **Claude** estiver conectado, ele pede ao núcleo as mesmas coisas, e as sessões dele aparecem na mesma lista.

![As partes do Runner: a janela e o Claude falam com o núcleo, que roda o navegador e os aparelhos](../img/runner-partes.svg)

## Antes de começar

Tenha um projeto cadastrado e as ferramentas do computador prontas. Se faltar algo, veja [Cadastrar projeto](cadastrar-projeto.md) e [Ferramentas deste computador](../comecar/pre-requisitos.md).

## Passos

1. Escolha o projeto, o ambiente e a plataforma em **Nova sessão** e inicie. Resultado esperado: a sessão aparece em **Sessões**, com o estado e as etapas.
2. Acompanhe o caminho da sessão: o Runner entrega o código numa pasta isolada, roda os passos que o projeto configurou, compila para a plataforma, instala e abre o app no aparelho e espera a primeira tela. Resultado esperado: a linha de estado mostra a etapa atual e, em **Logs**, cada etapa traz o tempo que levou.

   ![O caminho de uma sessão: código, passos do projeto, build, aparelho e primeira tela](../img/runner-caminho-da-sessao.svg)

3. Use a tela da sessão, onde cada assunto tem um lugar só. Resultado esperado: você encontra cada coisa abaixo sem procurar em dois lugares.

   ![Onde fica cada coisa: cabeçalho, aparelho, Ambiente, Inspetor e Logs](../img/runner-onde-fica-cada-coisa.svg)

   - **Cabeçalho:** projeto, ambiente, plataforma e estado numa linha, com as ações (capturar, gravar, inspecionar, parar).
   - **Aparelho:** a imagem ao vivo, com o nome, o tipo e uma única indicação de conexão.
   - **Ambiente:** rede, localização (latitude e longitude), fonte, tamanho de tela e ações do app. O endereço do app, com Voltar, Avançar e Recarregar, é uma barra acima da tela. Mostra só o que a plataforma da sessão faz.
   - **Inspetor:** Elementos, Armazenamento e Store (o Desempenho é uma aba da sessão). Console e rede ficam em Logs.
   - **Logs:** tudo numa lista só: etapas do Runner, scripts do projeto, console do app, rede, log do próprio aparelho (origem Nativo) e o que o Claude fez.

4. Peça ao Claude o mesmo que faria na tela, com suas palavras: por exemplo, deixar o app sem internet, mostrar o que há no banco ou listar o que deu erro. Resultado esperado: o Claude faz o pedido ou diz as opções reais, nunca fica em silêncio.

### Exemplo de leitura da tela da sessão

| Você quer saber | Onde olhar |
| --- | --- |
| Em que etapa a sessão está | A linha de estado, no cabeçalho. |
| Se o aparelho está conectado | A indicação de conexão, junto da imagem do aparelho. |
| Por que o app não abriu | **Logs**, filtrando por erros. |
| O que o app guardou no aparelho | **Inspetor**, em Armazenamento. |
| Quais chamadas de rede o app fez | **Logs**, nas linhas de rede. |
| Como o app se comporta sem internet | **Aparelho e rede**, em rede. |

## Se der errado

- O app fica na tela de abertura: olhe **Logs** em Erros. A sessão avisa quando o app não abre a primeira tela e diz o último erro do console, por exemplo um recurso nativo que o app instalado não tem.
- A sessão para numa etapa: a linha de estado diz qual e por quê. Se o disco está quase cheio, o Runner avisa, e liberar espaço em **Ajustes** resolve.
<!--mac-->
- O iPhone físico não mostra o log do sistema: ele só existe no Simulador e no Android; o console e a rede do app continuam aparecendo.
<!--/mac-->

Para os outros casos, veja [Resolver problemas](../problemas/problemas.md).
