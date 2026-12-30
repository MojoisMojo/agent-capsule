// Raw Skill folders and marketplace integrations must work when copied alone,
// including on Windows checkouts without symlink support.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {renderRecall} from '../src/skill-recipe.ts';

const check=process.argv.includes('--check');
const lf=(text:string)=>text.replaceAll('\r\n','\n');
const content='<!-- Generated from skills/agent-capsule/recall/README.md by bun scripts/sync-recall.ts -->\n'+lf(renderRecall('~/.capsule/bin/cap'));
for(const folder of ['skills/codex','skills/claude','skills/antigravity',
  'integrations/claude/skills/capsule','integrations/antigravity/skills/cap']){
  const dir=join(import.meta.dir,'..',folder,'recall');
  const path=join(dir,'README.md');
  if(check){
    if(lf(readFileSync(path,'utf8'))!==content)
      throw new Error('Stale Recall guide in '+folder+'. Run bun scripts/sync-recall.ts');
  }else{
    mkdirSync(dir,{recursive:true});
    writeFileSync(path,content);
  }
}
