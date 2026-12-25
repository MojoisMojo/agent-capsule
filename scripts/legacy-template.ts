// Reproduce the published v1 teaching fixtures and benchmark inputs byte for byte.
// This entry point is deliberately outside the shipped CLI and plugin code.
import {portableMappings,selectedChat,withTrajectory,type ProjectionOptions} from '../src/save-chat.ts';
import {portableWorkspace,resourceRoot} from '../src/portable-paths.ts';
import {withStoreActivity} from '../src/store-activity.ts';
import type {Store} from '../src/store.ts';
import type {DatabaseSync} from '../src/sqlite.ts';
import {filterTree,skillResources,workspaceFilter,type WorkspaceMode} from '../src/workspace-mode.ts';
import type {Image} from '../src/types.ts';

interface TemplateOptions extends Omit<ProjectionOptions,'content'> {
  ref?:string;
  workspaceMode?:WorkspaceMode;
  include?:string[];
}

function saveTemplate(store:Store,selector:string,options:TemplateOptions,db:DatabaseSync){
  const source=store.resolve(selector),image=store.image(source);
  const expected=options.ref?store.readRef(options.ref):undefined;
  const mode=options.workspaceMode??'skeleton',included=workspaceFilter(mode,options.include);
  const mappings=portableMappings(image);
  const {native,view,workflow}=selectedChat(store,source,image,options,db);
  const resources=skillResources(store,image.workspace,image.resources);
  const template:Image={
    kind:'image',version:1,harness:image.harness,harnessVersion:image.harnessVersion,platform:image.platform,
    cwd:portableWorkspace,workspaceMode:mode,workspace:filterTree(store,image.workspace,included,mappings),
    ...(resources?{resourceRoot,resources:filterTree(store,resources,()=>true,mappings)}:{}),native,view,
    workflow,redactions:{count:0,excluded:[]},notes:['Teaching turns replay in selection order on a fresh native session branch.'],
  };
  const id=store.putJson(template);store.reachable(id);
  if(options.ref)store.publish(options.ref,id,expected);
  return {image:id,...workflow};
}

export function legacyTemplate(store:Store,selector:string,options:TemplateOptions={}) {
  return withStoreActivity(store.root,()=>withTrajectory(db=>saveTemplate(store,selector,options,db)));
}
