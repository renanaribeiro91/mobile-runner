# EXPERIENCE — Mobile Runner

Como o produto se comporta. Contrato para o acabamento da interface. A aparência está em [DESIGN.md](DESIGN.md).

Fonte: `ui/src/`. Onde o dono não decidiu, a decisão está marcada **[SUPOSIÇÃO]** e numerada (S1, S2…), para ser contestada pelo número.

## 2. Arquitetura de informação

Navegação lateral fixa, seis destinos, nesta ordem: Nova sessão, Sessões, Projetos, Agentes, Ajustes, Ajuda. A configuração tem três donos, e cada um tem o seu lugar: o **computador** (Ajustes), o **projeto** (página do projeto) e a **sessão** (só ao criar a sessão).

| Destino | O que é | Contém |
|---|---|---|
| Nova sessão | Escolher e iniciar | **Projeto** (pré-escolhido quando vem da página do projeto), **Rodar em** (Navegador, Android, iPhone), **Ambiente** e **Variante** (só quando o projeto tem mais de uma opção), **Código** (Live Reload ou Branch, com **Versão**), **Rodar junto com**, **Aparelho**, **Instalar no perfil** (Android com perfil de trabalho). Botão **Iniciar {Projeto}**: verifica e, estando tudo certo, inicia e abre Sessões. Lista de **Verificações** com a ação de cada item. Em Android e iPhone, a diferença de versão que o Runner já conhece aparece abaixo do resumo antes de iniciar, sem segurar o botão: o que ele adapta em texto discreto, o que pode impedir o app em aviso |
| Sessões | Acompanhar | Lista compacta: as sessões em andamento no topo e **Sessões anteriores** recolhidas, com **Selecionar todas** e **Excluir (N)**; cada linha da lista tem colunas fixas (nome e ambiente, plataforma, estado, hora e tempo decorrido) e o estado nunca quebra: em largura estreita a plataforma e a hora vão para uma segunda linha; toda linha de log abre do mesmo jeito, com a seta, e o detalhe sempre começa por nível, origem, fonte, código e data completa, seguido da mensagem inteira; a sessão aberta tem o mesmo cabeçalho em navegador, Android e iPhone: o seletor da sessão e a barra de ações única (**Abrir**, **Parar** ou **Iniciar novamente**, **Mais ações**), em sessão Web a barra **Tamanho da página** (aparelho, medidas, girar, zoom, DPR, aparelhos próprios), uma linha de fatos (branch e commit, estado, Live Reload), os avisos no formato único (ícone, o que aconteceu, o que continua funcionando e a ação), a linha de etapas (**Copiar código**, **Dependências**, **Preparar**, **Iniciar**), o aparelho ou simulador ao lado dos logs, e os detalhes com Branch, Autor do commit e Mensagem do commit |
| Projetos | Projetos cadastrados; cada um com a sua página | Lista com **Adicionar projeto** (Pasta do projeto, **Qual app?** quando há mais de um). Página do projeto com duas abas e o seletor **Versão** no topo (começa na branch da pasta e vale para as duas): **Visão geral** (onde roda, ambientes do arquivo com **Como configurar**, pasta, "Pronto para rodar" ou o que falta, com os avisos de versão, **Nova sessão**, menu **Mais ações** com **Remover projeto**) e **Configuração** (o próprio `.mobile-runner.json` num editor, com o modelo pronto quando não existe, e os valores das variáveis logo abaixo). |
| Agentes | Conectar o Claude Code ao Runner e dar a ele o que precisa | Um resumo (**Tudo pronto para o agente**, **Falta 1 item** ou **Faltam N itens** com o que falta e onde, ou **Acessos não conferidos**) e quatro passos fixos, sempre todos à vista: **1. Conectar o Claude Code** (Não instalado com **Ver como instalar**, Não conectado com **Conectar**, Desatualizado com **Atualizar conexão**, Conectado com **Desconectar**; **Em uso** troca o selo enquanto o agente usa o Runner), **2. Runner Copiloto** (opcional; o agente e as 7 habilidades sempre listados, com **Instalar** ou **Remover**), **3. Acessos no computador e nos aparelhos** (um grupo por Mac e por celular conectado, cada item Liberado, Falta liberar com **Como liberar** e **Liberar** quando o Runner faz sozinho, ou Não conferido; sem celular, o grupo "Nenhum celular conectado") e **4. O que o agente pode fazer no app** (a chave **Agente pode tocar e digitar**, os estados Permitido e Só leitura e uma linha por plataforma) |
| Ajustes | O que o Runner precisa neste computador | Ferramentas por plataforma (**Para rodar no navegador**, **Para rodar no Android**, **Para rodar no iPhone**) e **Rede e segurança**, com **Verificar de novo**; cada ferramenta tem o próprio botão e o próprio andamento, e a verificação que o Runner faz sozinho não muda nada na tela até ter a resposta; o projeto que ainda não acompanha a ferramenta vira uma linha com a quantidade na linha dela, e os nomes abrem no clique; recolhidos **Download das dependências (npm)**, **Certificado da empresa** e **Liberar espaço** (lista **O que o Runner ocupa**, item por item, com caixa só nos que fazem sentido escolher e a consequência de cada um; o que o Runner limpa sozinho não aparece como escolha). Não cita projeto |
| Ajuda | Guias | 20 guias em grupos, busca, anterior/próximo |

Elementos transversais: **banner de atualização** (topo da área principal, acima de qualquer tela), **selo de pendências** no item Ajustes da navegação (conta itens bloqueantes), link "Ir para o conteúdo".

Regras de navegação:
- Telas já abertas continuam montadas: voltar não perde o que foi digitado. Ajustes e Nova sessão existem desde a abertura; Projetos, Sessões e Ajuda carregam na primeira visita e depois ficam montados.
- Todo erro que depende de outra tela leva a ela com **um botão** (Abrir Ajustes, Configurar variáveis, Informar valor, Ver requisitos) e, quando há campo, foca nele.

## 3. Voz e tom

- **Frase de produto, voz ativa, 2ª pessoa implícita.** "Falta o Git" e não "GIT_REQUIRED". "Instale o Git e verifique de novo", não "É necessário que o Git seja instalado".
- **Duas partes, nesta ordem:** o que aconteceu (curto), depois o que fazer (uma ação). Nunca só o problema.
- **Uma ação por mensagem**, a do ambiente da pessoa (ver seção 4). Alternativas ficam em "Ver outras opções" recolhido. **[S2]**
- **Sem culpa, sem alarme:** nada de "Erro fatal", "Falha crítica", exclamação, caixa alta. Tom calmo e específico.
- **Verbo no botão:** "Instalar Node", "Informar token", "Liberar espaço", "Verificar de novo". Nunca "OK", "Sim", "Enviar". Confirmação destrutiva repete o verbo da ação ("Parar sessão", "Remover projeto").
- **Progresso:** gerúndio com reticências e, se houver, a etapa e o percentual: "Baixando Node… 42%". Ao terminar, passado curto: "Node instalado."
- **Sucesso é discreto:** confirmação em linha que some sozinha em 2,5 s. Falha e aviso ficam até a próxima ação.
- **Vocabulário fixo:** projeto, ambiente, sessão, aparelho, Rodar junto com. Não alternar com repositório/stage/device/remote na mesma tela. (Os rótulos de produto adotados estão em `docs/referencia/tema-e-tokens.md`.)
- **Números e datas:** formato pt-BR; hora relativa só enquanto a sessão roda ("há 12 min").

### 3.1 Glossário: termo interno e palavra do usuário

Uma coisa, um nome, em todas as telas, mensagens, botões, logs de produto e guias. A coluna da direita é a única forma permitida na interface; a da esquerda só existe no código. **[S7]**

| Termo interno | Palavra do usuário | Observação |
|---|---|---|
| digest, hash, SHA, checksum | (não aparece) | Só no log da sessão e no MCP |
| preflight | **Verificação** (verbo: "Conferir") | Tela: "Iniciar {Projeto}" (verifica e inicia); resultado: lista de **Verificações** |
| plan | **Plano** | O que o Runner vai fazer antes de iniciar; aceito, é palavra comum |
| workspace | **Cópia isolada** do projeto | Nunca "workspace"; explique: não altera a sua pasta |
| manifest | **Configuração do projeto** | O arquivo `.mobile-runner.json` é "arquivo do projeto" |
| contrato | **Arquivo do projeto** (só para o arquivo) | Para o resto, "configuração" |
| adapter | (não aparece) | Se necessário: "suporte a [Android/iPhone/Web]" |
| stage | **Ambiente** | Desenvolvimento, Homologação, Produção |
| bucket | (não aparece) | Se aparecer, descrever o que guarda ("pasta de arquivos do projeto") |
| remote, remoteEntry | **Rodar junto com** [outro projeto] | O serviço integrado é "projeto integrado"; sem "remote" |
| host | **Projeto principal** | Em contexto de projeto integrado. Em rede: "este computador" |
| variante, flavor, scheme | **Variante** na Nova sessão; **Flavor (Android)** e **Scheme (iOS)** na aba Configuração | Variante só onde o projeto declara |
| perfil, profile | **Configuração** (do app nativo) | "Perfil nativo" vira "Build" |
| readiness | **Pronto** / "Aguardando o servidor" | Nunca "readiness" nem código |
| checkout | **Pasta do projeto** | |
| artifact | **App gerado** (arquivo APK/IPA) | |
| device, dispositivo | **Aparelho** | Emulador e simulador são tipos de aparelho |
| criar emulador, criar simulador | **Criar aparelho** | Mora ao lado da lista **Aparelho** (Nova sessão e Instalar arquivo): janela com **Modelo** (agrupado por família, do mais novo ao mais antigo, com o tamanho de tela quando a ferramenta informa) e **Sistema**; o aparelho criado já vem escolhido. **Apagar aparelho** só aparece nos que o Runner criou e fica desabilitado com o aparelho ligado |
| session | **Sessão** | |
| registry | **Download das dependências (npm)** da empresa | |
| toolchain | **Ferramentas** | |

Vocabulário decidido:

| Hoje | Fica | Regra |
|---|---|---|
| projeto / repositório / app | **Projeto** (o que a pessoa cadastra). **App** só para o aplicativo gerado ou aberto no aparelho. **Repositório** só na frase "repositório Git" quando se fala de onde o código vive | A navegação e a página se chamam **Projetos** **[S8]** |
| parar / encerrar / finalizar | **Parar** (sessão, aparelho, servidor) | Estado: "Parada". Nunca encerrar ou finalizar para o mesmo ato. "Concluída" é só resultado de uma execução que terminou sozinha |
| aparelho / dispositivo / device | **Aparelho** | |
| variante / flavor | **Variante** | |
| ambiente / stage / environment | **Ambiente** | |
| iniciar / rodar / executar | **Iniciar** (a sessão), **Rodar** (o app: "Onde rodar") | "Executar" só nos títulos dos guias (Executar no Android) |
| plataforma | **Rodar em** na Nova sessão; **Plataforma** nas listas | Valores: Navegador, Android, iPhone |
| configuração / ajustes / settings | **Configuração** | |

Antes e depois (modelo de redação):

| Nunca | Sempre |
|---|---|
| `GIT_REQUIRED` · `prerequisite.code` | "O Git não está instalado. Instale o Git e clique em Verificar de novo." + botão **Ver como instalar** |
| `"status": "INSPECTED"` · `"execution": "NOT_RUN"` | Projeto analisado. Título "Pronto para rodar" ou "Falta 1 item" |
| `"fix": {"darwin":…, "win32":…, "linux":…}` | Só a instrução do sistema em que a pessoa está |
| `BLOCKED` | "Bloqueado" no selo, e abaixo o motivo em frase |

## 4. O que nunca aparece para o usuário

Regra central. Motivo: o Runner já exibiu na tela um despejo de objeto interno (`"status": "INSPECTED"`, `"execution": "NOT_RUN"`, `"prerequisite": {"code": "GIT_REQUIRED"}`, `"fix": {"darwin":…}`). Produto de empresa grande não expõe dado interno; expõe resultado, motivo e próximo passo.

### 4.1 Nunca no caminho principal

1. **JSON de objeto interno**, em bloco, em `<pre>`, em tooltip ou concatenado em texto. Isso inclui relatório de verificação, plano, inspeção, resposta de IPC.
2. **Código de erro** (`GIT_REQUIRED`, `NODE_RUNTIME_MISSING`, `TOOLCHAIN_UNAVAILABLE`…). O código serve para o Runner decidir o botão e a frase, não para a pessoa ler.
3. **Status em CAIXA ALTA** (`INSPECTED`, `NOT_RUN`, `BLOCKED`, `READY`, `APP_READY`). Traduzir para rótulo: Pronto, Falta, Em execução, Parada.
4. **Nome de campo de schema** (`planDigest`, `readiness`, `repositoryId`, `corporateCaFile`, `capabilities`).
5. **Hash, digest, checksum, SHA** (do plano, do commit, do artefato).
6. **Id de sessão, de repositório, de ambiente interno** e qualquer UUID.
7. **Caminho absoluto da máquina** em texto corrido. Mostra-se o nome do projeto; a pasta fica em "Detalhes do projeto" (caminho curto, últimos dois níveis visíveis, completo no tooltip e no botão Copiar).
8. **Instrução de outro sistema operacional.** Quem está no Mac nunca vê `win32` nem `linux`; a lista por sistema é resolvida antes de chegar à tela.
9. **Chaves de variável, valores de segredo, tokens.** Só o nome da chave, nunca o valor (já é regra do AGENTS.md).
10. **Termos de arquitetura:** IPC, manifest, digest, checkout, readiness, preflight, stage, adapter, spawn.

### 4.2 O que aparece no lugar

Padrão obrigatório de toda mensagem de pendência ou falha:

1. **Frase de produto** que diz o que está acontecendo, sem termo interno.
2. **Uma ação** só, como botão primário. O rótulo é o verbo.
3. **A do ambiente dele:** o sistema operacional, a plataforma escolhida e o projeto selecionado decidem a ação. Ele não escolhe entre três comandos.

Exemplo: `GIT_REQUIRED` no Mac vira "O Git não está instalado. Instale o Git e verifique de novo." com **Ver como instalar** abrindo a instrução do macOS.

### 4.3 Onde ficam os detalhes técnicos

**[S3]** Ids, códigos e hashes não aparecem na tela: a tela diz a frase do produto e a ação. Os códigos ficam no log da sessão e nas respostas do MCP, para quem precisar falar com a TI.

### 4.4 A exceção legítima

O `.mobile-runner.json` é a identidade do projeto e aparece como texto na aba Configuração, para editar. Regras:
- sem arquivo na versão, o editor já traz um modelo pronto e o botão **Criar configuração**;
- **Salvar no projeto** grava o arquivo na pasta, dizendo em qual branch; erro de sintaxe mostra "Linha N, coluna M" e erro do validador mostra o campo, sem salvar e sem perder o texto;
- para rodar, a pessoa só escolhe o ambiente e a plataforma que o arquivo define; nenhum seletor de script do `package.json` existe na tela;
- fora da branch da pasta, o editor abre só para leitura.

Os logs de sessão também são texto técnico por natureza, mas pertencem a uma tela própria (Logs), pedida pela pessoa, com busca e cópia.

## 5. Variáveis do projeto: uma porta só

Tudo que o projeto precisa para rodar e **não está no Git** é configuração, e mora num lugar só: a aba **Variáveis** da página do projeto. Não existe conceito solto de "arquivo que só existe no seu computador" numa caixa de texto à parte.

A aba mostra o ambiente escolhido e, para ele:
- **Variáveis sem valor** e **Variáveis configuradas** (recolhidas como "N configuradas"): a lista vem do que o projeto declara. Preencher no Runner sobrescreve o que o projeto define; sem valor, vale o do projeto. **Informar valor** (ou **Trocar valor**) abre um campo de senha, limpo após salvar; o valor vai para o cofre do sistema.

Regras:
1. **O Runner descobre, a pessoa confirma.** As variáveis exigidas vêm do arquivo do projeto e do que os comandos pedem; a pessoa só informa o valor.
2. **Apontar é com seletor nativo.** Caminho absoluto digitado à mão não é aceitável em produto desktop.
3. **O Runner só sobrescreve o que a pessoa preencheu.** Variável sem valor no Runner não é enviada, não aparece como falta e não bloqueia: vale a definição do projeto.
4. **O conteúdo nunca vai para a tela nem para o log.** A tela mostra o nome da variável e se está configurada. Valor de segredo e conteúdo de arquivo são redigidos em qualquer saída.
5. **O projeto da pessoa não é escrito.** A cópia do projeto é somente leitura; a configuração vive no armazenamento do próprio Runner e o arquivo é copiado para a cópia da sessão na hora de rodar.

**Por que o recurso existe** (não remover): o Runner monta a cópia do projeto a partir do Git; o que a versão traz entra inteiro, mas arquivo ignorado não chega lá sozinho e o build falha. Caso real provado: `.env.local`.

## 6. Padrões de componente (comportamento)

- **Botão:** quatro papéis. *Primário* (um por área visível, a ação que avança), *secundário* (padrão), *ghost* (ação terciária, ex.: Copiar), *perigo* (contorno vermelho, nunca preenchido). Ação assíncrona: desabilita, mostra ícone girando e verbo no gerúndio, `aria-busy`. Um clique por vez (sem duplo envio).
- **Selo (badge):** estado curto, sempre com texto; cor nunca é o único sinal. Tons: ok, atenção, perigo, destaque, neutro.
- **Aviso em linha:** `notice` (ok/atenção) ou `role="alert"` (falha). Aparece junto à ação que o gerou, nunca num toast que some antes de ser lido (exceto o sucesso discreto de 2,5 s).
- **Lista de verificação:** ícone de estado, título, uma frase, ação à direita (abaixo do texto em janela estreita). Pendências primeiro, prontos por último.
- **Recolhível:** um único padrão (`details`, chevron em CSS). Usado para o que é secundário ou técnico. Abre sozinho só quando um item pendente o exige (ex.: registro npm, certificado, espaço em disco).
- **Confirmação:** diálogo modal nativo só para ação destrutiva. Esc e Cancelar fecham; o foco volta a quem abriu. Texto diz o que acontece e o que não é apagado.
- **Ambientes:** aparecem na ordem declarada pelo projeto e o primeiro é o padrão. Nenhum ambiente tem tratamento especial.
- **Abas:** para alternar visões do mesmo objeto (Visão geral, Configuração). Navegação por setas, aba selecionada com sublinhado de destaque.
- **Campos:** rótulo sempre acima e visível; texto de ajuda abaixo; placeholder é exemplo, nunca substitui rótulo. Segredo é `password`, limpo após salvar.
- **Caminho:** `ShortPath` (início truncado, últimos dois níveis fixos, completo no tooltip, botão Copiar).
- **Projeto ligado em execução:** a linha mostra o fato da sessão que roda, lido dela: versão, porta e desde quando. Escolha **Seu código** na mesma versão: "Vai usar a que já está rodando". **Seu código** em outra versão: a outra continua e esta inicia ao lado; se a porta for fixa e estiver ocupada, o plano diz quem a usa e oferece **Parar a outra e usar esta**, e confere de novo. **Endereço publicado**: a sessão local continua, não afeta o app, e **Parar** é opcional, com confirmação; nunca é automático.
- **Projetos ligados na sessão aberta e na Nova sessão:** uma lista compacta, uma linha por projeto: o nome à esquerda e, à direita, um seletor com **Seu código** e **Endereço publicado** que mostra sempre o que o núcleo usa de fato. O título traz o resumo (“Projetos ligados · 2 de 3 no seu código”) e, com mais de três projetos, a lista rola sem empurrar a tela. O estado fica na linha: **Reiniciando o servidor do app…**, **Parado por você**; só o código que falhou ao subir ganha aviso.
- **Sessão sem uso:** em Sessões, o projeto ligado que roda sem nenhum app vivo usando aparece com **Sem app usando** e **Parar**.
- **Cartão de escolha (plataforma):** opção indisponível fica visível e desabilitada com o motivo, não some.

## 7. Padrões de estado

| Estado | Comportamento |
|---|---|
| **Vazio** | Ícone, título curto, uma frase, **uma** ação primária ("Nenhum projeto ainda" → Adicionar projeto; "Nenhuma sessão ainda" → Iniciar sessão, e só quando também não há instalações). Nunca tela em branco nem lista sem explicação |
| **Carregando** | Esqueleto de linhas (não spinner solto) para listas e telas; spinner no botão para ação. Texto "Carregando…" para leitores de tela. Movimento desligado com `prefers-reduced-motion` |
| **Verificando / progresso** | Frase com a etapa. Barra de progresso quando há percentual; indeterminada quando não há. Cancelável se a operação puder ser cancelada, e o cancelamento diz "Cancelando…" |
| **Erro** | Frase do catálogo de mensagens (`src/shared/domain/errors/error-messages.mjs`), não o código. Uma ação. Sem resposta no catálogo: mensagem genérica de produto (CORE_FAILURE), nunca o código cru |
| **Sucesso** | Confirmação discreta em linha, some em 2,5 s |
| **Bloqueado** | Selo "Bloqueado" + frase do motivo + botão para a tela que resolve. O botão de iniciar fica desabilitado e a pessoa vê por quê |
| **Lista longa** | Sessões anteriores recolhidas em **Sessões anteriores (N)**. Logs numa grade só (hora com milissegundos, nível, origem, mensagem em uma linha) com busca e destaque; abaixo da busca, os chips de **Nível** e de **Origem** com a contagem discreta (a contagem de um respeita o outro) e **Limpar filtros**; só linhas consecutivas idênticas juntas em `×N` (Rede nunca junta); grupos do console (`console.group`) viram um nível da lista, `▸ título (N)`, que abre e fecha na própria lista (`groupCollapsed` começa fechado, busca e filtro abrem todos) e o fim do grupo nunca é linha; `%c` some e `%s %d %i %f %o %O` são substituídos como no Chrome; Build e Runner em blocos por etapa (a que falhou abre, as concluídas ficam fechadas) e rolagem virtual. Com o mouse sobre a lista, uma linha selecionada ou texto selecionado, a lista não se move: o que chega espera e o botão diz “N novas linhas”. Clicar numa linha abre o **painel lateral** (não modal, largura arrastável e lembrada): tabela campo/valor, copiar por campo e, ao lado, **Mostrar só isso** e **Esconder isso** (etiquetas removíveis acima da lista); no console, **Copiar mensagem**, **Copiar com a pilha** (uma linha por chamada, arquivo:linha em destaque) e **Copiar objeto**; na rede, **Copiar cURL** e o menu **Copiar como** (fetch, cURL do Windows, URL, resposta, requisição, requisição e resposta, tudo), pelo teclado e com “Copiado”. Cada conteúdo abre no melhor formato (JSON em árvore, XML, HTML, JavaScript e CSS indentados, formulário e parâmetros da URL em tabela, Base64 com o tamanho), com **Formatado** e **Original**; a cópia segue a visão ligada, e o que passa de 200 KB abre como veio e formata no clique. ↑/↓ trocam o evento, Esc ou X fecham, e em área estreita (lista com menos de 360 px) o painel ocupa a largura com **Voltar à lista**. Projetos: seletor, não paredão |
| **Resposta durante a compilação** | O core nunca fica mais de 100 ms sem responder, nem com dezenas de megabytes de saída do `xcodebuild` ou do Gradle: a saída é lida em fatias curtas, com as variáveis do ambiente escondidas numa só passada, e `session.list` e os logs respondem no mesmo ritmo. A janela não mostra "Sem resposta do Runner" por causa de uma compilação. Na segunda sessão com o mesmo código nativo o log diz "App nativo igual ao da sessão anterior: reaproveitado" e a compilação não roda; se o nativo mudou, diz "Código nativo mudou: compilando" |
| **Texto ou caminho comprido** | Nunca estoura o layout. Nome de projeto e caminho truncam com reticências e mostram o completo no tooltip; texto de mensagem quebra em qualquer ponto (`overflow-wrap`); código e log rolam na horizontal dentro da própria caixa |
| **Janela estreita** (abaixo de 760 px) | Navegação vira faixa no topo, ações das linhas descem para baixo do texto, colunas do histórico se reduzem. Mínimo suportado: 360 px sem rolagem horizontal da página **[S5]** |
| **Janela larga** | Conteúdo centralizado com largura máxima de 1240 px; texto corrido limitado a ~72 caracteres. Nunca esticar linha de leitura |
| **Sessão ao vivo (≥ 1100 px)** | Painel de aparelho ao lado da lista, fixo ao rolar. Abaixo disso, empilha |
| **Atividade do agente** | O que o Claude faz na sessão entra nos Logs como a origem **Agente**, na mesma linha de 24 px: verbo e alvo em português ("Tocou em "Entrar"", "Digitou no campo E-mail", "Mudou a localização"); falha traz **falhou** na linha, e aberta a linha diz "Deu certo" ou "Não deu certo" e quanto levou. O que a pessoa faz na tela não entra. Na imagem do aparelho, o alvo do Claude ganha um contorno (um círculo, quando foi um ponto) que some em cerca de 1 segundo e fica parado com movimento reduzido; no iPhone espelhado, só quando a imagem tem a proporção da tela. Na web não há contorno |
| **Pedido que apaga dados** | Um diálogo, em qualquer tela: "Desinstalar o app?", "Apagar os dados do app?" ou "Restaurar as permissões?", com o app e o aparelho nomeados, **Permitir** e **Cancelar** (Esc também cancela). Nada é aprovado sozinho; cancelar não deixa o Claude apagar nada. Vários pedidos esperam em fila |
| **Controle do aparelho** | Igual para navegador, Android e iPhone (Simulador ou físico). Um aviso calmo sob o cabeçalho da sessão, sem vermelho, que nomeia o aparelho pelo nome dele e o que falhou (ver e tocar na tela por aqui), o que segue funcionando (app, logs e Live Reload, quando o app está conectado), a causa e a ação: "Preparando o controle de <aparelho>" (na primeira vez leva alguns minutos); se passar de 1 minuto vira "O controle de <aparelho> não ficou pronto" com **Tentar de novo**, que recomeça o controle sem reiniciar a sessão; "Não encontrei <aparelho>", "<aparelho> está em uso por outro programa" e o bloqueio por permissão, confiança, cabo ou rede, todos com **Verificar de novo**; o limite quando o controle cai para o iPhone Mirroring; e, sempre que o agente do iPhone de verdade está rodando (com cabo ou sem), o aviso de que ele aceita comandos de quem estiver na mesma rede Wi-Fi. Some quando está tudo pronto. A lista de aparelhos da Nova sessão e da instalação muda só quando um aparelho liga, desliga ou conecta, sem reler ao focar a janela |
| **Aba Agentes** | Cada passo é um cartão do padrão das outras abas: título, descrição, selo e ação em colunas fixas (selo 172 px, ação 148 px), então um estado novo troca só o selo, o texto ou a ação no lugar. Selos têm no máximo duas palavras e nunca quebram a linha; a explicação fica no texto. A aba entra inteira de uma vez (um esqueleto só no primeiro carregamento) e depois nunca volta a ele. Falha de uma ação vira mensagem em linha abaixo do passo, com o estado anterior visível; botão ocupado mostra o progresso na mesma largura e o duplo clique não repete a ação. Os acessos nunca somem quando liberados (viram Liberado) e uma leitura que falha diz Não conferido, nunca "Tudo pronto". A aba só confere enquanto está visível; ao voltar, confere uma vez. Fora do macOS não aparece nada de iPhone nem de Simulador |
| **Agente pode tocar e digitar, na sessão** | Uma linha só, acima do aparelho e dos logs, igual no navegador, no Android e no iPhone. A chave é a permissão de agir; desligada mostra **Só leitura**. O ⓘ diz o que ela permite agora e como o agente toca naquela plataforma. Não há outro controle na linha: o automatizador do iPhone é assunto do Runner. **Agente nesta sessão**, no fim da linha: **Agindo** enquanto uma chamada do agente roda (e por 10 s depois), **Parado** quando não. A tela e o toque da pessoa nunca dependem da permissão |
| **Estado "Em execução"** | De app num aparelho só aparece com o app aberto nele; antes mostra a etapa (**Abrindo o app**, **App gerado**). **App fechado**, **A página do app parou** e **Aparelho desconectado** vencem o "Em execução". Com o aparelho desconectado esse é o único aviso do aparelho (o de controle some); num emulador (fechado pelo X) ou num Simulador desligado traz **Ligar o aparelho de novo**, a mesma ação nos dois: liga sem janela, reabre o app e a imagem volta; no iPhone físico pede para reconectar. Página parada é o app aberto com a tela perdida por mais de 8 s (o alvo do inspetor some e o app continua rodando): o aviso traz **Recarregar o app** (fecha e abre) e **Abrir de novo**, as mesmas ops do agente (`device_app relaunch` e `launch`), e some quando a página volta |
| **Live Reload** | Um estado só, vindo do núcleo, igual na janela e no Claude: configurado (a sessão ainda sobe), ativo (selo e a nota de que o app precisa do Runner), indisponível com o motivo (app completo que só é observado, ou projeto sem servidor web no ambiente: aviso **Sem Live Reload**) e falhou (aviso **O Live Reload não está funcionando** com o motivo e **Parar para iniciar de novo**). Sessão que terminou não mostra estado |
| **Aparelho/Espelho** | Cabeçalho: nome · tipo (Aparelho físico, Emulador ou Simulador) · versão do sistema (por exemplo "Android 15" ou "iOS 26.5"), lida do próprio aparelho ao iniciar a sessão; sem a versão, o cabeçalho mostra só nome e tipo. **App aberto** só aparece quando o Runner confirmou que o app abriu no aparelho. Estados: conectando, ao vivo, sem sinal (com **Reconectar**), gravando (indicador). Nenhuma ação de aparelho é oferecida enquanto não há sinal |

### Parar, excluir e Liberar espaço

Valem iguais para sessão Web, Android, iPhone, Simulador e emulador.

- **Parar pergunta só quando afeta outra coisa:** outra sessão que a usa, uma gravação em andamento ou o compartilhamento na rede local ligado; a pergunta diz qual. Sem isso, **Parar** para direto: os logs ficam e **Iniciar novamente** traz a sessão de volta. A mesma regra vale em Web, Android e iPhone.
- **Arquivos salvos (captura, gravação, logs):** vão para a pasta de gravações do Runner com o nome projeto, branch, o que é e a data e hora; o aviso é um só, **Salvo em** a pasta com **Mostrar na pasta**, e some depois de alguns segundos.
- **Compartilhar na rede local:** o botão fica com as ações da sessão; o link e o QR mostram "O celular precisa estar no mesmo Wi-Fi. Vale até HH:MM." e, vencido, "Compartilhamento encerrado".
- **Parar que falha:** a sessão fica em **Não parou**, com o aviso do que aconteceu e o botão **Tentar parar de novo**; o Runner lê os processos reais e, se já morreram, a sessão passa a **Parada**. Nunca fica em **Parando** para sempre.
- **Excluir:** o que não pode sair fica com a razão dita por sessão: em andamento, "Pare a sessão antes de excluir"; sem confirmação de que parou, "O Runner não conseguiu confirmar que parou" com **Verificar de novo**. A pasta de uma sessão com processo vivo nunca é apagada. Sessão sem processos próprios (nativa, instalação interrompida) sempre pode ser excluída.
- **Avisos de uma ação** (parar, excluir, iniciar novamente, mostrar o app) pertencem ao estado em que nasceram: somem quando o estado muda, quando a ação é refeita e quando a tela é deixada. Várias paradas podem andar ao mesmo tempo.
- **Liberar espaço:** mede de novo ao abrir, ao voltar à tela e quando uma sessão muda. Quando algo bloqueia, diz quem (pelo nome do projeto, em andamento ou sem confirmação de que parou), o que fica disponível quando parar e leva a **Ver sessões**.
- **Selo do Live Reload:** "aguardando" até o aparelho pedir a primeira tela e "conectado" depois, sem voltar atrás por falta de pedidos novos (o app em uso não pede nada).
1. Fundação

- **Produto:** o Runner faz qualquer projeto Angular/Ionic rodar no navegador, no Android e no iPhone, com Live Reload, sem a pessoa configurar ambiente. Ela cadastra a pasta Git, escolhe onde rodar; o Runner cuida do resto.
- **Formato:** app desktop (Electron + React), janela redimensionável. Sem versão mobile da interface. Funciona offline; o que depende de rede (registro npm, atualização) diz isso quando falha.
- **Temas:** escuro (padrão, mesmo se o sistema for claro), claro e automático (segue o sistema). Seletor de três ícones no rodapé da navegação, preferência guardada no aparelho, aplicada antes do primeiro desenho. Nenhuma tela existe em um tema só.
- **Idioma:** PT-BR. Termos de ferramenta (Git, Node, Gradle, Xcode, Android, iOS) ficam como são; todo o resto é linguagem de produto.
- **Quem usa:** pessoa de desenvolvimento, não de infraestrutura. Quer ver o app rodando; não quer aprender como o Runner funciona por dentro.
- **Regra de aceitação, "tudo claro do que é":** todo elemento visível (título, rótulo, campo, select, opção, botão, selo, coluna de tabela, estado vazio, mensagem, tooltip) tem de ser compreensível por um desenvolvedor que nunca viu o Mobile Runner e não conhece o motor por dentro. Teste: leia o elemento sozinho, sem a tela em volta. Se ele não disser o que é, para que serve ou o que acontece ao clicar, é **defeito**, não estilo. Rótulo que só faz sentido para quem leu o código reprova a tela. Os casos concretos ficam no inventário `docs/ux/auditoria-telas.md` (agente `ux-auditoria`); este documento define a regra, aquele lista as violações.
- **Princípio:** cada elemento na tela tem de responder "por que a pessoa precisa ver isso agora?". Sem resposta, sai (ou vai para a seção 4).

### Instalar

Vale igual para Android (emulador e aparelho), iPhone (Simulador e aparelho), Branch e arquivo.

- **Uma operação, não um botão preso:** **Instalar** não trava a tela nem a lista de aparelhos; cada clique cria uma instalação e volta na hora. Duas instalações em aparelhos diferentes andam juntas; pedir de novo a mesma para o mesmo aparelho mostra a que já existe.
- **Instalação na lista de Sessões:** a instalação é uma linha da mesma lista e da mesma tabela das sessões, ordenada por horário. Colunas com cabeçalho: Projeto (nome do projeto ou do app), Versão, Código (branch e commit), Ambiente, Aparelho (ícone da plataforma e nome), Estado, Horário e Duração; campo sem valor fica em branco, sem separador. Toda linha leva a tag do que ela é, no mesmo lugar: **Desenvolver** (código local, Live Reload), **Testar uma branch** (branch ou tag) ou **Instalação**, lida do modo e da origem gravados no registro. Etapas: **Aguardando**, **Preparando**, **Gerando**, **Instalando**, **Validando**; fim: **Concluído**, **Falhou**, **Cancelado** ou **Desconhecido** (o Runner foi fechado no meio). Sem percentual inventado. Os filtros, a busca e a seleção valem para as duas.
- **Detalhe da instalação:** clicar abre a mesma tela do detalhe da sessão, com os campos rotulados (Projeto, Versão, Código, Ambiente, Aparelho, Tipo; o campo vazio não aparece, nem o rótulo) e só os logs: as etapas com hora e severidade, ao vivo. Sem abas de inspeção. O erro de uma instalação que falhou aparece em destaque.
- **Ações:** **Cancelar** enquanto ainda não chegou ao aparelho, **Tentar de novo** depois de falha, cancelamento ou desconhecido, **Excluir** com a instalação encerrada (também pela seleção da lista, junto com sessões). Ao começar uma instalação (na Nova sessão ou com **Tentar de novo**), o Runner vai para Sessões com ela aberta, como numa sessão; uma instalação que chega de fora (o Claude, pelo MCP) entra na lista e não tira a pessoa de onde está.
- **Repetir as mesmas escolhas (o núcleo decide, a tela reflete):** com uma instalação em andamento com exatamente as mesmas escolhas (projeto, origem ou arquivo, ambiente, aparelho), o botão fica **Instalando…**, desabilitado, e o aviso tem **Ver em Sessões**, que abre essa instalação. Outro aparelho, outra branch ou outro ambiente deixam o botão livre; outro aparelho instala em paralelo e o mesmo aparelho entra na fila, com o aviso **Aguardando a instalação em <aparelho> terminar**. Quando a última instalação idêntica terminou, o botão vira **Instalar de novo** (reinstalar por cima mantém os dados do app). Uma sessão idêntica a uma em andamento (mesmo projeto, código, ambiente, variante, plataforma e aparelho) não abre uma segunda: o botão vira **Abrir a sessão em andamento** e leva até ela. O MCP (`session_run`) devolve a sessão existente do mesmo jeito.
- **Versão sempre visível:** a de uma instalação por arquivo é a que o pacote declara (`versionName`, `CFBundleShortVersionString`); um registro antigo sem versão continua sem ela: o arquivo no caminho pode ter mudado, e a versão lida dele seria falsa.
- **Resultado na Nova sessão:** vem da lista, só para a mesma escolha (projeto, plataforma, ambiente e versão); trocar de projeto ou de escolha não mostra o resultado de outra.
- **Abrir o app é a última etapa:** se o app fecha sozinho ou não abre, a instalação continua **Concluída**, com o aviso e o **Ver etapas**.
- **Aparelhos:** a lista muda quando um aparelho entra ou sai; erro ao listar aparece como erro com **Tentar de novo**, nunca como "nenhum aparelho".
- **Os três modos na Nova sessão:** cada opção diz, na hora de escolher, em uma linha curta e igual na Web, no Android e no iPhone: o que roda (a sua pasta com recarga, uma branch fixa, o app completo), se precisa do Runner aberto (sim, sim, não: o app funciona sozinho), se a sessão é acompanhada em logs, rede e tela (sim, sim, não) e quais projetos ligados valem (local ou de uma branch, local ou de uma branch, endereço publicado). O resumo antes de iniciar diz o mesmo da escolha feita; com projetos ligados, em **Instalar o app**, a tela não oferece a seção.

## 8. Primitivas de interação

- **Teclado primeiro:** tudo que é clicável é focável, com ordem lógica e foco visível de 2 px. Esc fecha diálogo; setas navegam abas e o índice da Ajuda.
- **Foco que acompanha a intenção:** botão de pendência abre a seção recolhida, rola até o campo e dá foco nele. Ao abrir Requisitos, o foco vai ao título. Ao fechar diálogo, volta ao gatilho.
- **Uma ação por vez:** durante uma operação, a ação some ou desabilita; nunca dois cliques gerando duas execuções.
- **Verificar antes de iniciar:** **Iniciar {Projeto}** verifica e, estando tudo certo, inicia e abre Sessões; com pendências, a lista de verificações diz o que fazer e o botão serve para tentar de novo. Mudou uma escolha: a verificação anterior deixa de valer. **[S4]**
- **Copiar:** botão explícito, resposta "copiado" por texto e para leitor de tela; falha de cópia diz como fazer à mão.
- **Persistência leve:** tema e "versão vista" ficam no aparelho; falha de armazenamento não quebra nada.
- **Atualização:** o banner nunca interrompe. **Atualizar** baixa, prepara e aplica sozinho quando não há sessão em andamento; havendo, espera e diz "Pare as sessões em andamento para atualizar." A versão anterior é apagada ao concluir a troca.

## 9. Piso de acessibilidade (comportamental)

Mínimo aceitável; abaixo disso, a tela não é entregue.

- Todo controle tem nome acessível (botões só de ícone incluídos); nome de ação repetida inclui o objeto ("Copiar de [linha]", "Ver logs de [sessão]").
- Cor nunca é o único sinal: todo estado tem ícone e texto. Texto passa AA (4,5:1) nos dois temas, inclusive sobre superfícies tingidas; borda de campo passa 3:1.
- Foco sempre visível; nenhuma armadilha de foco fora de diálogo modal.
- Regiões vivas: resultado de verificação, progresso e cópia anunciados (`aria-live` / `role="status"`); falha usa `role="alert"`.
- Estrutura: um `h1` por tela, hierarquia sem pular nível, regiões rotuladas, link "Ir para o conteúdo".
- Alvos: altura mínima de 36 px nos controles; navegação e abas a 40 px.
- Respeitar `prefers-reduced-motion`; nenhuma informação só em animação.
- Texto auxiliar mínimo de 13 px; zoom a 200% não quebra o layout.
- Leitor de tela lê "Pronto" / "Falta" / "Aviso" junto ao ícone de estado, não o nome do ícone.

## 10. Fluxos principais

### F1. Marina roda o app dela no iPhone pela primeira vez

Protagonista: **Marina**, dev Ionic, Mac, nunca usou o Runner.
1. Abre o Runner. **Nova sessão** mostra "Nenhum projeto ainda"; um botão, **Adicionar projeto**.
2. Informa a pasta Git e clica **Adicionar projeto**. Se houver mais de um app, escolhe em **Qual app?**. A página do projeto abre.
3. Volta a Nova sessão, escolhe **iPhone** em **Rodar em**, o aparelho e o ambiente de desenvolvimento.
4. **Iniciar {Projeto}**: a verificação volta com um item "Falta o Xcode concluir a primeira execução". Um botão: **Abrir Ajustes**. Ela resolve e volta.
5. Clica **Iniciar {Projeto}** de novo; tudo certo, a sessão começa.
6. **Clímax:** em **Sessões**, o app dela aparece rodando no iPhone, com Live Reload. Ela edita um arquivo e vê a tela mudar. O selo diz "Em execução"; nada mais exige a atenção dela.

### F2. Caio descobre que falta o Git

Protagonista: **Caio**, dev backend, Windows, abre o Runner pela primeira vez.
1. Ajustes abre verificando; terminando, o selo no item Ajustes da navegação mostra 1 pendência.
2. A lista traz "Git" com "O Git não está instalado." e o botão **Ver como instalar** (instrução do Windows, nunca a de Mac ou Linux).
3. Ele instala e clica **Verificar de novo**.
4. **Clímax:** o item vira "Pronto", o selo da navegação some, e a página diz "5 de 5 prontos". Não viu um código, um JSON ou um status em caixa alta em nenhum momento.

### F4. Atualização sem interrupção

Protagonista: **Rafael**, no meio de uma sessão.
1. O banner: "Nova versão X disponível." Ele clica **Atualizar** e continua trabalhando.
2. Com sessão em andamento, o banner avisa "Pare as sessões em andamento para atualizar."
3. **Clímax:** ele para a sessão, clica **Atualizar**, o app reinicia na versão nova e confirma "Atualizado para a versão X".

## 11. Suposições a contestar

| # | Suposição |
|---|---|
| S2 | Uma mensagem mostra uma ação; alternativas ficam em "Ver outras opções" recolhido |
| S3 | Ids, códigos e hashes não aparecem na tela: ficam no log da sessão e no MCP |
| S4 | Mudar qualquer escolha em Nova sessão invalida a verificação anterior |
| S5 | Janela mínima suportada é 360 px de largura, mesmo sendo app desktop |
| S7 | O glossário da seção 3.1 é a única nomenclatura permitida; termos internos só existem no código |
| S8 | A navegação e a página se chamam "Projetos" (coerente com o rótulo "Adicionar projeto") |

### Anatomia da tela de sessão

A mesma em navegador, Android e iPhone; cada coisa tem a sua área e uma altura de controle só:

1. **Cabeçalho (a sessão):** uma linha com o seletor da sessão (projeto, ambiente, plataforma, estado) e as ações à direita (**Abrir**, **Parar**, **Mais ações**); abaixo, o código (branch · commit, com a mensagem no detalhe), o estado e o selo do Live Reload. **Junto da tela (o aparelho):** a barra de baixo, com as teclas e, depois de um traço, os ícones com dica **Capturar a tela** e **Gravar a tela** (gravando, o ícone mostra o ponto vermelho e o tempo, e o indicador **Gravando** segue sobre a tela; a barra existe também quando o toque não está liberado; na sessão de navegador os mesmos ícones ficam na barra do app); entre as teclas, no emulador e no Simulador, **Abrir fora do Runner** (o Simulador abre na hora; o emulador pergunta antes, "O emulador vai reiniciar com janela; a sessão reinstala o app.", e a imagem volta ao painel sozinha). Com o aparelho já aberto fora, o botão vira **Fechar a janela** (Simulador: fecha o aplicativo Simulador inteiro, inclusive as janelas de outros simuladores, que seguem ligados e só perdem a janela; "fora" vale enquanto houver alguma janela do Simulador aberta, porque o Mac não diz de qual aparelho ela é sem uma permissão a mais; fechar pelo botão vermelho já conta como dentro) ou **Trazer de volta para o Runner** (emulador: pergunta, reinicia sem janela e o app abre de novo); a janela é relida quando a imagem começa e quando a pessoa volta ao Runner. **Começar do zero** (em todo aparelho com app instalado pela sessão, menos na web) pergunta e depois apaga login e dados do app, instala de novo o da sessão e abre (se a pessoa não deixar apagar um app de loja, diz que instalou por cima e que os dados ficaram; pedido pelo Claude, o sim vem na janela do Runner). Cada um desses botões, e **Desligar o emulador** em Mais ações, tem dica que diz o que acontece (reinício, alguns segundos, app que reabre, sessão, logs e Live Reload que continuam). Quando o aparelho volta depois de perdido, a tela só avisa "O aparelho voltou." por alguns segundos. O estado da imagem e as teclas ficam abaixo. **Abas (observação):** **Logs**, **Inspetor**, **Aparelho e rede** e **Desempenho**. Cada ação aparece uma vez, com ícone e rótulo curto, na mesma altura.
2. **Aparelho:** uma barra fina com o nome do aparelho, o tipo e **dois** selos, cada um com o seu estado: o do app (Live Reload ou Branch no Runner · aparelho conectado ou aguardando; só quando o app carrega as telas pelo Runner) e o da imagem (Ao vivo, Conectando, Sem imagem), sem repetir o estado do cabeçalho; embaixo, a imagem ou a página, com a barra de tamanho (aparelho, medidas, girar, zoom, DPR) numa linha fina de controles de 28 px, só na sessão Web.
   - **Aparelho e rede:** um painel recolhido, aberto por um botão da altura dos outros da linha, desenhado como painel de ajustes (uma linha por ajuste: rótulo à esquerda e controle segmentado ou lista à direita, o ativo marcado; o que apaga dados separado e no tom de perigo; em 420 px ocupa a largura da tela), agrupado em Rede, Localização (latitude e longitude digitadas, Aplicar e Remover; sem cidades fixas; os campos começam na posição que o aparelho informa, a última conhecida no Android e a geolocalização da página no navegador, e vazios com a dica "O aparelho não informa a posição atual" no Simulador e no iPhone), Texto e giro, Sistema, App, **Tela** (aparelho do catálogo, medidas, girar, zoom e DPR do navegador: a única casa do tamanho de tela; **Janela inteira** maximiza a janela do navegador da sessão na área útil do monitor, sem tela cheia, e sair dela devolve o tamanho anterior) e Permissões. Tema do sistema e idioma não existem. O link do app não mora aqui: é a **barra do app**, acima da tela do aparelho (na web, acima das abas), com Voltar, Avançar, Recarregar e o endereço atual, que acompanha o app pelo evento de navegação (sem leitura repetida) e aceita um endereço digitado: http(s) navega no WebView ou na página, um esquema do app abre como deep link no aparelho; o botão que não se aplica fica desabilitado com o motivo no title. Cada controle é uma operação do aparelho (as mesmas do agente); mostra só o que a plataforma da sessão aceita e explica o que não. O que apaga dados pede confirmação e o que fica ativo (Sem rede, Escuro) aparece marcado. Os logs nativos usam a origem **Nativo** no mesmo fluxo dos Logs: o logcat do processo do app no Android e o log unificado do Simulador para o app (subsistema do bundle); o iPhone físico não tem esse fluxo.
3. **Inspetor:** painel encaixado com uma barra de abas plana, três abas (**Elementos**, **Armazenamento**, **Store**; o **Desempenho** é uma aba da sessão); console e rede ficam só nos Logs. As mesmas abas valem em todo modo, e o que um modo não lê aparece já na aba, com o motivo e o que fazer, antes de qualquer clique (cookies HttpOnly num iPhone fora do cabo, ao abrir Cookies; SQLite no navegador, na árvore). Cada aba tem o próprio aviso, dentro dela, e ele nunca cobre as outras: **indisponível** (a página ou o aparelho não oferece a leitura) é neutro, com o motivo e sem botão; **falhou** mostra o motivo e Tentar de novo, que lê na hora. O frontend do DevTools tem prazo de 20 s e vira falha em Elementos; Desempenho e Store leem a cada 2 s, recuam até 30 s enquanto não respondem e param com a aba fora de vista ou a sessão parada. Títulos próprios por aba (Elementos indisponíveis, Não foi possível medir o Desempenho, e assim por diante). O depurador de scripts não é aba: o agente o usa por `inspector_sources`. **Desempenho** é do Runner e tem as mesmas linhas em todo modo (no iPhone vêm da própria página; o que o motor não expõe, como a memória no WebKit, mostra —): memória com a curva recente, nós do DOM, listeners, tempo em scripts e em layout desde que a página abriu, carregamento, primeira pintura, recursos, quadros por segundo e o botão Coletar lixo (só onde há coletor), ícone de 14 px, sublinhado na aba ativa e o fechar à direita. Elementos abre o painel do DevTools, sem a barra de abas dele e com o seletor de elemento dele; numa sessão com a tela do aparelho na janela, **Selecionar** liga o seletor na tela espelhada: passar o mouse contorna o elemento sob o cursor na página (um pedido por quadro, no máximo), clicar o seleciona em Elementos sem tocar no aparelho, e uma página que não informa o elemento sob um ponto mostra o motivo e desliga o modo. Com o Inspetor fora de vista a página para de alimentar o frontend (o DevTools segue conectado) e, ao voltar, ele relê o documento; **Armazenamento** é uma árvore (localStorage, sessionStorage, cookies, IndexedDB e bancos SQLite do app, com consulta só de leitura) ao lado do conteúdo; **Store** tem barra fina no topo e o conteúdo abaixo. Em 420 px o painel empilha e o DevTools rola na horizontal.
4. **Logs:** na sua própria área, com a busca e os filtros dela, separada do inspetor. Com outra aba na frente (ou a janela escondida) os logs não leem nem desenham nenhuma linha; ao voltar, a leitura continua do último evento visto, as linhas voltam inteiras e a rolagem fica onde estava. O Inspetor, uma vez aberto, fica carregado na sessão (voltar a ele não recarrega o DevTools); o painel Aparelho e rede mostra na hora o que o aparelho aceitou da última vez e lê de novo por trás. Em Armazenamento, **SQLite** só aparece quando há um banco a mostrar (ou o motivo de não haver, no navegador).
