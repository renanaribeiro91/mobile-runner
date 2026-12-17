### Novidades
- Projeto ligado que não sobe não derruba mais o app: ele segue com o publicado, mostra o motivo e volta para o seu código depois.
- O token do npm fica sempre em Ajustes, para trocar quando mudar.

### Correções
- Falhas mostram a causa exata dita pela ferramenta (npm, build, simulador, adb), na sessão e nos logs.
- A instalação das dependências segue o .npmrc do próprio projeto, como a esteira; sem .npmrc, vale o padrão do npm.
- Certificado da empresa: o Runner só diz qual falta ou venceu, e só para servidores que os projetos usam.
- O token salvo em Ajustes passa a ser reconhecido na verificação.
