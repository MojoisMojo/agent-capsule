import {displayText} from './cli-confirm.ts';
import {stageNames} from './cli-progress.ts';
import type {Stage} from './progress.ts';
import {scrubText} from './paths.ts';

export function errorDetail(error:unknown){
  try{return scrubText(error instanceof Error?error.message:String(error)).text;}
  catch{return 'Unterminated private key cannot be safely captured';}
}

export interface ArchiveAttempt {
  path:string;
  saved?:{name:string;image:string};
}

export function errorText(detail:string,stage?:Stage,archive?:ArchiveAttempt){
  const lines:string[]=[];
  if(archive?.saved)lines.push('✓ Saved '+displayText(archive.saved.name)+' · '+archive.saved.image.slice(0,12));
  const explain=(message:string,action:string)=>lines.push('✗ '+message,'→ '+action);
  if(/Session changed (during capture|since selection)|no longer available\. Run cap sessions/i.test(detail)){
    explain('Session changed since selection.','Wait for the source turn to finish, then run cap sessions and select it again.');
  }else if(/^Ref changed concurrently/.test(detail)){
    explain('The image name changed during this operation.','Check the latest image before updating the name, or choose a different name.');
  }else if(/^Attach (?:file\/directory )?conflict: /.test(detail)){
    explain('A file already exists at '+displayText(detail.slice(detail.indexOf(': ')+2))+'.','Choose another folder or resolve the conflict and retry.');
  }else if(/^Destination (already exists|appeared during restore)/.test(detail)){
    explain('Cannot restore into an existing destination.','Choose an unused directory with --into.');
  }else if(/^Receiving project (?:parent )?changed|^Destination changed during restore/.test(detail)){
    explain('The receiving project changed during handoff.','Check the target directory before choosing it again.');
  }else if(/^Update Capsule on the receiving host to support SSH project preflight/.test(detail)){
    explain('Remote Capsule does not support project preflight.','Update Capsule on the receiving host.');
  }else if(/Unterminated private key cannot be safely captured/i.test(detail)){
    explain('Security check blocked capture. A possible private key has no closing marker.',
      'Review the source conversation and selected files for sensitive material before saving.');
  }else if(/^Public sharing blocked:/.test(detail)){
    explain('Public sharing checks blocked export.','Use cap audit-share to review the image before sharing.');
  }else if(archive && /^EEXIST:/.test(detail) && stage==='export'){
    explain('Archive already exists at '+displayText(archive.path)+'.',
      archive.saved?'Use cap export with the saved image and a different output path.':'Choose a different output path with -o.');
  }else if(/^ENOSPC:/.test(detail)){
    explain('Not enough disk space'+(stage?' while '+stageNames[stage].toLowerCase():'')+'.','Check free space on the store and destination filesystems.');
  }else{
    const prefix=archive?'Could not export archive':stage?stageNames[stage]+' failed':'';
    if(prefix)lines.push('✗ '+prefix);
    lines.push((prefix?'  ':'✗ ')+detail.split('\n').map(displayText).join('\n  '));
  }
  return lines.join('\n');
}
