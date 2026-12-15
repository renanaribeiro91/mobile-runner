### Correções
- App no Simulador do iPhone volta a abrir: o Runner assina o app como o Xcode, e Firebase, login seguro e biometria funcionam.
- O aparelho escolhido em Nova sessão é sempre respeitado; se ele sumir, a sessão avisa em vez de usar outro.
- Preparar as variáveis ficou bem mais rápido.
- O build usa proxy, certificado corporativo e keystore como no seu terminal.
- No Android, sem escolha de perfil, o app vai para o perfil pessoal, como no Android Studio.
- A sessão não cai mais por não conseguir confirmar a porta com o servidor no ar.
- O app instalado é sempre o da variante escolhida.
- Logs mais limpos e claros: linguagem simples, sem códigos internos, e o log do sistema separado do log do app.
- Arquivos gerados pelos scripts do projeto não aparecem mais como alteração sua no Live Reload.
