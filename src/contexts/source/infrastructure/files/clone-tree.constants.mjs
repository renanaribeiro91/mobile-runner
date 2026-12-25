// @ts-check
// One clonefile(2) call clones a whole directory on APFS (3.9 s for 141 mil arquivos); `cp -c -R` clones file by file (33 s).
export const SOURCE = '#include <sys/clonefile.h>\n#include <stdio.h>\nint main(int c, char **v) { if (c != 3) return 2; int r = clonefile(v[1], v[2], 0); if (r) perror("clonefile"); return r ? 1 : 0; }\n';
