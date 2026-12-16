export const legacyReleaseHost = 'wc.smke.gg';

export function releaseFile(name, host) {
  return name === 'stable.json' && host?.split(':')[0].toLowerCase() === legacyReleaseHost
    ? 'stable-wc.json' : name;
}
