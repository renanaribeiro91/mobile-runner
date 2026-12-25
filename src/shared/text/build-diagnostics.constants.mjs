// Only recognized build diagnostics become readable lines; any other output may hold
// unrecognizable secrets and stays a byte count. Known secret values are removed verbatim.
// `[!]` is how xcbeautify marks a warning and how CocoaPods marks everything it says; only what CocoaPods says of a failure is an error. `[x]` is xcbeautify's error.
export const BRACKET_FAILURE = /^\[!\] (?:Unable to|Failed to|Could not|CocoaPods could not|Invalid |No `?Podfile|Error |An error|Oh no|\/usr\/bin\/)|^\[x\] /;
export const DIAGNOSTICS = [
  // A shell that cannot find the tool a script calls (exit 127), a missing module or a busy port: the cause of a start that dies at once.
  [/(?:command not found|: not found|No such file or directory|Cannot find module|MODULE_NOT_FOUND|\bENOENT\b|already in use|EADDRINUSE)/, 'error'],
  // Compilers report causes as `<file>: error: ...`; without these lines a failed native build has no explanation.
  [/(?:^|: )(?:fatal )?error: |^The following build commands failed:|^> Task :\S+ FAILED$/, 'error'],
  [/^(✘ \[ERROR\]|ERROR\b|Error: |error TS\d+|(?:✖ )?Failed to compile|FAILURE: |\* What went wrong:|BUILD FAILED|\*\* BUILD FAILED \*\*|e: |\S+\.(?:swift|m|kt|java|gradle):\d+(?::\d+)?: error\b|\S+\.(?:ts|html|s?css|js|mjs):\d+:\d+ - error\b)/, 'error'],
  [BRACKET_FAILURE, 'error'],
  [/^\[!\] /, 'warn'],
  // Gradle's "What went wrong" body: without these lines a failed build has no cause in the log.
  [/^(Execution failed for task|A problem occurred|Could not (?:resolve|find|determine|get|create|open|read)|Caused by: |Failed to |> (?:Could not|Failed|A failure|A problem|Execution failed|Unable to|Compilation failed|There were failing|Received status code|Connect to |Connect timed out|Read timed out|Connection refused|No route to host|Proxy|PKIX path|Remote host terminated|No cached version|\S*Exception\b))/, 'error'],
  // Project scripts in Portuguese ("[runner] ERRO: ...") must not vanish from the log either.
  [/^(?:\[[^\]]{1,30}\] )?(?:ERRO|Erro|FALHA|Falha)\b|^❌/, 'error'],
  [/^(?:\[[^\]]{1,30}\] )?(?:AVISO|Aviso|ATENÇÃO)\b|^⚠/, 'warn'],
  [/^(▲ \[WARNING\]|WARNING\b|Warning: )/, 'warn'],
  [/^(BUILD SUCCESSFUL|\*\* BUILD SUCCEEDED \*\*|> Task :\S+(?: (?:FAILED|NO-SOURCE))?$|Pod installation complete|\[capacitor\]|✔ Copying|✔ copy |✔ |Application bundle generation (complete|failed)|Compiled successfully|Build at: |Initial (chunk files|total)|Watch mode enabled|\*\* Angular Live Development Server)/, 'info'],
];
// The public facts the Runner itself sets (runnerVariables in start-session); any other CI_*/MR_* may be a team secret.
export const LOOPBACK_URL = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?(?:\/[A-Za-z0-9_.~%/-]*)?$/;
export const NETWORK_ADDRESS = /^(?:\d{1,5}|localhost|\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?)$/;
export const RUNNER_PUBLIC_VARIABLES = new Set(['MR_ENVIRONMENT', 'MR_PLATFORM', 'MR_VARIANT', 'MR_SESSION_ID', 'MR_GIT_SHA', 'MR_GIT_REF',
  'CI_PLATFORM', 'CI_GIT_COMMIT_SHA', 'CI_GIT_REF', 'CI_GIT_REF_TYPE', 'CI_BUILD_ID', 'CI_AUTOMATED_BUILD']);
