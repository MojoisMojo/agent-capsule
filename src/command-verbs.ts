/** Normalize the verb only. Caller verification still compares the original argv. */
export function commandVerb(verb:string) {
  switch(verb){
    case 'mv':return 'move';
    case 'switch':return 'eject';
    case 'commit':return 'save';
    case 'open':return 'load';
    default:return verb;
  }
}

export function capturesCaller(verb:string){
  return ['save','pack','eject','move','migrate'].includes(commandVerb(verb));
}

export function saveUsage(command='cap save'){
  return 'Use -t <name> to name the saved image (e.g. '+command+' -t demo or '+command+' 1 -t demo). Use -o <file.capsule> to export.';
}
