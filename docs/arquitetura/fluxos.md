# Fluxo do plano à sessão

O plano reúne a seleção, a origem Git, o ambiente e os pré-requisitos. Ele informa pendências e devolve um `planDigest`. O início usa esse digest para evitar executar uma seleção que mudou.

```mermaid
sequenceDiagram
    actor Pessoa
    participant Entrada as UI ou CLI
    participant App as Application
    participant Infra as Infrastructure
    participant Sessao as Estado da sessão

    Pessoa->>Entrada: Selecionar projeto, ambiente e plataforma
    Entrada->>App: session.plan
    App->>Infra: Inspecionar origem, configuração e ferramentas
    Infra-->>App: Resultados de verificação
    App-->>Entrada: Plano, pendências e planDigest
    Entrada-->>Pessoa: Exibir resultado
    Pessoa->>Entrada: Iniciar com planDigest
    Entrada->>App: session.start
    App->>Infra: Revalidar seleção e digest
    alt Plano mudou ou há bloqueio
        App-->>Entrada: Erro ou novo plano necessário
    else Plano aceito
        App->>Infra: Preparar cópia e iniciar processos
        App->>Sessao: Registrar estado
        App-->>Entrada: Identificador de sessão
        Entrada->>App: session.list
        App-->>Entrada: Estados atuais
        Pessoa->>Entrada: Parar
        Entrada->>App: session.stop
        App->>Infra: Encerrar processos e liberar recursos
        App->>Sessao: Registrar encerramento
    end
```

Num app de aparelho, **Desenvolver** e **Testar uma branch** seguem o mesmo caminho (servidor de desenvolvimento do projeto, rota do Runner e app casca com `server.url`); a diferença é a origem: a pasta, com live-sync, ou a cópia isolada de um commit, sem live-sync. **Instalar o app** não abre sessão: compila e instala o app completo. O plano de uma instalação recebe `install: true` e não exige porta nem servidor web; o de uma sessão exige aparelho e porta.

Estados e indicadores dependem da plataforma e do que foi observado. `REMOTE_HTTP_READY` indica resposta do servidor; `APP_READY` exige comprovação adicional da interface, e `APP_LAUNCHED` indica abertura nativa. Não trate esses indicadores como equivalentes.

A [CLI](../referencia/cli.md) mostra os comandos. A [referência IPC](../referencia/ipc.md) identifica as ações do aplicativo. O [status](../operacao/status.md) diz como conferir cada capacidade em dispositivo real.

## Quando a rede do computador muda

Com Live Reload em um aparelho físico por Wi-Fi, o endereço do computador vai dentro do app. O Runner confere a rede a cada poucos segundos: se o endereço mudou (outra rede, VPN que liga ou desliga), ele religa a rota no endereço novo, compila e instala o app de novo e avisa “A rede do Mac mudou; ajustando o app para o novo endereço”. Sem endereço que o aparelho alcance, avisa e espera. Com projetos ligados, o aviso pede para iniciar de novo. Se o aparelho só for alcançável por um caminho que a VPN do Mac desvia, o Runner diz isso e pede o cabo. Só leitura que respondeu conta: uma sonda de rota que falha ou estoura o tempo (o Mac sob carga de compilação) é desconhecida e a verificação é pulada, nunca vira “fora do túnel”. A mudança precisa se repetir em duas verificações, ser confirmada uma vez mais antes de agir e nunca é tratada enquanto a sessão ainda instala, abre ou ajusta.

O servidor do projeto pode mandar a página abrir o canal de recarga em `localhost` (o `publicHost` do Angular, por exemplo). No aparelho, `localhost` é o próprio aparelho. A rota põe na página o ajuste que leva esse canal pelo mesmo caminho por onde o app abriu, em toda plataforma e também para os projetos ligados (`reloadChannelScript`, em `src/contexts/device-route/domain/observed-page.mjs`).

## Janela minimizada

Enquanto alguma sessão está iniciando, rodando ou parando, a janela segura um bloqueio de suspensão do macOS (`powerSaveBlocker`, `prevent-app-suspension`, `electron/power/wake-lock.mjs`) e o libera quando nenhuma sessão trabalha. Sem ele, minimizar ou esconder a janela põe o app e o processo do núcleo (e as ferramentas de compilação que ele inicia) em baixa prioridade, e a compilação fica várias vezes mais lenta. Confira com `pmset -g assertions`: aparece `NoIdleSleepAssertion named: "Electron"` enquanto uma sessão trabalha.

## Duração dos passos

Cada passo do início (`PHASE_*`) termina quando o trabalho dele termina: instalar e abrir termina ao abrir o app; a espera pela primeira tela é o passo seguinte, `PHASE_FIRST_REQUEST`, com limite de 1 minuto. Passado ele, a sessão segue e continua esperando (`APP_FIRST_SCREEN_SLOW`); só depois de mais 4 minutos o Live Reload é dado como não iniciado, com o último erro do console. `PHASE_APP_OBSERVE` fala enquanto o app roda e não é passo, então nunca entra numa duração.

O que anda ao lado de outro passo não é passo, para o tempo de um não ser contado como o do outro: o aparelho ligando (`DEVICE_BOOT`) e o servidor do app compilando junto com o build nativo do Live Reload (`SERVER_STARTING` e `SERVER_READY`). A espera que sobra depois tem passo próprio: `PHASE_LINKED_WAIT` (projeto ligado ainda iniciando) e `PHASE_SERVER` (servidor ainda não pronto quando o build termina). Instalar espera o servidor; um servidor que não sobe interrompe o build e a sessão falha com a causa dele.

A conferência do plano depois das variáveis sai do que o Start leu (commit, dependências, variáveis) e do mesmo digest, sem nova ida ao git, à rede ou aos aparelhos. O primeiro plano do Start reaproveita o que a tela mostrou até 30 s antes, no mesmo processo. O app que o Runner já instalou naquele aparelho, com o mesmo build, no mesmo perfil do Android, e só enquanto o aparelho diz que o Runner foi o último a instalá-lo (no Android, o `lastUpdateTime` do pacote igual ao gravado na instalação), só é aberto de novo (os dados do app ficam). O Simulador e o iPhone não guardam esse registro de forma confiável: instalam de novo. A conferência de tela em branco roda depois de o app aparecer como aberto.
