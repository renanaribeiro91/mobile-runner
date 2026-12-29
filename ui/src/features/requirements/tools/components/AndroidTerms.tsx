import { ANDROID_TERMS_URL } from '../../../../../../src/shared/domain/devices/android-terms.constants.mjs';

export const AndroidTerms = () => <>
  <p>O Android SDK e o Android Studio são do Google e só podem ser instalados depois que você aceita o Contrato de Licença do Android SDK.</p>
  <p><a href={ANDROID_TERMS_URL} target="_blank" rel="noreferrer">Ler os termos completos</a></p>
</>;
