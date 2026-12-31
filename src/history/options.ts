export function checkRecallSelectors(tokens:readonly {kind:string;name?:string}[]){
  for(const key of ['harness','profile','author','list-authors']){
    if(tokens.filter(t=>t.kind==='option' && t.name===key).length>1)
      throw new Error('Use one --'+key+(key==='harness'?' with a comma-separated list.':'.'));
  }
}

// Keep terminal and chat lookup separate from collection: lookup never
// takes a connection option or falls back to opening an SSH connection.
export const lookupStrings=['year','since','until','role','source','project','offset','branches'] as const;
export const historyFlags=[...lookupStrings,'limit','harness','session','include-internal','status'];
