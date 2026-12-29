import { exec as execFileAsync } from '../../../../../../shared/process/execution/child/child.mjs';
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { openDownload } from '../../../../../../shared/process/downloads/http-download.mjs';
import { resolveBinary } from '../../../../../../shared/process/execution/binary/resolve-binary.mjs';

/** curl (which CocoaPods uses to download pods) waits forever on a stalled connection: drop one that crawls so the download is retried. */
export async function curlStallGuard(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(path.join(directory, '.curlrc'), 'connect-timeout = 20\nspeed-time = 30\nspeed-limit = 20000\n', { mode: 0o600 });
  return { CURL_HOME: directory };
}

/**
 * A pod's http archive that CocoaPods' curl could not finish (some CDNs stall every fresh connection but serve a ranged one):
 * download it again with Range resume until complete, then hand it to CocoaPods' own cache so `pod install` finds it.
 */
export async function downloadResumable(url, file, { env = process.env, open = openDownload, attempts = 40, idleLimit = 5, stallMs = 30000 } = {}) {
  let offset = 0, total = null, idle = 0;
  await writeFile(file, '');
  for (let attempt = 0; attempt < attempts && idle < idleLimit && (total === null || offset < total); attempt++) {
    const before = offset;
    try {
      const response = await open(url, { env, rangeStart: offset || undefined, signal: AbortSignal.timeout(stallMs * 2) });
      if (response.statusCode === 200 && offset) { offset = 0; await writeFile(file, ''); }
      const range = /\/(\d+)$/.exec(String(response.headers?.['content-range'] ?? ''))?.[1];
      total = range ? Number(range) : response.statusCode === 200 && response.headers?.['content-length'] ? Number(response.headers['content-length']) : total;
      for await (const chunk of response) { await appendFile(file, chunk); offset += chunk.length; }
    } catch { /* a stalled or reset connection resumes from the bytes already written */ }
    idle = offset > before ? 0 : idle + 1;
  }
  return total !== null && offset === total ? { bytes: offset } : null;
}

const PRIME_RUBY = `
require 'cocoapods'; require 'tmpdir'
archive, url, name = ARGV
request = Pod::Downloader::Request.new(name: name, params: { http: url })
cache = Pod::Downloader::Cache.new(Pod::Config.instance.cache_root + 'Pods')
Dir.mktmpdir do |dir|
  Pod::Downloader.for_target(Pathname(dir), { http: "file://#{archive}" }).download
  file = Dir[File.join(dir, '*.podspec'), File.join(dir, '*.podspec.json')].first or abort 'podspec not found'
  spec = Pod::Specification.from_file(Pathname(file))
  opts = { name: name, params: { http: url } }
  cache.send(:copy_and_clean, Pathname(dir), cache.send(:path_for_pod, request, **opts), spec)
  cache.send(:write_spec, spec, cache.send(:path_for_spec, request, **opts))
end`;

/** The Ruby that runs CocoaPods: a gem binstub's own interpreter, the one a wrapper script (Homebrew) execs with its GEM_HOME, or the Ruby itself where the wrapper execs it (the Runner's). */
export async function cocoaPodsRuby(podFile, env) {
  const text = await readFile(podFile, 'utf8').catch(() => '');
  const gemHome = /GEM_HOME="([^"]+)"/.exec(text)?.[1];
  const exec = /exec (["'])(.+?)\1/.exec(text)?.[2];
  const script = exec ? await readFile(exec, 'utf8').catch(() => '') : text;
  const shebang = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(script);
  const ruby = shebang ? (shebang[1].endsWith('/env') ? shebang[2] ?? 'ruby' : shebang[1]) : exec ?? 'ruby';
  return { ruby: ruby.startsWith('/') ? ruby : await resolveBinary(ruby, { env }).catch(() => ruby), env: gemHome ? { ...env, GEM_HOME: gemHome } : env };
}

export async function recoverPodDownload({ pod, url, directory, env = process.env, download = downloadResumable, prime }) {
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    // CocoaPods tells the archive type from the file name: keep the URL's own.
    const archive = path.join(directory, path.basename(new URL(url).pathname) || `${pod}.archive`);
    if (!(await download(url, archive, { env }))) return false;
    if (prime) return await prime({ archive, url, pod });
    const { ruby, env: rubyEnv } = await cocoaPodsRuby(await resolveBinary('pod', { env }), env);
    await execFileAsync(ruby, ['-e', PRIME_RUBY, archive, url, pod], { env: rubyEnv, timeout: 120000, maxBuffer: 1024 * 1024 });
    return true;
  } catch { return false; } finally { await rm(directory, { recursive: true, force: true }); }
}
