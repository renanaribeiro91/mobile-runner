// @ts-check
import { execFile } from '../../../../shared/process/child.mjs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const DAEMON = 'org.gradle.launcher.daemon.bootstrap.GradleDaemon';
/** Only the java process itself: a shell or search whose command line merely mentions the daemon is not one. */
const JAVA_COMMAND = /^\s*\d+\s+("[^"]*java(\.exe)?"|\S*java(\.exe)?)\s/i;

/**
 * The pids of the Gradle daemons running now, by their command line, the same way on macOS, Linux and Windows.
 * @param {{ platform?: string, list?: (platform: string) => Promise<string> }} [deps]
 * @returns {Promise<Set<number>>}
 */
export async function gradleDaemonPids({ platform = process.platform, list = listProcesses } = {}) {
  const lines = (await list(platform).catch(() => '')).split(/\r?\n/);
  return new Set(lines.filter(line => JAVA_COMMAND.test(line) && line.includes(DAEMON)).map(line => Number.parseInt(line.trim(), 10)).filter(pid => Number.isSafeInteger(pid) && pid > 1));
}

/** One line per process: its pid, then its command line. @param {string} platform */
async function listProcesses(platform) {
  const options = { maxBuffer: 64 * 1024 * 1024, timeout: 20000 };
  if (platform === 'win32') {
    return (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='java.exe'\" | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }"], options)).stdout;
  }
  return (await run('ps', ['-axo', 'pid=,command='], options)).stdout;
}
