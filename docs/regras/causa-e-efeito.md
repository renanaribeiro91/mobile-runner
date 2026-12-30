# Regra: causa e efeito

Inviolável. Toda mudança tem efeito em outro lugar, seja uma linha do Runner, seja uma versão nova de ferramenta ou de sistema. Antes de mudar, diga o que ela afeta; antes de entregar, confira esses pontos. Não é varrer o código todo: é seguir a ligação.

1. **Quem usa.** Procure quem chama a função, lê o campo ou mostra o texto que muda. A lista de quem usa é a lista do que conferir.
2. **O mesmo assunto em outra tela.** Um estado aparece em mais de um lugar. Mudou em um, confira os outros: a mesma situação tem a mesma causa e o mesmo caminho em todos.
3. **O depois.** Confira o que a pessoa vê em seguida: ao tentar de novo, ao voltar para a tela, ao fechar e abrir. O que se resolveu some sozinho.
4. **O erro diz a causa.** Falha de ferramenta chega à tela com o motivo e com o lugar onde se resolve. Mensagem genérica esconde o efeito colateral.
5. **Resposta de fora pode mudar.** Campo que falta não quer dizer "não". Trate como desconhecido e recuse só o que a ferramenta afirma.
6. **Um teste por efeito encontrado.** O efeito que escapou vira teste no lugar onde nasceu.

## Ferramenta, projeto ou aparelho de outra versão

1. **Leia o valor real.** A versão vem da própria ferramenta, do projeto ou do aparelho desta pessoa, na hora. Nada é suposto pelo que existe na máquina de quem desenvolve.
2. **Versão nova é oferta, nunca exigência.** Só é falta o que o projeto precisa e o que está aqui não faz.
3. **Dá para resolver sem mexer no projeto? Resolva** na cópia da sessão, e diga no log o que o projeto pede, o que este computador tem e o que foi feito, uma vez. Diga também como resolver de vez no projeto: atualizar é escolha da pessoa.
4. **Não dá? Avise antes de acontecer**, com a causa e quem resolve, e siga: só para quando é impossível rodar.
5. **Não foi possível ler? Não afirme.** Sem leitura não há aviso, nem falta, nem pronto.

6. **Prove também o caminho de reaproveitar.** O app guardado de antes da correção precisa ser descartado: compilar certo não prova que a sessão usou o app novo.

Os casos conhecidos ficam em `src/contexts/build/domain/versions/version-cases.constants.mjs`; caso novo entra lá, com a solução.

## Se mudar isto, confira aquilo

| Mudou | Pode afetar |
|---|---|
| Versão do Xcode | termos e primeira preparação, Git do Mac, simuladores, tela e toque do Simulador (o Xcode muda a pasta dos frameworks dele), lista de aparelhos, tela do iPhone, CocoaPods, compilação e assinatura |
| Xcode mais novo que o macOS, ou o contrário | o que é compilado com o SDK, simuladores disponíveis; por isso nenhuma ferramenta do Runner depende do Ruby do Mac nem é compilada na instalação |
| Versão do iOS ou do iPhone | tela e toque, componentes de desenvolvedor da Apple, automatizador, instalação do app |
| SDK, emulador ou `adb` do Android | lista de aparelhos, criar e ligar emulador, tela, compilação, versão mostrada em Ajustes |
| Java ou Node | compilação do Android, instalação das dependências, scripts do projeto |
| VPN, Wi-Fi ou cabo | lista de aparelhos, recarga ao salvar, tela ao vivo, download de dependências |
| Detecção de uma ferramenta | linha em Ajustes, "Instalar o que falta", requisitos do projeto, plano da sessão, resposta ao agente |
| Lista ou estado de um aparelho | Nova sessão, Instalar arquivo, Espelhamento, Agentes, escolha automática, agente |
| Canal ou resposta do motor | validação, telas que chamam, MCP, CLI |
| Texto ou código de erro | todas as telas que o mostram, resposta ao agente, largura onde aparece |
| Contrato do projeto | schema, editor, plano, projetos ligados, guias |
| Limpeza ou pasta de dados | sessões abertas, o que acelera a próxima execução, evidências salvas |

Descobriu uma ligação que falta? Ela entra na tabela na mesma mudança.

**Exemplo.** O Xcode atualizado deixa os termos pendentes. Ajustes mostrava isso, mas Nova sessão dizia só "não conseguiu listar os aparelhos". Depois do aceite, a Apple listava o iPhone sem dizer que ele é físico, e o Runner o descartava. Uma causa, dois efeitos: o motivo passou a sair de `src/contexts/devices/infrastructure/inventory/list/device-targets.mjs`, e a regra do que é um iPhone ficou só em `src/contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs`.
