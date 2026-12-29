// @ts-check
/** The official page that solves each case in the project itself. */
export const VERSION_GUIDES = { scenes: 'https://capacitorjs.com/docs/updating/8-5', target: 'https://capacitorjs.com/docs/main/reference/support-policy' };

const ONLY_COPY = 'só na cópia da sessão; o seu projeto não muda.';
const SOLVE = 'Para resolver de vez no projeto, quando quiser:';
const ADOPT = `no Capacitor, siga o guia oficial de atualização para o 8.5 (${VERSION_GUIDES.scenes})`;

/**
 * Every case of a project, a tool and a device of different versions, in one place: what it does to the app, what the Runner does about it and where the project solves it.
 * `before` is said on screen before starting, and only when the person gains from knowing it; `log` is said in the session when it happens. `info` is solved by the Runner and asks nothing; `warn` may still stop the app.
 * @type {Record<string, { severity: 'info' | 'warn', before?: (facts: any) => string, log?: (facts: any) => string, guide?: string }>}
 */
export const VERSION_CASES = {
  IOS_SCENES_ADOPTED: { severity: 'info', guide: VERSION_GUIDES.scenes,
    before: () => `Este projeto ainda não está pronto para o iOS 27. O Runner adapta o app ${ONLY_COPY}`,
    log: () => `O iOS 27 só abre apps do Xcode 27 que adotam cenas (UIScene), e este projeto ainda não adota. O Runner adotou ${ONLY_COPY} ${SOLVE} ${ADOPT}.` },
  IOS_SCENES_OWED: { severity: 'warn', guide: VERSION_GUIDES.scenes,
    before: () => 'Este projeto ainda não está pronto para o iOS 27 e só o código dele pode resolver: num iPhone com iOS 27 o app fecha ao abrir. Em versões anteriores ele abre.',
    log: () => `O iOS 27 só abre apps do Xcode 27 que adotam cenas (UIScene). Este projeto cria a própria janela no AppDelegate, então só o código dele pode adotar: ${ADOPT}. Num iOS 26 ou mais antigo ele abre como está.` },
  IOS_TARGET_RAISED: { severity: 'info', guide: VERSION_GUIDES.target,
    log: ({ found, minimum }) => `O projeto, ou uma biblioteca dele, pede iOS ${found}, e o Xcode deste Mac só compila para iOS ${minimum} ou mais novo. O Runner usou ${minimum} ${ONLY_COPY} ${SOLVE} suba o iOS mínimo dele para ${minimum}.` },
  DEVICE_SYSTEM_OLD: { severity: 'warn', before: ({ need, have, device }) => `O app pede ${need} ou mais novo, e ${device} tem ${have}: ele não vai instalar. Escolha um aparelho mais novo.` },
  XCODE_PROJECT_VERSION: { severity: 'warn', before: ({ need, have }) => `Este projeto pede o Xcode ${need} ou mais novo e este Mac tem o ${have}: o build pode falhar. Atualize o Xcode pela App Store.` },
  JAVA_PROJECT_VERSION: { severity: 'info', before: ({ need }) => `O Java ${need}, que este projeto pede, será instalado ao iniciar; os outros projetos continuam com o deles.` },
};
