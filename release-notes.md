### Novidades
- O Claude entende pedidos em linguagem natural em qualquer ferramenta e pergunta com opções quando há dúvida.
- O Claude pode liberar espaço, excluir sessões, liberar portas, cadastrar projetos, editar a configuração e atualizar o Runner, com sua aprovação.
- A instalação no aparelho é sempre limpa; apps de ambientes diferentes convivem e app da loja pede confirmação.
- Instalação no iPhone e no Android mostra o progresso, percebe travamento em segundos e diz a causa real.
- Logs de build organizados e legíveis no iPhone e no Android, com o log original completo salvo na sessão.
- Requisições do service worker aparecem uma vez, marcadas, e repetições viram uma linha com contagem.
- Quando o app fica em loop na abertura, a sessão diz a causa provável.

### Correções
- O build Android usa o ambiente e os arquivos locais da sua máquina, como no terminal.
- Variável sem valor no Runner não sobrescreve a do projeto e não aparece como vazia.
- Versões do projeto usam o mesmo login do Git do seu terminal.
- Android SDK sem as ferramentas de linha de comando aparece como Atualizar, sem bloquear.
- Falha de build mostra a causa real do Gradle ou do Xcode.
- Perfil de trabalho do Android sem bloqueios falsos.
- Parar a sessão desliga o emulador ou Simulador que o Runner ligou para ela.
- Lista de projetos atualiza sozinha ao adicionar ou remover.
- Modal de Parar mais claro, e telas sem quebra de layout com textos longos.
