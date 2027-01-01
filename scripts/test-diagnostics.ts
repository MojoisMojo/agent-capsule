// A public Actions annotation should identify the test even when the log
// requires sign-in. Only use selected filenames and numeric stack locations.
export function failedTestFiles(files: string[], stderr: string) {
  const failures = new Set<string>();
  let file: string | undefined, line = '';
  for (const row of stderr.split(/\r?\n/)) {
    if (/^\d+ tests? failed:/.test(row)) break; // Bun repeats failures without file headers.
    const header = row.match(/(?:^|\/)([a-z0-9-]+\.test\.ts):$/);
    if (header) {
      file = files.includes(header[1]) ? header[1] : undefined;
      line = '';
    } else if (file && /^\s+at /.test(row)) {
      const frame = row.match(/\/([a-z0-9-]+\.test\.ts):(\d+):\d+\)?$/);
      if (!line && frame?.[1] === file) line = ':' + frame[2];
    } else if (/^\((fail|pass|skip)\)/.test(row)) {
      if (file && row.startsWith('(fail)')) failures.add(file + line);
      line = '';
    }
  }
  return [...failures];
}
