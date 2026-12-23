### Melhorias
- Ajustes e o início das sessões não esperam mais o terminal a cada abertura do Runner: a leitura fica guardada e se renova sozinha.
- Com o computador ocupado, o Runner usa a última leitura boa do terminal em vez de seguir sem ela.
- A página do projeto ficou mais simples: a aba Telas conhecidas saiu. O agente continua lembrando os caminhos e avisos do app; é só pedir a ele.
### Correções
- As mensagens dizem só o que o Runner viu: download que não terminou, recusa de acesso e certificado não reconhecido agora são avisos diferentes.
- Repositório que não respondeu, que recusou o acesso ou que só aceita redes autorizadas aparece cada um com o seu motivo.
- Servidor de dependências que responde com erro não aparece mais como falta de internet ou de VPN.
- iPhone que recusa a assinatura do app não é mais descrito como aparelho fora do perfil sem prova disso.
- Falta de espaço ao instalar o CocoaPods não aparece mais como bloqueio de rede.
- No Windows, uma regra de firewall que bloqueia o Runner é percebida mesmo quando outra permite.
- Ver o iPhone pelo app Espelhamento do iPhone: os textos agora explicam por que a tela dele fica bloqueada, sem instruções que se contradizem.
