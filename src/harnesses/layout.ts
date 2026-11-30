export function projectKey(cwd: string): string {
  if(!cwd)throw new Error('Empty project path');
  let readable = '';
  let separatorRun = false;
  for (let index = 0; index < cwd.length; index++) {
    const char = cwd[index];
    if (char === '/' || char === '\\' || char === ':') {
      if (!separatorRun) readable += '-';
      separatorRun = true;
    } else {
      readable += char !== '~' && /^[A-Za-z0-9._-]$/.test(char) ? char : `~${cwd.charCodeAt(index).toString(16).toUpperCase().padStart(4, '0')}`;
      separatorRun = false;
    }
  }
  return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`;
}

export function encodeId(id: string): string {
  if (!id) throw new Error('Empty native session identity');
  if (id === '.' || id === '..') return id.split('').map(() => '~002E').join('');
  let encoded = '';
  for (let index = 0; index < id.length; index++) {
    const char = id[index];
    encoded += char !== '~' && /^[A-Za-z0-9._-]$/.test(char)
      ? char : `~${id.charCodeAt(index).toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return encoded;
}

