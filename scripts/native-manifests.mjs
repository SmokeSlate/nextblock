import { sign } from 'node:crypto';
import { legacyReleaseHost, releaseFile } from '../server/native-releases.mjs';

// Each generation of the updater pins the installer to its own origin.
export function signedManifests(manifest, key) {
  return [legacyReleaseHost, 'nextblock.fyi'].map(host => {
    const platforms = Object.fromEntries(Object.entries(manifest.platforms)
      // The Swift Mac beta is a separate app, not an update for the MAUI bundle.
      .filter(([name]) => host !== legacyReleaseHost || name !== 'macos')
      .map(([name, entry]) => {
        const url = new URL(entry.url);
        url.hostname = host;
        return [name, { ...entry, url: url.href }];
      }));
    const payload = Buffer.from(JSON.stringify({ ...manifest, platforms }));
    const signature = sign('sha256', payload, key).toString('base64');
    return [releaseFile('stable.json', host), { payload: payload.toString('base64'), signature }];
  });
}
