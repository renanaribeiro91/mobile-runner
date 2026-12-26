# Regra: desempenho

Inviolável. Rápido e fluido é requisito do produto, igual a funcionar. Se demorou e não precisava, está errado, e a correção entra na mesma mudança.

1. **Resposta na hora.** Todo clique mostra o efeito imediatamente. O que leva tempo diz em que etapa está e nunca trava a tela.
2. **Reagir ao evento, não ao relógio.** Aja quando o fato acontece. Consulta repetida só quando não existe aviso, com intervalo curto e que para quando ninguém olha.
3. **Em paralelo.** Etapas que não dependem uma da outra começam juntas.
4. **Reaproveitar.** O que já está aberto, compilado ou lido não é refeito. Limpeza nunca apaga o que acelera a próxima execução.
5. **Só o necessário trafega.** Imagem e dado saem do tamanho que a tela mostra, e vale o quadro mais novo: o atrasado é descartado, nunca enfileirado.
6. **Medir antes e depois**, no cenário real e no tamanho real, na rede mais lenta em que o uso acontece. Sem os dois números não há melhora. Tela, processo e memória se medem no aplicativo, não por suposição.
7. **Demora de fora é dita.** Quando o tempo é do sistema ou do aparelho, a tela explica o que acontece e quanto costuma levar.

**Percebeu lentidão durante qualquer trabalho?** Meça, ache a etapa que gasta o tempo e corrija na origem. Se a causa estiver fora do Runner, registre a medida em [status.md](../operacao/status.md).

**Exemplo.** A imagem do iPhone por Wi-Fi era lenta porque cada quadro saía com qualidade mínima de 90%. O ajuste ficou onde a imagem nasce (`src/contexts/devices/infrastructure/ios/agent/build/wda-source.mjs`), e não num intervalo maior na tela.
