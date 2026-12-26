# Manifestos e contratos

O Runner lê dados do projeto para decidir como inspecionar, planejar e executar. Nenhum ambiente ou variante de cliente é fixado no produto.

## Manifesto do repositório

O Runner gera o manifesto ao cadastrar o projeto e o guarda na pasta de dados; ninguém o escreve à mão. O contrato está em `src/contracts/schemas/repository-manifest.schema.json` (versão de schema `4`).

| Campo | Função |
| --- | --- |
| `id`, `displayName` | Identificador do cadastro e nome exibido, conforme o padrão do schema. |
| `kind` | `host`, `mfe` ou `app`. |
| `adapterId` | Adaptador Web: `angular-host-web`, `angular-mfe-web`, `angular-app-web` ou `ionic-app-web`. |
| `defaultBranch` | Referência padrão do projeto. |
| `nodeVersionSource` | Origem da versão de Node: `nvmrc`, `node-version`, `engine` ou uma versão fixa. |
| `projectRoot`, `packageRoot`, `angularProject` | Onde está o app dentro do checkout. |
| `serveTarget`, `buildTarget`, `devServer` | Alvos do Angular e porta do servidor de desenvolvimento. |
| `stages` | Mapa dos ambientes, com nomes definidos pelo projeto; cada um traz `angularConfiguration` na ordem declarada. |
| `platforms` | Plataformas disponíveis: `web`, `android` (com `flavorByStage`) e `ios` (workspace e scheme). |
| `variants` | Variantes do app. |
| `provides` / `requires` | Remote que o app oferece e remotes que consome, quando detectados. |
| `nativeMaterialization` | Como as pastas `android` e `ios` existem: versionadas ou geradas pelo build do projeto. |

O padrão dos nomes em `stages` é `^[a-z][a-z0-9-]{0,30}$`, exceto `web`, `android`, `ios` e `default`. A validação do schema é a fonte de verdade; texto desatualizado dentro de descrições de campos não substitui a restrição aplicada.

## Contrato do projeto

Os scripts de cada plataforma (passos e comando de início), a instalação de dependências, as entradas e saídas e os nomes de segredos vêm do `.mobile-runner.json` do próprio projeto. O formato está em [Contrato do projeto](contrato-do-projeto.md); quando o projeto não tem o arquivo, o pipeline salvo no Runner e a detecção ocupam o lugar dele.

Consulte [Cadastrar projeto](../guias/projetos/cadastrar-projeto.md) e [Escolher ambiente](../guias/projetos/ambientes.md).
