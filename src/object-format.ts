import {assertHostName} from './platform/fs.ts';

// v1 object encoding and name checks are shared by writers, readers and adapters.
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${Array.from(value, canonical).join(',')}]`;
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Object contains a non-finite number');
  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).filter(key => object[key] !== undefined).sort()
      .map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
  }
  const result = JSON.stringify(value);
  if (result === undefined) throw new Error('Object contains a non-JSON value');
  return result;
}

export function assertHash(id: string): void {
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid object id');
}

export function assertName(name: string): void {
  if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[/\\\x00-\x1f]/.test(name)) {
    throw new Error('Invalid path component');
  }
  assertHostName(name);
}
