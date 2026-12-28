### Novidades
- O relatório das evidências abre com Aprovado, Reprovado ou Incompleto e uma tabela: passo, esperado, obtido, tempo e print de cada um.
- O agente confere cada passo numa chamada só: o Runner tira o print e já devolve os erros e as chamadas que falharam no caminho.
- As habilidades Validar e Executar spec sempre terminam com o relatório pronto para enviar.

### Correções
- Se aparece uma mensagem de erro no lugar do resultado, o agente para na hora e diz qual, em vez de seguir ou dizer que deu certo.
- O agente só toca no que foi pedido: "Pagar" nunca vira "Apagar conta", nem "aprovado" vale para "Reprovado".
- Um aviso que pede resposta encerra a espera em segundos, sem gastar o tempo todo.
- Os erros mostram ao agente só o código do seu app: as linhas de bibliotecas são contadas, não listadas.
- Espelhamento: os passos do iPhone sem cabo ficam em Ver o iPhone sem cabo, fechados até você querer.
- Espelhamento: se a busca por celulares falha, a tela diz o motivo e oferece Procurar de novo.
