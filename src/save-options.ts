import {realpathSync} from 'node:fs';
import {workspaceGit} from './tree.ts';

export const chatModes=['text','calls','full'] as const;
export const fileModes=['none','used','git','all'] as const;
export const skillModes=['none','local','auto'] as const;
export const pathModes=['keep','remap','mask'] as const;

export interface SaveContent {
  chat:typeof chatModes[number];
  skills:typeof skillModes[number];
  paths:typeof pathModes[number];
  turns?:string;
}

export const contentFlags={
  chat:{type:'string',short:'c'},workspace:{type:'string',short:'w'},
  skills:{type:'string',short:'s'},paths:{type:'string',short:'p'},
  share:{type:'boolean'},turns:{type:'string'},
} as const;

function choice<T extends string>(flag:string,allowed:readonly T[],value:string):T {
  if(!allowed.includes(value as T))throw new Error('Invalid --'+flag+'. Choose '+allowed.join(', ')+'.');
  return value as T;
}

// Defer the Git probe until the selected session's actual project is known.
// A saved image uses its own Git plane and never probes a sender's filesystem.
export function saveSettings(flags:Partial<Record<keyof typeof contentFlags,unknown>>){
  const share=!!flags.share;
  const content:SaveContent={
    chat:choice('chat',chatModes,String(flags.chat??(share?'text':'full'))),
    skills:choice('skills',skillModes,String(flags.skills??(share?'auto':'local'))),
    paths:choice('paths',pathModes,String(flags.paths??(share?'remap':'keep'))),
    turns:flags.turns as string|undefined,
  };
  const workspaceMode=flags.workspace===undefined?(share?'none':undefined):choice('workspace',fileModes,String(flags.workspace));
  return {content,workspaceMode,implicitChat:flags.chat===undefined,share,protectText:share&&flags.paths===undefined};
}

export function defaultWorkspaceMode(workspace:string){
  return workspaceGit(workspace)?.root===realpathSync(workspace)?'git':'used';
}
