import { Menu } from 'electron';

const template = (appName, mac) => [
  ...(mac ? [{ label: appName, submenu: [
    { role: 'about', label: `Sobre o ${appName}` }, { type: 'separator' },
    { role: 'hide', label: `Ocultar ${appName}` }, { role: 'hideOthers', label: 'Ocultar outros' }, { role: 'unhide', label: 'Mostrar tudo' }, { type: 'separator' },
    { role: 'quit', label: `Encerrar ${appName}` }] }] : []),
  { label: 'Editar', submenu: [
    { role: 'undo', label: 'Desfazer' }, { role: 'redo', label: 'Refazer' }, { type: 'separator' },
    { role: 'cut', label: 'Recortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Colar' }, { role: 'selectAll', label: 'Selecionar tudo' }] },
  { label: 'Janela', role: 'windowMenu', submenu: [
    { role: 'minimize', label: 'Minimizar' }, { role: 'zoom', label: 'Zoom' }, { role: 'togglefullscreen', label: 'Tela cheia' },
    ...(mac ? [{ type: 'separator' }, { role: 'front', label: 'Trazer tudo para a frente' }] : [{ role: 'close', label: 'Fechar' }])] },
];

export const installAppMenu = (appName, platform = process.platform) => Menu.setApplicationMenu(Menu.buildFromTemplate(template(appName, platform === 'darwin')));
