# Visão geral

O Mobile Runner tem um motor Node ESM. A CLI e o aplicativo Electron/React acessam os mesmos casos de uso. Cada execução usa um espaço de trabalho próprio.

```mermaid
flowchart TB
    UI["UI React (ui/src/)"] --> IPC["Electron: canais IPC validados"]
    IPC --> Core["Servidor do core (src/entrypoints/core/lifecycle/server.mjs)"]
    CLI["CLI (src/cli.mjs)"] --> App["application de cada assunto"]
    Core --> App
    App --> Dom["domain de cada assunto"]
    App --> Infra["infrastructure de cada assunto"]
    Infra --> Dom
    Infra --> Repo[("Git: origem de leitura")]
    Infra --> Dados[("Área de dados: sessões e artefatos")]
    Infra --> Tools["Node, navegador e ferramentas nativas"]
```

## Responsabilidades

| Camada | O que faz |
| --- | --- |
| `src/contexts/<assunto>/domain/` | Valida regras, identidades, transições e contratos sem executar ferramentas. |
| `src/contexts/<assunto>/application/` | Coordena os casos de uso do assunto. |
| `src/contexts/<assunto>/infrastructure/` | Lê arquivos, resolve ferramentas, executa processos e guarda resultados. |
| `src/shared/` | O que todo assunto usa: erros, frases, arquivos, processos, rede da máquina. |
| `src/entrypoints/core/lifecycle/server.mjs` | Recebe as chamadas do processo Electron. |
| `src/entrypoints/core/` | Monta o motor: um serviço por responsabilidade e, em `commands/`, uma tabela de comandos por assunto. |
| `electron/` | Valida canais, intermedeia o IPC e integra recursos do sistema. |
| `ui/src/` | Mostra opções, estados, logs e ações. |
| `src/cli.mjs` | Apresenta os mesmos casos de uso no terminal. |

## Assuntos

Um assunto só importa os que estão abaixo dele nesta lista. `tests/unit/project/structure/context-boundaries.test.mjs` confere a ordem.

| Assunto | O que é dele |
| --- | --- |
| `prerequisites` | Conferência das ferramentas da máquina e o que falta. |
| `housekeeping` | Espaço em disco, limpeza e migração de dados. |
| `agents` | Conexão com o Claude e aprovações. |
| `updates` | Atualização e assinatura do próprio Runner. |
| `sessions` | Plano, início, estado e fim da sessão. |
| `build` | Compilação web e nativa e os artefatos dela. |
| `installs` | Instalação independente no aparelho. |
| `observation` | Logs, rede, inspetor e evidências. |
| `devices` | Aparelhos, controle e tela, por plataforma: `android/`, `ios/`, `web/`. |
| `device-route` | Caminho entre o aparelho e o Mac, e o compartilhamento. |
| `projects` | Projetos cadastrados e o `.mobile-runner.json`. |
| `source` | Código do app: revisão, cópia, dependências e Live Reload. |
| `toolchain` | Node, Java, Xcode e SDK do Android: achar e instalar. |
| `settings` | Preferências e cofre. |

As diferenças entre projetos ficam nos manifestos, contrato do projeto e adaptadores. O Runner escolhe por dados do projeto. Ambientes e variantes não são fixos.

A [espinha](espinha.md) registra as decisões e limites. Os [fluxos](fluxos.md) mostram a passagem do plano à sessão. A [referência de IPC](../referencia/ipc.md) contém os canais expostos. Para saber como conferir cada plataforma, consulte o [estado do produto](../operacao/status.md).
