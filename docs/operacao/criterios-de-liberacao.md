# Critérios de liberação

O Runner é liberado quando todos os critérios abaixo passam por execução real. Cada um diz como conferir; o que a máquina de quem libera não consegue exercitar fica de fora até haver execução.

| Critério | Como conferir |
| --- | --- |
| Quem começa do zero sabe o próximo passo | `doctor` com pasta de dados vazia e `PATH` mínimo lista o que falta com a ação; a primeira abertura mostra o próximo passo. |
| Cada pendência tem ação direta | Instalar pelo Runner (Node) ou instrução curta com **Tentar de novo**. |
| Rede da empresa: a mensagem diz o que fazer | Sem VPN ou registro npm, o plano mostra a causa e a ação. |
| O primeiro projeto roda sem ajuda | Cadastrar, escolher ambiente e plataforma, **Iniciar**, ver logs e parar, só pelas telas. |
| Projetos reais cadastram sem alterar os arquivos deles | Cadastro em leitura; o arquivo do projeto só muda por **Salvar no projeto**. |
| Web, Android e iPhone rodam de ponta a ponta | `scripts/verification/session/e2e-real-native.mjs` em emulador, simulador e aparelho. |
| Projetos ligados | Os testes de projetos ligados passam e o guia [Projetos ligados](../guias/projetos/projetos-ligados.md) confere com a tela. |
| Aparelhos e Macs gerenciados por MDM | Perfil de trabalho no Android instala e abre; política de iPhone mostra a mensagem certa. |
| Segredos nunca vazam | `npm test` (testes de redação) e revisão dos logs e do MCP. |
| Nenhum caminho especial de cliente no código | Varredura de código por nomes de clientes, sem ocorrências. |
| Guias da Ajuda iguais aos rótulos da interface | `tests/unit/docs/docs-guides.test.mjs` e leitura das telas. |
| Telas conferidas | `npm run screens` sem problema apontado, e as fotos do que mudou vistas por uma pessoa. |
| Suíte verde | `npm run typecheck`, lint, `npm test` e `npm run test:ui`. |
| Pacote desktop instalado e exercitado | `scripts/verification/package/smoke-installed.mjs` sobre o pacote de `npm run dist`. |
| Instalador assinado e notarizado; Windows, Linux e macOS Intel | Execução em cada sistema; sem ela, esse sistema não é liberado. |

Instalação e smoke do pacote só foram feitos em macOS arm64; os demais sistemas precisam de execução própria.
