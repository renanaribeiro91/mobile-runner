/** The CocoaPods gems are stuck after this long without a line from RubyGems (never less than the old 15-minute limit). */
export const GEMS_IDLE_MS = 15 * 60 * 1000;
export const COCOAPODS_VERSION = '1.16.2';
/**
 * Homebrew's own relocatable Ruby (github.com/Homebrew/homebrew-portable-ruby), checked 2026-12-29 with a real `pod install` on both processors. The 3.3 series is the last
 * that brings every compiled part CocoaPods asks for: nothing is built here, so neither Xcode nor the version of macOS matters.
 */
export const RUBY_VERSION = '3.3.8';
const from = (/** @type {string} */ system) => `https://github.com/Homebrew/homebrew-portable-ruby/releases/download/${RUBY_VERSION}/portable-ruby-${RUBY_VERSION}.${system}.bottle.tar.gz`;
export const RUBY = Object.freeze({
  arm64: { url: from('arm64_big_sur'), sha256: '7645e2d653a335798030f6502e7834dfdbeeec5629429a1a34da5dbb2c57d63e' },
  x64: { url: from('el_capitan'), sha256: 'ef0bc1da0f381f61f3e1fbc1abaf7616f66d1e2fff5eff3682645f966077392d' },
});
