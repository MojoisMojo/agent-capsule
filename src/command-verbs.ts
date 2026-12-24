/** Normalize the verb only. Caller verification still compares the original argv. */
export function commandVerb(verb:string) {
  return verb==='mv'?'move':verb;
}

export function capturesCaller(verb:string){
  return ['save','move','migrate'].includes(commandVerb(verb));
}

export function saveUsage(command='cap save'){
  return 'Use -t <name> to name the saved image (e.g. '+command+' -t demo or '+command+' 1 -t demo). Use -o <file.capsule> to export.';
}
