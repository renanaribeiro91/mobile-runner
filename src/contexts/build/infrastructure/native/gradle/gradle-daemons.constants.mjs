// @ts-check
export const DAEMON = 'org.gradle.launcher.daemon.bootstrap.GradleDaemon';
/** Only the java process itself: a shell or search whose command line merely mentions the daemon is not one. */
export const JAVA_COMMAND = /^\s*\d+\s+("[^"]*java(\.exe)?"|\S*java(\.exe)?)\s/i;
