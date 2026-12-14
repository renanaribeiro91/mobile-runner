# Visão geral

O Mobile Runner tem um motor Node ESM. A CLI e o aplicativo Electron/React acessam os mesmos casos de uso. Cada execução usa um espaço de trabalho próprio.

```mermaid
flowchart TB
    UI["UI React (ui/src/)"] --> IPC["Electron: canais IPC validados"]
    IPC --> Core["Servidor do core (src/server.mjs)"]
    CLI["CLI (src/cli.mjs)"] --> App["Application (src/application/)"]
    Core --> App
    App --> Dom["Domain (src/domain/)"]
    App --> Infra["Infrastructure (src/infrastructure/)"]
    Infra --> Dom
    Infra --> Repo[("Git: origem de leitura")]
    Infra --> Dados[("Área de dados: sessões e artefatos")]
    Infra --> Tools["Node, navegador e ferramentas nativas"]
```

## Responsabilidades

| Camada | O que faz |
| --- | --- |
| `src/domain/` | Valida regras, identidades, transições e contratos sem executar ferramentas. |
| `src/application/` | Planeja, coordena, inicia e encerra sessões. |
| `src/infrastructure/` | Lê arquivos, resolve ferramentas, executa processos e guarda resultados. |
| `src/server.mjs` | Expõe os casos de uso ao processo Electron. |
| `electron/` | Valida canais, intermedeia o IPC e integra recursos do sistema. |
| `ui/src/` | Mostra opções, estados, logs e ações. |
| `src/cli.mjs` | Apresenta os mesmos casos de uso no terminal. |

As diferenças entre projetos ficam nos manifestos, contrato do projeto e adaptadores. O Runner escolhe por dados do projeto. Ambientes e variantes não são fixos.

A [espinha](espinha.md) registra as decisões e limites. Os [fluxos](fluxos.md) mostram a passagem do plano à sessão. A [referência de IPC](../referencia/ipc.md) contém os canais expostos. Para saber como conferir cada plataforma, consulte o [estado do produto](../operacao/status.md).
