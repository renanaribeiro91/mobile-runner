### Novidades
- Print da sessão no navegador: session_capture salva a tela da web como nas outras plataformas.
- Vídeo da sessão no navegador: session_record_start e session_record_stop gravam a janela da sessão, mesmo atrás de outras janelas.
- Guia do Claude mostra como chamar o agente e as skills do Copiloto, com um exemplo real da resposta de cada uma.

### Correções
- O Claude só diz que o app está pronto quando ele abriu; se a conferência falhar, diz o motivo.
- Projetos, plataformas e ambientes vêm do .mobile-runner.json da pasta, igual à execução: nada oferecido que não roda.
- Quando o código escolhido não pode ser lido, o plano não acusa ambiente, script ou porta por engano.
- Sessão removida enquanto a lista é lida não derruba mais a resposta nem vira "sessão informada".
- Copiloto aceita prova de print, confere de verdade a prova do Store e guarda o plano pela raiz do projeto.
- Régua do Copiloto não barra resposta honesta ("ainda não está pronto", "não verificado").
- Runner lento não é mais tratado como fechado, e o Copiloto abre o Runner sozinho antes de pedir ajuda.
- Pedidos informais vão para a ferramenta certa: "o app está pronto?", "quanto tempo levou", id de requisição na frase.
- Pasta de evidências mostra o nome do projeto, a branch e "em andamento" quando a sessão ainda roda.
- Uma instância de teste do Runner não troca mais a ligação do Claude de nenhum perfil.
