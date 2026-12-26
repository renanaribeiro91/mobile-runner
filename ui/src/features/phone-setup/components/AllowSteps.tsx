/** Without the box the phone lets this computer in only while the cable is there; with it, Wi-Fi debugging takes it as paired. */
export function AllowSteps() {
  return <>
    <li>Ligue <b>Depuração USB</b>.</li>
    <li>Desbloqueie o celular e conecte-o direto no computador, sem adaptador, com um cabo que passe dados, não só carga.</li>
    <li>Quando ele perguntar, marque a caixinha <b>Sempre permitir</b> e só depois toque em <b>Permitir</b>.</li>
  </>;
}
