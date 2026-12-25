// @ts-check
export const WINDOWS_PROCESS_TABLE = ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'];
// The state column of netstat is translated by Windows; a listener is the row whose remote side is the wildcard.
export const NETSTAT_LISTENER = /^\s*TCP\s+\S+:(\d+)\s+(?:0\.0\.0\.0:0|\[::\]:0)\s+\S+\s+(\d+)\s*$/;
