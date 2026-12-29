# Configurar o projeto

## Para que serve

**O que é:** o arquivo `.mobile-runner.json`, na raiz do app, que diz ao Runner o que rodar em cada ambiente e plataforma.

**Quando usar:** ao configurar um projeto pela primeira vez, ao criar um ambiente novo, ou ao ligar uma variável ou um projeto.

O `.mobile-runner.json` é o combinado entre o projeto e o Runner. Ele diz o que rodar em cada ambiente e plataforma. O Runner cuida do como: cópia do código, Node, dependências, compilação nativa, aparelho, instalação do app, logs e evidências.

O arquivo é fechado. Cada propriedade tem um papel definido, nenhuma propriedade fora da [lista](propriedades-do-arquivo.md) é aceita e nada roda além do que está escrito. Não existe padrão escondido nem regra por nome de script.

| Você escreve no arquivo | O Runner faz sozinho |
| --- | --- |
| Os ambientes e, se houver, as variantes | Copia o código da versão escolhida para uma pasta isolada |
| Por plataforma, os scripts do `package.json` que preparam o app | Instala o Node pedido e as dependências do lockfile |
| `port` e `args` (Navegador) e `flavor` (Android), quando precisa | Compila o app nativo em modo de depuração, liga o emulador, instala e abre |
<!--mac-->
| `scheme` (iPhone), quando precisa | Liga o simulador, instala e abre o app no iPhone |
<!--/mac-->
| Os nomes das variáveis | Entrega os valores das variáveis aos scripts, escolhe a porta, guarda logs e evidências |

Algumas palavras do arquivo, em linguagem simples:

- Ambiente é um cenário de uso, como desenvolvimento ou produção.
- Variante é uma versão do mesmo código com outra marca.
- Script é um comando com nome no `package.json`, como `build:dsv`.
- Flavor é a variante de build do Android, definida no Gradle.
<!--mac-->
- Scheme é a configuração de build do iPhone, definida no Xcode.
<!--/mac-->
- Capacitor é a ferramenta que empacota o app web dentro do app nativo.

### Propriedades e casos completos

Todas as propriedades, com tipo, limite e exemplo, estão em [Propriedades do arquivo](propriedades-do-arquivo.md).

Cinco projetos inteiros, com o arquivo comentado campo a campo, estão em [Exemplos de projetos](exemplos-de-projetos.md).

## Antes de começar

- Tenha o projeto cadastrado ([Cadastrar projeto](cadastrar-projeto.md)).
- Os scripts citados no arquivo precisam existir no `package.json` da versão escolhida.
- Valores de variáveis, tokens e caminhos da sua máquina não vão no arquivo. Ele é versionado e traz só nomes.

## Passos

### 1. Criar o arquivo

1. Abra **Projetos**, clique no projeto e vá para **Configuração**. Resultado esperado: o editor mostra o `.mobile-runner.json` da **Versão** escolhida. Sem arquivo, mostra um **Modelo para começar**, montado com o que o Runner achou no projeto: o script de início, os ambientes, os nomes de variáveis do `.env.example` e a versão do Node. Ele é só um ponto de partida: confira scripts e ambientes.
2. Escreva o arquivo seguindo as seções abaixo e clique em **Salvar no projeto** (ou **Criar configuração**, se o arquivo ainda não existe). Resultado esperado: o arquivo é gravado na raiz do app, ou na pasta do `package.json` em monorepo, com as propriedades numa ordem fixa. Erro de sintaxe mostra a linha e a coluna. Propriedade recusada mostra o campo e a correção, e nada é salvo.
3. Faça o commit. Resultado esperado: as sessões de **Testar uma branch** passam a usar o arquivo. Para testar antes do commit, use **Desenvolver**, que lê o arquivo da pasta.

O editor só salva quando a **Versão** escolhida é a branch em que a pasta do projeto está. Nas outras versões ele fica só para leitura.

O menor arquivo que o Runner aceita tem a versão do formato e um ambiente com a plataforma web:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["start"] }
    }
  }
}
```

Para ler o arquivo, saiba o básico de JSON, o formato do texto:

| Peça | Como se escreve | Exemplo |
| --- | --- | --- |
| Texto | Entre aspas duplas. | `"Desenvolvimento"` |
| Número | Sem aspas. | `4200` |
| Lista | Entre colchetes, com itens separados por vírgula. | `["config:dsv", "start"]` |
| Objeto | Entre chaves, com pares `"nome": valor` separados por vírgula. | `{ "scripts": ["start"] }` |

Não há vírgula depois do último item de uma lista ou de um objeto.

### 2. Exemplo completo

Um app Ionic com Capacitor, com três ambientes e as plataformas que cada um oferece:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["config:dsv", "start"], "args": ["--port", "${PORT}", "--host", "${HOST}"] },
      "android": { "scripts": ["config:dsv", "build:dsv", "cap:copy:android"], "flavor": "dsv" },
      "ios": { "scripts": ["config:dsv", "build:dsv", "cap:copy:ios"], "scheme": "App" }
    },
    "hml": {
      "name": "Homologação",
      "web": { "scripts": ["config:hml", "start"], "port": 4200 },
      "android": { "scripts": ["config:hml", "build:hml", "cap:copy:android"], "flavor": "hml" }
    },
    "prd": {
      "name": "Produção",
      "android": { "scripts": ["config:prd", "build:prd", "cap:copy:android"], "flavor": "prd" }
    }
  },
  "variables": [
    { "name": "API_URL" },
    { "name": "AUTH_CLIENT_ID" },
    { "name": "SENTRY_DSN", "environments": ["hml", "prd"], "optional": true }
  ]
}
```

Os scripts correspondentes no `package.json`:

```
"config:dsv": "node scripts/env.js dsv",
"start": "ng serve",
"build:dsv": "ng build --configuration dsv",
"cap:copy:android": "cap copy android",
"cap:copy:ios": "cap copy ios"
```

### 3. Escrever os scripts de cada plataforma

Cada script roda como `npm run <nome>`, na ordem escrita, na cópia isolada do projeto. Um script só começa quando o anterior termina com sucesso. O primeiro que falha para a sessão, e o log diz qual foi.

Navegador (`web`):

- O Runner roda os scripts em ordem.
- O último script é o servidor. Ele fica no ar, recebe `args` e é a página que o Runner abre.
- O Runner espera o servidor responder e acompanha o processo até você parar a sessão.
- Os scripts anteriores ao último são preparação e precisam terminar.

Android (`android`):

- O Runner roda os seus scripts em ordem. Eles deixam o projeto nativo pronto: gerar o build web e copiar para o Capacitor com `cap copy` ou `cap sync`.
- Depois do último script, o Runner compila com o Gradle do próprio projeto, em depuração: `assemble<Flavor>Debug`, ou `assembleDebug` quando o app não tem flavors.
- Ele usa o Java que o projeto pede, liga o emulador se preciso, instala o app e o abre.

<!--mac-->
iPhone e simulador (`ios`):

- O Runner roda os seus scripts em ordem, com o mesmo papel do Android: build web e `cap copy` ou `cap sync`.
- Se o projeto tem `Podfile` e os Pods não estão instalados, ele instala os Pods.
- Compila com o Xcode, em depuração, com o `scheme` declarado. No simulador não assina o app. No iPhone usa o perfil de desenvolvimento que o seu Xcode já tem.
- Liga o simulador se preciso, instala o app e o abre.

<!--/mac-->
No Live Reload nativo:

- Depois dos seus scripts, o Runner aponta o app para o servidor do Navegador da mesma variante e do mesmo ambiente. Por isso eles precisam ter `web`, e os scripts nativos precisam terminar com `cap copy` ou `cap sync`.
- Sem `web` ali, o app é instalado empacotado e o plano avisa.
- Com o arquivo no projeto, o Runner nunca roda um script que o arquivo não escreveu: não existe `npm run start` escondido.

O que colocar e o que não colocar nos scripts:

| Não coloque | Por quê | Faça assim |
| --- | --- | --- |
| `npm install`, `npm ci`, `yarn` | O Runner já instala as dependências pelo lockfile, com cache | Nada. Se o projeto precisa de uma instalação própria, declare `install` |
| `cap run`, `cap open`, comandos de compilação nativa como `assembleDebug`, instalar no aparelho | A compilação, a instalação e a abertura do app são do Runner | Termine os scripts nativos em `cap copy` ou `cap sync` |
| Servidor (`start`, `ng serve`, `ionic serve`) em `android` ou `ios` | A plataforma nativa espera cada script terminar, e um servidor nunca termina | Servidor só como último script de `web` |
| Porta fixa dentro do script (`--port 4200`) | Duas sessões disputam a mesma porta | `args` com `${PORT}` e `${HOST}`, ou `port` se a porta precisa ser fixa |
| Um comando no lugar do nome (`ng build && cap copy`) | `scripts` aceita só nomes de scripts do `package.json`, e eles rodam sem shell | Crie o script no `package.json` com os comandos encadeados e use o nome dele |
| Valores de variáveis e segredos | O arquivo é versionado | Declare o nome em `variables` e preencha na aba **Variáveis** |

O ambiente em que os scripts rodam:

- A instalação padrão das dependências roda sem os scripts de ciclo de vida do pacote, como `postinstall` e `prepare`. Se o projeto depende deles, coloque o comando como primeiro script da plataforma ou declare `install`.
- Os scripts recebem `CI=true`, como num servidor de integração contínua.
- O `.env` e o `.env.local` da pasta não entram na cópia. As variáveis chegam pelo Runner, como mostra **Variáveis que o script recebe**, em [Propriedades do arquivo](propriedades-do-arquivo.md).

### 4. Preencher as variáveis e rodar

1. Na aba **Variáveis**, escolha o ambiente e preencha cada valor, ou use **Importar de arquivo**. Resultado esperado: as variáveis ficam **Preenchida**.
2. Em **Nova sessão**, escolha projeto, plataforma, o que você quer fazer, ambiente e variante (se houver), e clique em **Iniciar sessão**. Resultado esperado: o Runner confere a seleção com o arquivo da versão, mostra os avisos e abre **Sessões** com a sessão rodando.

## Se der errado

### “O projeto não informa uma versão do Node”

Adicione `"node": "22"` ao arquivo ou crie um `.nvmrc`.

### “O arquivo do projeto (.mobile-runner.json) é inválido”

A mensagem diz a linha, a propriedade e a correção. Casos comuns:

- propriedade que não existe na [lista](propriedades-do-arquivo.md);
- `${NOME}` diferente de `${PORT}` e `${HOST}`;
- `args` fora do `web`;
- plataforma em `environments` quando o arquivo tem `variants`;
- ambiente ou variante não declarados;
- nome reservado em `variables` (`MR_*`, `CI_*`, sistema);
- variável cujo escopo não encontra nenhuma plataforma escrita;
- `provides` sem `web` em nenhum ambiente.

### “Um script do arquivo do projeto (.mobile-runner.json) não existe no package.json desta versão do código”

A mensagem diz o nome. Confira o script ou a versão escolhida em **Branch ou tag**.

### “O arquivo do projeto (.mobile-runner.json) não configura esta plataforma”

A combinação de ambiente, variante e plataforma não está escrita. Escolha outra ou escreva-a.

### A sessão fica parada num passo de plataforma nativa

Algum script da plataforma é um servidor, como `start`. Mova-o para `web` e deixe só scripts que terminam.

### O app nativo abre sem as alterações mais recentes

Os scripts da plataforma não geram o build web ou não terminam com `cap copy` ou `cap sync`. Adicione os dois, nessa ordem.

### Faltou um passo que roda na instalação (`postinstall`)

A instalação padrão não roda os scripts de ciclo de vida. Coloque o comando como primeiro script da plataforma ou declare `install`.

### A porta fixa está ocupada

Use **Parar sessão** se a sessão for do Runner, ou **Encerrar processo** para outro programa. Para o Runner escolher a porta, use `${PORT}` em `args`.

### A linha do projeto ligado não aparece

O `name` de `requires` difere do `provides` do outro projeto, ou esse projeto não está cadastrado. Confira os dois arquivos e cadastre o projeto. Em app nativo, a seção aparece com **Desenvolver** e **Testar uma branch**. Veja [Projetos ligados](projetos-ligados.md).

### Relacionados

- [Exemplos de projetos](exemplos-de-projetos.md): cinco arquivos completos e comentados.
- [Escolher ambiente](ambientes.md): os ambientes e as variáveis na aba **Variáveis**.
- [Projetos ligados](projetos-ligados.md): o `provides` e o `requires`.
- [Resolver problemas](../problemas/problemas.md): as mensagens de erro do arquivo.
