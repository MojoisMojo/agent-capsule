import {win32} from 'node:path';

export const skillLauncher=(platform=process.platform)=>platform==='win32'?'cap.cmd':'cap';

// Use a relative path even for the runtime. An absolute profile name
// embedded in a UTF-8 batch file is lossy under legacy system code pages.
export function cmdLauncher(command:string,exe:string,cli:string,electron:boolean){
  const quote=(path:string)=>{
    const relative=win32.relative(win32.dirname(command),path);
    const prefix=win32.isAbsolute(relative)?'':'%~dp0';
    return '"'+prefix+relative.replaceAll('%','%%')+'"';
  };
  const invocation=' '+quote(cli)+' %*\r\n';
  return {invocation,launcher:'@echo off\r\nsetlocal DisableDelayedExpansion\r\n'+
    (electron?'set "ELECTRON_RUN_AS_NODE=1"\r\n':'')+quote(exe)+invocation};
}

export function powerShellCommand(path:string){
  return "& '"+path.replaceAll("'","''")+"'";
}

export const windowsHelp=[
  'Agent Capsule · Windows history',
  '  cap setup --skills [--antigravity]   Install conversation history skills',
  '  cap recall                         Select sources and start collection. Default all',
  '  Left/Right in the source picker     Change the web range. F2 while searching',
  '  cap recall --harness all            Native chats plus local ChatGPT and Gemini browser collection',
  '  cap recall --harness codex,chatgpt  Collect only the chosen clients',
  '  cap recall --harness chatgpt,gemini --web-range year  Past 12 months of dated web messages',
  '  cap recall --list-hosts            List SSH aliases without connecting',
  '  cap recall [--local | --host NAME ... | --all-hosts]',
  '  cap recall --local --harness workbuddy,qwenwork,dumate',
  '  cap recall import FILE --harness <office-client>',
  '  cap recall export --harness workbuddy [--profile ID] [-o office.hcapsule]',
  '  cap recall export [--index] [--harness all|client,...] [-o chats.hcapsule]',
  '  cap recall import FILE [--harness chatgpt|gemini] [--on-conflict keep-both]',
  '  cap setup --browser [extension-id|disconnect]  Show or connect the Chrome extension',
  '  cap recall --web                    Receive selected chats from Chrome on this computer',
  '  cap recall agentsview <chatgpt|gemini> <sessions.db>',
  '  cap sessions [-a] [<harness>]       List local sessions without collecting history',
  '  cap history [text] [--json]         Browse local history',
  '  cap history --status [--json]       Check the last local collection',
  'Run cap sessions --help, cap recall --help or cap history --help for options. Other workflows require WSL2.',
].join('\n');
