export function* rowNumbers(expression:string,label='session'){
  const seen=new Set<number>();
  for(const part of expression.split(',')){
    const match=part.match(/^([1-9]\d*)(?:-([1-9]\d*))?$/);
    if(!match)throw new Error('Expected '+label+' numbers or ranges such as 1,3 or 1-5');
    const start=Number(match[1]),end=Number(match[2]??match[1]);
    if(!Number.isSafeInteger(end)||end<start)throw new Error('Invalid '+label+' range');
    for(let n=start;n<=end;n++){
      if(seen.has(n))throw new Error('Duplicate '+label+' number');
      seen.add(n);
      yield n;
    }
  }
}
