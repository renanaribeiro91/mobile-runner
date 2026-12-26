// @ts-check
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';

// Xcode 26 disallows the private Darwin header netinet6/in6.h as a modular
// import. The public netinet/in.h already supplies the IPv6 definitions.
// Absent plugin means nothing to patch.
export async function patchAdvancedHttpHeaders(work) {
  const dir = path.join(work, 'ios/capacitor-cordova-ios-plugins/sources/CordovaPluginAdvancedHttp');
  const result = [];
  for (const file of ['SM_AFNetworkReachabilityManager.m', 'SM_AFHTTPSessionManager.m']) {
    const target = path.join(dir, file);
    const input = await readFile(target, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (input === null || !/^#import <netinet6\/in6\.h>\r?\n/m.test(input)) continue;
    requireCondition(input.includes('#import <netinet/in.h>'), 'IOS_PUBLIC_INET_HEADER_MISSING');
    requireCondition((input.match(/^#import <netinet6\/in6\.h>\r?\n/gm) ?? []).length === 1, 'IOS_PRIVATE_HEADER_AMBIGUOUS');
    await writeFile(target, input.replace(/^#import <netinet6\/in6\.h>\r?\n/m, ''));
    result.push(file);
  }
  return result;
}
