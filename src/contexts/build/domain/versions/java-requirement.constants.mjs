// @ts-check
/** Where an Android project says which Java it needs, relative to the app's package. */
export const JAVA_FILES = Object.freeze(['android/build.gradle', 'android/build.gradle.kts', 'android/settings.gradle', 'android/settings.gradle.kts', 'android/variables.gradle', 'android/gradle.properties',
  'android/gradle/libs.versions.toml', 'android/gradle/wrapper/gradle-wrapper.properties', 'android/app/build.gradle', 'android/app/build.gradle.kts', 'android/app/capacitor.build.gradle', 'package.json']);
export const NEWEST = 21;
export const DECLARED = [/\bVERSION_(?:1_)?(\d+)\b/g, /\bJVM_(?:1_)?(\d+)\b/g, /\bjvmTarget\s*=?\s*['"](?:1\.)?(\d+)['"]/g, /\bjvmToolchain\s*\(\s*(\d+)/g, /\bJavaLanguageVersion\.of\s*\(\s*(\d+)/g];
