# Distribuição

O aplicativo desktop usa Electron. A CLI usa o mesmo motor Node ESM.

## Gerar localmente

Na raiz do repositório:

```sh
npm ci
npm run build
npm run dist
```

Os artefatos produzidos dependem da configuração de empacotamento, do sistema e das ferramentas instaladas. Um build concluído não comprova que o pacote instala ou que os recursos nativos funcionam no sistema de destino.

## Validar o instalador

Abra o pacote gerado em uma máquina do sistema e arquitetura desejados. Confirme abertura, diagnóstico, cadastro, plano, início e encerramento de uma sessão com um projeto de teste autorizado.

Instalação e smoke só valem para o sistema em que rodaram, hoje **macOS arm64** ([status](status.md)). Windows, Linux e outras arquiteturas precisam de execução independente, e o instalador assinado e notarizado também.

As [instruções de instalação](../guias/comecar/instalar-e-atualizar.md) são voltadas a quem usa o produto. As etapas de build estão em [Desenvolvimento](../desenvolvimento.md).
