import type {Registration} from '../integration-files.ts';

interface Integration {
  /** Setup flag; integrations with the same flag are selected together. */
  option:string;
  healthField:string;
  setupHint:string;
  defaultMode:'always'|'detected';
}
export interface SkillFile {
  root:string;
  parts:readonly string[];
  companionOf?:readonly string[];
  text:string;
}
export interface SkillContext {
  state:string;
  userHome:string;
  launcher:string;
}
export interface SkillIntegration extends Integration {
  kind:'skill';
  files(context:SkillContext):[SkillFile,...SkillFile[]];
  verifyContents?:boolean;
}
export interface PluginIntegration extends Integration {
  kind:'plugin';
  install(state:string,development:boolean):Registration;
  healthy(state:string):boolean;
}
export type HostIntegration=SkillIntegration|PluginIntegration|(Integration & {kind:'none'});
