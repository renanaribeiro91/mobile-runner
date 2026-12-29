// @ts-check
/**
 * Apple's developer image of Xcode 27 for iPhones, the one that shows the screen and takes the finger. Apple signs it for each phone when it is put there.
 * Checked 2026-12-29: the commit of github.com/doronz88/DeveloperDiskImage and the SHA-256 of what it holds.
 */
export const IMAGE_BUILD = '27B52';
export const IMAGE_URL = 'https://raw.githubusercontent.com/doronz88/DeveloperDiskImage/a1020f81b6429f5ce40408cbe21c690512b613b5/PersonalizedImages/Xcode_iOS_DDI_Cryptex';
/** @type {Record<string, string>} */
export const IMAGE_FILES = {
  'BuildManifest.plist': '537391eb2f37e604fc693f422c1568af97220067853e663391ba3e8258569d6e',
  'Image.dmg': '500d4139f7963650e6c796d950267ed38909e7d183ad26bba073257529bfe173',
  'Image.dmg.cryptex_info': '0180ee20ce5daa7978fe38f24c742361726789ea6af82c3c1d2afc480734a531',
  'Image.dmg.root_hash': '5f3281961396be5fe008e11641ffc25c7db24c11d3789ff0c4ff0fa6d47b94ca',
  'Image.dmg.trustcache': '2719aa3f1c99245432512116fb8a56d55ec224c706e545772d4c17c1233ac475',
};
export const MOST_BYTES = 64 << 20;
/** Sending it took 11 s over Wi-Fi; a slow network takes longer. */
export const INSTALL_MS = 120000;
/** The phone closes the tunnel when an image goes. */
export const SETTLE_MS = 1000;
