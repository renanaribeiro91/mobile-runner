import { XCODE_TERMS_URL } from '../../../../../../src/shared/domain/devices/xcode-terms.constants.mjs';

export const XcodeTerms = () => <>
  <p>O Xcode é da Apple e só funciona neste Mac depois que você aceita o contrato de licença do Xcode e dos SDKs da Apple.</p>
  <p><a href={XCODE_TERMS_URL} target="_blank" rel="noreferrer">Ler os termos do Xcode</a></p>
  <p>Em seguida o Mac pede a senha de um administrador. O Runner não vê a senha.</p>
</>;
