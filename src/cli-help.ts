import {registeredHarnesses,restorableHarnesses} from './harnesses/catalog.ts';

export const advancedHelp = `Capsule — deterministic session capsules for stateful AI agents

capsule doctor [--store DIR] [--json]
capsule sessions [--json] [--workspace DIR] [--harness ${registeredHarnesses.join('|')}]
capsule recent [--json]
capsule grab NUMBER|PROJECT|FILE.capsule --to HARNESS [--pick ID]
capsule setup [--skills] [--dsh-desktop | --dsh-profile desktop|web] [--pi] [--antigravity] [--json]
capsule pack [NAME] [-o FILE.capsule] [--base IMAGE] [--public] [--deny-terms FILE] [--harness ${registeredHarnesses.join('|')}] [--pick [NUMBER|ID-PREFIX] | --strict-single] [--verify-all | --no-stat-cache] [--store DIR] [--workspace DIR] [--session FILE] [--runtime SOURCE] [--resources DIR] [--ref NAME] [--parent IMAGE] [--view FILE] [--leaf ID] [--workspace-mode full|skeleton|none] [--include PATH ...] [--include-ephemeral] [--strict-symlinks]
capsule open [IMAGE|FILE.capsule] [--here | --in-place | --isolated-state] [--json] [--to ${restorableHarnesses.join('|')}] [--target ${restorableHarnesses.join('|')}] [--into DIR] [--attach PROJECT] [--on-conflict fail|backup|skip-workspace] [--store DIR] [--ref NAME] [--expected SHA|absent] [--target-tools NAMES] [--no-tool-rewrite]
capsule open IMAGE|FILE.capsule --to antigravity --attach PROJECT [--into SIDECAR] [--on-conflict fail|backup]
capsule switch [IMAGE] --to ${restorableHarnesses.join('|')} [--here | --into DIR]
capsule eject [IMAGE] [--isolated-state] [--json] --to ${restorableHarnesses.join('|')} [--into DIR] [--harness ${registeredHarnesses.join('|')}] [--pick [NUMBER|ID-PREFIX] | --strict-single] [--verify-all | --no-stat-cache] [--store DIR] [--target-tools NAMES] [--no-tool-rewrite]
capsule eject IMAGE --store DIR (--to STORE_OR_SSH_URI | --from SSH_URI) --into TARGET_DIR [--target ${restorableHarnesses.join('|')}] [--ref NAME] [--expected SHA|absent] [--target-tools NAMES] [--no-tool-rewrite]
capsule save [NAME] [-o FILE.capsule] [--base IMAGE] [--public] [--deny-terms FILE] [--harness ${registeredHarnesses.join('|')}] [--pick [NUMBER|ID-PREFIX] | --strict-single] [--verify-all | --no-stat-cache] [--include-ephemeral] [--strict-symlinks]
capsule load IMAGE [--to ${restorableHarnesses.join('|')}] [--into DIR] [--dsh-profile desktop|web]
capsule migrate [IMAGE] --to ${restorableHarnesses.join('|')} [--into PROJECT] [--isolated-state]
capsule migrate --harness HARNESS --to HARNESS (--all | --last N) [--workspace PROJECT] [--into EXISTING_PROJECT] [--dry-run] [--json]
capsule migrate --resume MANIFEST [--retry-failed] [--dry-run] [--json]
capsule plan [--workspace DIR] [--resources DIR] [--large-file-bytes N] [--estimate-cas] [--verify-all | --no-stat-cache] [--store DIR] [--include-ephemeral] [--strict-symlinks]
capsule save --harness ${registeredHarnesses.join('|')} [--runtime SOURCE] --session FILE --workspace DIR --store DIR [--resources DIR] [--ref NAME] [--parent IMAGE] [--view FILE] [--leaf ID] [--workspace-mode full|skeleton|none] [--include PATH ...] [--include-ephemeral] [--strict-symlinks]
capsule load IMAGE --store DIR --into DIR [--target ${restorableHarnesses.join('|')}] [--target-tools NAMES] [--no-tool-rewrite]
capsule fork IMAGE [--store DIR] [--ref NAME]
capsule serve [--store DIR] [--host 127.0.0.1] [--port 8787]
capsule push IMAGE [--store DIR] --to HTTP_URL [--ref NAME] [--expected SHA|absent] [--public] [--deny-terms FILE]
capsule pull IMAGE --from HTTP_URL [--store DIR] [--ref NAME] [--expected SHA|absent]
capsule clone IMAGE --from HTTP_URL [--store DIR] --into DIR [--to ${restorableHarnesses.join('|')}] [--target ${restorableHarnesses.join('|')}] [--ref NAME]
capsule bundle create IMAGE [--store DIR] -o FILE.capsule [--base IMAGE] [--public] [--deny-terms FILE]
capsule bundle unbundle FILE.capsule [--store DIR] [--ref NAME] [--expected SHA|absent]
capsule sync [IMAGE] [--store DIR] (--to STORE_OR_SSH_URI | --from SSH_URI) [--ref NAME] [--expected SHA|absent] [--verify-all | --no-stat-cache]
capsule migrate IMAGE --store DIR (--to STORE_OR_SSH_URI | --from SSH_URI) --into TARGET_DIR [--target ${restorableHarnesses.join('|')}] [--isolated-state]
capsule sync --harness ${registeredHarnesses.join('|')} [--runtime SOURCE] --session FILE --workspace DIR --store DIR --to STORE [--resources DIR] [--ref NAME] [--watch] [--interval MS]
capsule migrate --harness ${registeredHarnesses.join('|')} [--runtime SOURCE] --session FILE --workspace DIR --store DIR --to STORE --into DIR [--target ${restorableHarnesses.join('|')}]
capsule distill IMAGE [--store DIR] [--ref NAME] [--workspace-mode skeleton|none|full] [--include PATH ...] [--leaf ID] [--turns 1,3-5] [--max-tool-output-bytes N] [-o FILE.capsule] [--base IMAGE] [--public] [--deny-terms FILE]
capsule load IMAGE [--store DIR] --attach PROJECT [--into SIDECAR] [--to ${restorableHarnesses.join('|')}] [--target ${restorableHarnesses.join('|')}] [--on-conflict fail|backup|skip-workspace]
capsule inspect IMAGE|FILE.capsule|FILE.agb [--store DIR]
capsule diff LEFT RIGHT [--store DIR]
capsule audit-share IMAGE|FILE.capsule|FILE.agb [--store DIR] [--deny-terms FILE]
capsule preflight-external IMAGE [--store DIR] --bindings FILE
capsule store gc [--store DIR] [--prune-incoming] [--dry-run]
capsule rebuild --recovery FILE --sandbox
capsule store fsck [--store DIR]
capsule store unlock NAME [--store DIR] [--force-unknown]

Run cap or capsule to start.
Portable archives use .capsule (CAPSULE1 magic) and seamlessly read legacy .agb (AGB1) bundles.
Registry credentials use CAPSULE_REGISTRY_TOKEN on clients and CAPSULE_REGISTRY_READ_TOKEN / CAPSULE_REGISTRY_WRITE_TOKEN on the server.
Capture, transfer and restore run without model calls.
By default pack/save selects the most recent completed session for the project. Use --pick in a terminal, or --pick NUMBER|ID-PREFIX from cap sessions.
For a pack or eject from inside Codex, Claude or Antigravity, --allow-active-caller-turn seals the previous completed turn.
Select the source with --harness. Its native shell supplies the session ID, or pass --caller-id SESSION_ID.
The default store is under CAPSULE_HOME (usually ~/.agentcapsule/store). Named restores use new private directories.
SOURCE overrides the bundled reader with an upstream source checkout. open/load writes recovery.json with the native resume path.
SSH migrate/eject publishes into the receiving host's own profile. Existing projects keep business files; new projects receive the selected workspace.
For a local Store, migrate/eject requires an explicit path such as ./store or an absolute path. sync also accepts bare Store names.
Use --isolated-state for an independent restore without native client registration. SSH requires an explicit absolute destination project.
`;


export function helpText(command?:string, all=false):string {
  if(all)return advancedHelp;
  const zh=Intl.DateTimeFormat().resolvedOptions().locale.startsWith('zh');
  if(command==='migrate')return [
    'Agent Capsule · migrate','',
    zh?'迁移一条会话：运行 cap，用方向键选择。':'For one conversation, run cap and choose with the arrow keys.','',
    '  cap migrate --harness codex --to pi --all',
    '  cap migrate --harness codex --to claude --last 5',
    '  cap migrate --harness codex --to pi --all --dry-run','',
    zh?'同机默认接到原工程；批量 --into 选择其他已有工程。':'Local migrations use the source project; batch --into selects another existing project.',
    zh?'批量迁移包含历史和技能，业务文件留在原处。':'Batch migration moves history and skills. Business files stay in place.','',
    zh?'单条 --into：已有工程保留业务文件，新工程恢复所选文件。':'Single --into: existing projects keep their files; new projects receive the selected workspace.','',
    '  cap migrate --pick --ref handoff --to ssh://user@host/absolute/store --target pi --into /absolute/project',
    '  cap migrate handoff --from ssh://user@host/absolute/store --target codex --into /absolute/project','',
    zh?'SSH 使用接收机器的客户端配置；已有工程的业务文件会保留。':'SSH uses the receiving client profile; existing project business files are preserved.',
    zh?'--isolated-state 只恢复到独立目录，不登记到客户端。':'--isolated-state restores independently without registering in the client.',
    zh?'结果会给出下一步；批量和 SSH 重试复用已完成的导入。':'Results include the next step. Batch and SSH retries reuse completed imports.',
    '',zh?'脚本调用加 --json；全部参数：cap --help --all':'Use --json for scripts. All options: cap --help --all',
  ].join('\n');
  const examples:Record<string,string[]>={
    setup:['cap setup','cap setup --dsh-profile web','cap doctor --json'],
    sessions:['cap sessions','cap sessions --harness pi'],
    recent:['cap recent','cap grab 1 --to pi'],
    grab:['cap recent','cap grab 1 --to codex'],
    save:['cap save','cap save -o session.capsule'],
    pack:['cap pack -o session.capsule','cap pack checkpoint --pick'],
    load:['cap load session.capsule','cap load https://example.org/session.capsule'],
    open:['cap open session.capsule','cap open https://example.org/session.capsule'],
    eject:['cap eject --to pi --pick','cap eject --to dsh --pick'],
    migrate:['cap migrate --to pi --pick'],
    doctor:['cap doctor','cap doctor --json'],
  };
  if(command && examples[command])return [
    'Agent Capsule · '+command,'',
    ...(zh?['运行 cap，分别筛选客户端、工程和标题，用方向键选择。']:['Run cap, filter by Client, Project and Title, then choose with the arrow keys.']),
    '',...examples[command].map(line=>'  '+line),'',
    zh?'脚本调用加 --json；全部参数：cap --help --all':'Use --json for scripts. All options: cap --help --all',
  ].join('\n');
  if(command)return advancedHelp.split('\n').filter(line=>line.startsWith('capsule '+command+' ')).join('\n') || advancedHelp;
  return zh?[
    'Agent Capsule · 换个客户端，接着做。','',
    '  cap                       搜索会话，用方向键选择目标',
    '  cap setup                 配置已安装的客户端',
    '  cap save                  选择会话，保存为胶囊文件',
    '  cap load 文件或URL        打开一个胶囊',
    '  cap doctor                检查环境','',
    '试一下：',
    '  cap',
    '  cap save',
    '  cap load session.capsule','',
    'Codex / Pi / DSH / Claude：会话迁移',
    'Antigravity：导出；接收为项目上下文挂载','',
    '更多：cap <命令> --help     全部：cap --help --all',
  ].join('\n'):[
    'Agent Capsule · Switch clients. Keep working.','',
    '  cap                       Search conversations and choose a destination',
    '  cap setup                 Connect your installed clients',
    '  cap save                  Choose a conversation to save as a file',
    '  cap load FILE_OR_URL      Open a capsule',
    '  cap doctor                Check your environment','',
    'Try it:',
    '  cap',
    '  cap save',
    '  cap load session.capsule','',
    'Codex / Pi / DSH / Claude: session migration',
    'Antigravity: export; receive as project context','',
    'More: cap <command> --help  All options: cap --help --all',
  ].join('\n');
}
