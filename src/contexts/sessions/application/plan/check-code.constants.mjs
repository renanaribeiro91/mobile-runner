export const COMMIT_SHA = /^[a-f0-9]{40,64}$/;
export const COMMIT_DATE = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };
export const STALE_REASON = { network: 'o servidor não respondeu', unknown: 'a busca falhou', denied: 'o servidor recusou o acesso', 'not-allowed': 'o servidor só aceita redes autorizadas', address: 'o endereço do repositório não é https nem SSH' };
