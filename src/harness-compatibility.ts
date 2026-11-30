// The application version identifies a candidate reader. Structural validation
// of each native record still decides whether a particular log is admissible.
import type {Harness} from './types.ts';

export const verifiedVersions = {pi:'1.5.2', dsh:'0.2.2-rc.3', codex:'0.135.0', claude:'2.1.332'} as const;

export function versionTier(harness:Harness, version:unknown) {
  if(!Object.hasOwn(verifiedVersions,harness))return 'unsupported';
  const baseline=verifiedVersions[harness as keyof typeof verifiedVersions];
  if (version===baseline) return 'verified-exact';
  if (typeof version!=='string') return 'unsupported';
  if (harness==='codex') {
    return /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:alpha|beta|rc)(?:\.[0-9A-Za-z-]+)+)?$/.test(version)
      ? 'compatible-candidate' : 'unsupported';
  }
  const parts=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (!parts) return 'unsupported';
  const [major,minor,patch]=parts.slice(1).map(Number);
  const [baseMajor,baseMinor,basePatch]=baseline.split('-')[0].split('.').map(Number);
  if (major!==baseMajor || ![minor,patch].every(Number.isSafeInteger)) return 'unsupported';
  if (minor>baseMinor || (minor===baseMinor && (patch>basePatch || (patch===basePatch && baseline.includes('-')))))
    return 'compatible-candidate';
  return 'unsupported';
}

export const nativeExtensions=['message-metadata','tool-annotations','telemetry-event','ignorable-event'] as const;
export type NativeExtension=typeof nativeExtensions[number];

export function recordExtension(target:{nativeExtensions?:NativeExtension[]}, feature:NativeExtension) {
  const features=target.nativeExtensions ??= [];
  if (!features.includes(feature)) features.push(feature);
}
