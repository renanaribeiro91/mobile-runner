# Contrato entre o projeto e o Runner (AD-15)

**Regra:** o Runner não conhece Module Federation, marcas, nem arquivos de configuração de nenhum projeto. O **projeto** diz como roda; o **Runner** decide onde e com quê, e liga sessões entre si entregando endereços.

Formato e regras de cada propriedade: [Referência do arquivo do projeto](../referencia/contrato-do-projeto.md).

Exemplo de ligação genérica, do lado que usa um remote. O Runner só entrega o endereço na variável; o nome do remote é o que o outro projeto oferece:

```json
{
  "schemaVersion": 3,
  "environments": { "dev": { "web": { "scripts": ["start"], "port": 4200 } } },
  "requires": [{ "name": "remote:catalogo", "variable": "CATALOGO_URL" }]
}
```

## Por que

| Regra | Motivo |
| --- | --- |
| O Runner nunca escreve código dentro do app. | Cada host novo exigiria código novo no Runner, e um app com Native Federation ou manifesto não seria atendido. |
| O Runner não refaz a geração de valores que o script de entrada do app já faz. | A lógica fica em um só lugar: se o app muda o script, nada no Runner erra em silêncio. |
| Um projeto nunca altera os arquivos de outro. | Quem oferece não edita quem usa; o consumidor muda sem quebrar o provedor. |

O Appflow segue a mesma divisão: o arquivo de configuração declara só raiz, instalação, comando Web e pastas nativas; o resto são scripts do app. O fornecedor não adivinha projetos: detecta, sugere e executa o que o projeto declara.

## Quem faz o quê

| Projeto (no repositório dele, muda por PR) | Runner (genérico) |
| --- | --- |
| Scripts do `package.json` que sabem iniciar e buildar o app. | Cópia isolada, Node certo, dependências com cache, portas livres. |
| Como usar a URL de um remote local (environment, provider, rota). | Calcular a URL que quem consome consegue alcançar (localhost, LAN, proxy do aparelho) e entregá-la. |
| Gerar os próprios arquivos de configuração a partir de variáveis. | Entregar segredos do cofre como variáveis de ambiente, nunca em argumentos ou logs. |
| Declarar o que precisa e o que oferece no `.mobile-runner.json`. | Ler a declaração, validar antes de começar, executar, esperar ficar pronto, mostrar logs e aparelho. |

Os scripts do app continuam no repositório do app, entregues por PR dos times. O Runner não grava nada neles.

## Decisões de formato

- **JSON com `$schema`, não YAML.** O editor valida e completa o arquivo sozinho, e o schema traz uma descrição em cada campo, o que substitui comentários. JSON é o padrão do ecossistema Angular e Capacitor, e o Runner já valida seus contratos com JSON Schema. YAML tem ambiguidades (`no` vira `false`, versões viram número).
- **Uma tabela explícita, sem regra escondida.** O arquivo da versão escolhida é a única fonte. Cada ambiente diz o script de cada plataforma; não há padrão, nome que dispara comportamento nem combinação gerada. O que está escrito é o que roda. Por isso o formato é fechado: propriedade desconhecida é erro.
- **Só nomes de variáveis no repositório.** Valores e segredos ficam no cofre do Runner, por ambiente. O arquivo é versionado, então não pode carregar valor nem caminho da máquina.
- **Ligação genérica entre projetos (AD-16).** `provides` (nome, caminho e, opcional, `label`, o nome que aparece na tela) e `requires` (nome e variável que recebe o endereço). Os nomes são livres e só são comparados. Na Nova sessão, em "Projetos ligados", a pessoa liga a chave de cada projeto que quer usar do código local; desligado, o app usa o endereço que já tem. O Runner reaproveita o provedor que já estiver rodando ou o inicia junto, e entrega o endereço só na variável declarada. Assim o Runner não precisa conhecer nenhum tipo de federação, e o mesmo vale para uma API ou qualquer servidor HTTP.
- **Arquivo salvo pela tela ou à mão, o mesmo resultado.** A tela não guarda configuração própria: grava o arquivo na pasta do projeto, e o commit continua com quem usa o repositório.
- **Formato único, sem compatibilidade.** Um arquivo em outro formato é recusado com a linha e a correção, sem migração nem alias.

## Projetos ligados na prática

| Situação | O que acontece |
| --- | --- |
| Chave desligada | Nenhuma variável é entregue; o app usa o endereço dele (por exemplo, o publicado). |
| Chave ligada e o provedor já roda na versão escolhida | A sessão dele é reaproveitada; a linha mostra a versão e **em execução**. |
| Chave ligada e o provedor roda em outra versão | Outra sessão do provedor inicia ao lado, na versão escolhida; a que roda segue como está. |
| Outra versão do provedor ocupa a porta fixa dele | O plano diz de quem é a porta e oferece **Parar** essa sessão; só uma versão dele roda por vez. |
| Chave ligada e o provedor não está rodando | O Runner o inicia como sessão própria, espera responder e só então sobe o app. |
| Dois apps pedem o mesmo provedor na mesma versão ao mesmo tempo | Um único início; os dois usam a mesma sessão. |
| Provedor não sobe | O app não sobe e a mensagem diz qual projeto falhou e por quê. |
| Provedor para com o app rodando | O app avisa que ficou sem ele, com Iniciar de novo. |
| Parar o app | A confirmação oferece parar junto só os provedores que este app iniciou e que nenhum outro usa. |
| Parar o provedor | A confirmação diz quais apps ficam sem ele. |
| Nenhum projeto cadastrado oferece o item | A linha não aparece: só se mostra o que dá para ligar. |
| Provedor que também tem `requires` | Sobe com o padrão dele, sem as próprias ligações (ligação em cadeia ainda não). |

## Rejeitado

- **Adaptadores do Runner por tecnologia de federação** (Module Federation, Native Federation…): resolveriam os projetos de hoje e quebrariam no próximo cliente.
- **YAML** para o contrato: ver as decisões de formato.
- **Script único do produtor que configura os consumidores:** o consumidor é quem conhece o próprio código.
- **Ligar por URL de sessão em execução:** obrigava iniciar o provedor em outra tela antes e não sobrevivia a reinício; a ligação é por projeto.
- **Parar provedores junto sem perguntar:** derrubaria um provedor que outro app ainda usa.
