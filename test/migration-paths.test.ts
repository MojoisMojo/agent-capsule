import {expect,test} from 'bun:test';
import {posix,win32} from 'node:path';
import {pathToFileURL} from 'node:url';
import {relocate,relocateText} from '../src/paths.ts';
import {archiveDirectory,withinArchive} from '../src/migration/paths.ts';
import {usedWorkspacePaths,relocateBuiltinPaths} from '../src/migration/tools/paths.ts';
import {relocateTextChunks} from '../src/stream-sanitizer.ts';
import {rewriteSourceLabels,sourceLabelPath} from '../scripts/build-label.ts';

const drive='R:', windows=win32.join(drive+'\\','项目 A'), unix=posix.join('/','project A');
test('Bun block and line labels map only standalone source comments across drives',()=>{
  const file=win32.join(windows,'project.ts').replaceAll('\\','/');
  const path='../../'+file;
  const untouched=['/* '+path+' */ const x=1; /* local.ts */','/* other.ts */','const s="// '+path+'";'];
  const text=['/* '+path+' */','// '+path,...untouched].join('\r\n');
  expect(rewriteSourceLabels(text,label=>label===file?'pi/project.ts':undefined,'win32')).toBe(
    ['/* pi/project.ts */','// pi/project.ts',...untouched].join('\r\n'));
});
test('Bun source labels keep drive roots when checkout and runtime use different volumes',()=>{
  const file=win32.join(windows,'project.ts');
  for(const path of [file,file.replaceAll('\\','/').toLowerCase()]){
    const label=(path.includes('\\')?'..\\..\\':'../../')+path;
    expect(sourceLabelPath(label,'win32')).toBe(path);
    expect(sourceLabelPath(label,'linux')).toBe(label);
  }
  for(const path of ['../../other/index.ts','../'+drive+'relative.ts',file]){
    expect(sourceLabelPath(path,'win32')).toBe(path);
  }
});

for(const [source,target,from,to] of [[win32,posix,windows,unix],[posix,win32,unix,windows]] as const){
  test('archive paths, structured calls and streaming text from '+source.sep+' to '+target.sep,()=>{
    const mappings:[string,string][]=[[from,to],[source.join(from,'nested'),target.join(to,'other')]];
    const file=source.join(from,'nested','two words','readme.md');
    const result=target.join(to,'other','two words','readme.md');
    const call=relocate({arguments:JSON.stringify({file_path:file})},mappings) as {arguments:string};
    expect(JSON.parse(call.arguments).file_path).toBe(result);
    expect(relocateText(from+'Suffix',mappings)).toBe(from+'Suffix');
    const message='Read '+source.join(from,'src','main.ts')+' now';
    expect(relocateText(message,mappings)).toBe('Read '+target.join(to,'src','main.ts')+' now');
    expect([...relocateTextChunks([...message],mappings)].join('')).toBe('Read '+to.replaceAll('\\','/')+'/src/main.ts now');
    const bindings={sourceCwd:from,pathMappings:mappings};
    const url=pathToFileURL(file,{windows:source===win32}).href;
    const projected=relocateText(url,mappings);
    expect(projected).toBe(pathToFileURL(result,{windows:target===win32}).href);
    for(const path of [file,source.relative(from,file),result,url,projected]){
      expect(relocateBuiltinPaths('pi','read',{path},to,bindings).args.path).toBe(result);
    }
    expect(relocateBuiltinPaths('pi','read',{path:source.join('..','other')},to,bindings).unavailable).toBeDefined();
  });
}

test('Windows spelling and drive boundaries survive a POSIX receiver',()=>{
  const bindings={sourceCwd:windows,sourceHome:drive+'\\',pathMappings:[[windows,unix]] as [string,string][]};
  const path=windows.replaceAll('\\','/').toLowerCase()+'/dir/a';
  expect(relocateText(path,bindings.pathMappings)).toBe(posix.join(unix,'dir','a'));
  expect(relocateBuiltinPaths('pi','read',{path:'~\\项目 A\\src'},unix,bindings).args.path).toBe(posix.join(unix,'src'));
  expect(relocateBuiltinPaths('pi','read',{path:'~\\outside'},unix,bindings).unavailable).toBeDefined();
  expect(withinArchive(windows,'X:'+windows.slice(2))).toBe(false);
  expect(archiveDirectory(drive+'\\')).toBe(false);
  expect(archiveDirectory(windows)).toBe(true);
  const share=win32.join('\\\\server','share','project');
  expect(relocateText(win32.join(share,'dir','file'),[[share,unix]])).toBe(posix.join(unix,'dir','file'));
});

test('repackaging used files follows the source drive and keeps archive spelling',()=>{
  const cwd=win32.join(windows,'src');
  const message={role:'assistant',content:[{type:'toolCall',arguments:JSON.stringify({
    workdir:cwd.toUpperCase(),path:['README.md',win32.join(cwd,'..','file.ts'),win32.join(cwd,'..','..','outside')],
  })}]};
  const files=new Set(['src/Readme.md','file.ts','outside']);
  expect(usedWorkspacePaths(windows,[message],undefined,files)).toEqual(['file.ts','src/Readme.md']);
});
