/**
 * Native platforms the inspection proved: a Capacitor project with android/ or ios/ runs there without
 * hand-editing. An environment named like an Android flavor builds that flavor; any other is chosen in
 * the native profile (the build asks for it).
 */
export function nativePlatforms(app, stages, declared = []) {
  // AD-15: quando o projeto declara os scripts do build nativo, eles mesmos geram a pasta `android/`
  // (ela pode não estar versionada). Os scripts do projeto rodam antes do Gradle, que lê o projeto gerado.
  const generatedAndroid = declared.includes('android');
  const android = app.capabilities.android === 'STRUCTURE_VERIFIED' && app.native?.android;
  const ios = app.capabilities.ios === 'STRUCTURE_VERIFIED' && app.native?.ios;
  const flavored = android ? Object.keys(stages).filter(stage => android.flavors.some(flavor => flavor.name === stage)) : [];
  const flavorOf = stage => android.flavors.find(flavor => flavor.name === stage).name;
  return {
    web: {},
    android: android || generatedAndroid ? {
      projectDir: 'android',
      ...(flavored.length ? {
        flavorByStage: Object.fromEntries(flavored.map(stage => [stage, flavorOf(stage)])),
      } : {}),
    } : null,
    // Basta o projeto/workspace do Xcode existir: o scheme só entra quando o repositório versiona um único
    // compartilhado. Sem ele o build usa o scheme escolhido no ambiente ou "App", que é o caso de todo
    // projeto Capacitor que não versiona `xcshareddata` — antes isso deixava o iOS como não suportado.
    ios: ios?.container
      ? { workspace: ios.container, ...(ios.schemes.length === 1 ? { scheme: ios.schemes[0] } : {}) } : null,
  };
}
