/** The folder comes as an argument and is quoted by AppleScript itself: nothing of it is read as a command. */
export const ACCEPT_TERMS_SCRIPT = `on run argv
  set xcodebuild to "DEVELOPER_DIR=" & quoted form of (item 1 of argv) & " " & quoted form of ((item 1 of argv) & "/usr/bin/xcodebuild")
  do shell script xcodebuild & " -license accept && " & xcodebuild & " -runFirstLaunch" with prompt "O Mobile Runner vai registrar que você aceitou os termos do Xcode." with administrator privileges
end run`;
