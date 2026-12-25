import {expect, test} from 'bun:test';
import {commandHelp} from '../src/cli-help.ts';
import {codexId} from '../src/codex-rollout.ts';
import {Store} from '../src/store.ts';
import {restoreCollection} from '../src/desktop-restore.ts';
import {prepareLoad} from '../src/operations/load.ts';
import {collectStore} from '../src/gc.ts';
import {treePaths} from '../src/inspect.ts';
import {auditShare} from '../src/share-audit.ts';
import {spawn, spawnSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {join, resolve} from 'node:path';

const root = resolve(import.meta.dir, '..');
const cli = join(root, 'src/cli.ts');
const quickstart = join(root, 'examples/quickstart/setup.ts');
const timestamp = '2025-01-01T00:00:00.000Z';

interface SessionFixture {
  id: string;
  cwd: string;
  threadSource?: string;
  source?: unknown;
  user?: string;
  assistantOnly?: boolean;
}

function codexRows(options: SessionFixture): string {
  const rows: unknown[] = [{
    type: 'session_meta', timestamp,
    payload: {id: options.id, timestamp, cwd: options.cwd, originator: 'codex_exec', cli_version: '0.135.0',
      source: options.source ?? 'exec', thread_source: options.threadSource ?? 'user'},
  }, {type: 'event_msg', payload: {type: 'task_started'}}];
  if (!options.assistantOnly) {
    const text = options.user ?? 'Review the evidence before editing the conclusion.';
    rows.push({type: 'response_item', payload: {type: 'message', role: 'user', content: [{type: 'input_text', text}]}});
    rows.push({type: 'event_msg', payload: {type: 'user_message', message: text, local_images: []}});
  }
  rows.push({type: 'response_item', payload: {type: 'message', role: 'assistant', content: [{type: 'output_text', text: 'I will check the evidence first.'}]}});
  rows.push({type: 'event_msg', payload: {type: 'task_complete', last_agent_message: 'I will check the evidence first.'}});
  return rows.map(row => JSON.stringify({timestamp, ...(row as object)}) + '\n').join('');
}

function environment(work: string): Record<string, string> {
  const home = join(work, 'home');
  return {
    ...process.env as Record<string, string>,
    HOME: home,
    CAPSULE_HOME: join(home, '.capsule'),
    CODEX_HOME: join(home, '.codex'),
    PI_CODING_AGENT_DIR: join(home, '.pi', 'agent'),
    DSH_HOME: join(home, '.dsh'),
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    TMPDIR: work,
  };
}

function invoke(env: Record<string, string>, cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {cwd, env, encoding: 'utf8'});
}

function output(env: Record<string, string>, cwd: string, ...args: string[]) {
  const child = invoke(env, cwd, ...args);
  if (child.status !== 0) throw new Error(child.stderr || child.stdout);
  return JSON.parse(child.stdout);
}

function fixture(): {work: string; env: Record<string, string>; project: string; state: string; other: string} {
  const work = realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'capsule-cli-')));
  const home = join(work, 'home');
  mkdirSync(home, {recursive: true});
  const env = environment(work);
  const setup = spawnSync(process.execPath, [quickstart, work], {env, encoding: 'utf8'});
  if (setup.status !== 0) throw new Error(setup.stderr);
  const project = join(work, 'project');
  const state = join(home, '.codex', 'sessions', '2025', '01', '01');
  mkdirSync(state, {recursive: true});
  const other = join(work, 'other-project');
  mkdirSync(other, {recursive: true});
  return {work, env, project, state, other};
}

function writeSession(state: string, name: string, rows: string, ageMs: number): string {
  const path = join(state, name);
  writeFileSync(path, rows);
  const when = new Date(Date.now() - ageMs);
  utimesSync(path, when, when);
  return path;
}

test('sessions keeps blocked conversations visible without shifting a later selection',()=>{
  const f=fixture();
  try{
    const ready=writeSession(f.state,'rollout-valid.jsonl',codexRows({
      id:'11111111-1111-4111-8111-111111111111',cwd:f.project,user:'Ready session',
    }),5000);
    const id='33333333-3333-4333-8333-333333333333';
    const broken=codexRows({id,cwd:f.project,user:'Incomplete session'});
    writeSession(f.state,'rollout-broken.jsonl',broken+'{invalid\n',1000);
    const list=output(f.env,f.project,'sessions','--json');
    expect(list.sessions.map((s:{status:string})=>s.status)).toEqual(['skipped','ready']);
    expect(list.sessions[0]).toMatchObject({id,index:1,skipped:'malformed JSON record'});
    expect(invoke(f.env,f.project,'sessions').stdout).toContain('skipped (malformed JSON record)');
    expect(invoke(f.env,f.project,'save','1','-t','blocked').status).toBe(1);
    expect(invoke(f.env,f.project,'save',id,'-t','blocked').stderr).toContain('malformed JSON record');
    expect(output(f.env,f.project,'save','2','-t','valid','--workspace','none','--json').source.session).toBe(ready);
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('session prefixes distinguish scanned IDs before filtering and pagination',()=>{
  const f=fixture();
  try{
    const add=(prefix:string,user:string,age:number,extra:Partial<SessionFixture>={})=>{
      const id=prefix+'-aaaa-4bbb-8ccc-dddddddddddd';
      const path=writeSession(f.state,'rollout-'+prefix+'.jsonl',codexRows({id,user,cwd:f.project,...extra}),age);
      return {id,path};
    };
    const first=add('abcdef10','First visible',1000);
    add('abcdef21','Second visible',2000);
    add('abcdef11','Helper',3000,{threadSource:'subagent'});
    add('facedbad','Unrelated',4000);
    const numeric=add('12345678','Digits',5000);
    const run=(...args:string[])=>invoke(f.env,f.project,'sessions',...args).stdout.trimEnd().split('\n');
    const [header,...lines]=run();
    expect(lines.map(line=>line.split(/\s+/)[1])).toEqual(['abcdef10','abcdef2','facedb','12345678-']);
    expect(lines.every(line=>line.indexOf('codex')===header.indexOf('HARNESS'))).toBe(true);
    expect(output(f.env,f.project,'save','12345678-','--json').source.session).toBe(numeric.path);
    expect(run('-n','1')[1]).toContain('abcdef10 ');
    expect(run('--grep','First visible')[1]).toContain('abcdef10 ');
    expect(output(f.env,f.project,'sessions','--json').sessions[0].id).toBe(first.id);
    expect(invoke(f.env,f.project,'save','abcdef','-t','bad').stderr).toContain('Ambiguous session ID prefix');
    expect(output(f.env,f.project,'save','abcdef10','-t','ok','--workspace','none','--json').source.session).toBe(first.path);
    expect(output(f.env,f.project,'save','12345678-','-t','digits','--workspace','none','--json').source.session).toBe(numeric.path);
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('sessions defaults to current-project main sessions and filters helper or empty conversations', () => {
  const f = fixture();
  try {
    const main = writeSession(f.state, 'rollout-main.jsonl', codexRows({id: '11111111-1111-1111-1111-111111111111', cwd: f.project, user: 'Main evidence review'}), 0);
    writeSession(f.state, 'rollout-subagent.jsonl', codexRows({
      id: '22222222-2222-2222-2222-222222222222', cwd: f.project, threadSource: 'subagent',
      source: {subagent: {thread_spawn: {parent_thread_id: '11111111', depth: 1}}}, user: 'Subagent work',
    }), 1000);
    writeSession(f.state, 'rollout-guardian.jsonl', codexRows({
      id: '33333333-3333-3333-3333-333333333333', cwd: f.project, threadSource: 'guardian_review',
      source: {subagent: {other: 'guardian'}}, user: 'Guardian review',
    }), 2000);
    writeSession(f.state, 'rollout-empty.jsonl', codexRows({
      id: '44444444-4444-4444-4444-444444444444', cwd: f.project, assistantOnly: true,
    }), 3000);
    writeSession(f.state, 'rollout-other.jsonl', codexRows({id: '55555555-5555-5555-5555-555555555555', cwd: f.other, user: 'Other project cleanup'}), 4000);

    const listed = output(f.env, f.project, 'sessions', '--json');
    expect(listed.total).toBe(1);
    expect(listed.sessions).toHaveLength(1);
    expect(listed.sessions[0]).toMatchObject({id: '11111111-1111-1111-1111-111111111111', status: 'ready', index: 1});
    expect(listed.sessions[0].session).toBe(main);

    const all = output(f.env, f.project, 'sessions', '-a', '--json');
    expect(all.all).toBe(true);
    expect(all.total).toBe(2);
    expect(all.sessions.map((row: {id: string}) => row.id)).toEqual([
      '11111111-1111-1111-1111-111111111111',
      '55555555-5555-5555-5555-555555555555',
    ]);

    const grepped = output(f.env, f.project, 'sessions', '-a', '--grep', 'cleanup', '--json');
    expect(grepped.total).toBe(1);
    expect(grepped.sessions[0].id).toBe('55555555-5555-5555-5555-555555555555');

    const byWorkspace = output(f.env, f.project, 'sessions', '--dir', f.other, '--json');
    expect(byWorkspace.total).toBe(1);
    expect(byWorkspace.sessions[0].id).toBe('55555555-5555-5555-5555-555555555555');
    const twoWorkspaces = output(f.env, f.project, 'sessions', '--dir', f.project, '--dir', f.other, '--json');
    expect(twoWorkspaces.total).toBe(2);
    expect(twoWorkspaces.workspaces).toEqual([f.project, f.other]);
    expect(invoke(f.env, f.project, 'sessions', '-a', '--dir', f.other).status).toBe(1);

    const text = invoke(f.env, f.project, 'sessions');
    expect(text.status).toBe(0);
    expect(text.stdout.split('\n')[0]).toContain('ID');
    expect(text.stdout).toContain('1   111111');
    expect(text.stdout).toContain('codex');
    expect(text.stdout).toContain('Main evidence review');
    expect(text.stdout).not.toContain('Guardian review');

    const limited = output(f.env, f.project, 'sessions', '-a', '-n', '1', '--json');
    expect(limited.limit).toBe(1);
    expect(limited.sessions).toHaveLength(1);
    expect(limited.total).toBe(2);

    const internal = output(f.env, f.project, 'sessions', '--include-internal', '--json');
    expect(internal.total).toBe(4);
    expect(internal.includeInternal).toBe(true);

    const explicitCurrent = output(f.env, f.project, 'sessions', '--dir', f.project, '--json');
    expect(explicitCurrent.total).toBe(1);
  } finally { rmSync(f.work, {recursive: true, force: true}); }
}, 30_000);

test('sessions matches workspace and worktree roots without recursing into their subdirectories', () => {
  const f = fixture();
  try {
    const linked = join(f.project, 'linked-checkout');
    const child = join(f.project, 'package');
    const nested = join(child, 'src');
    const linkedChild = join(linked, 'package');
    const independent = join(f.project, 'independent');
    const git = (cwd: string, ...args: string[]) => {
      const result = spawnSync('git', ['-C', cwd, ...args], {env: f.env, encoding: 'utf8'});
      expect(result.status, result.stderr).toBe(0);
    };
    git(f.project, 'init');
    git(f.project, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org',
      'commit', '--no-gpg-sign', '--allow-empty', '-m', 'base');
    git(f.project, 'worktree', 'add', '--detach', linked);
    for (const path of [nested, linkedChild, independent]) mkdirSync(path, {recursive: true});
    git(independent, 'init');
    const locations = [f.project, linked, child, nested, linkedChild, independent, f.other];
    for (const [index, cwd] of locations.entries())
      writeSession(f.state, 'rollout-scope-' + index + '.jsonl', codexRows({
        id: codexId('scope-' + index), cwd, user: 'Synthetic scope conversation',
      }), index * 1000);

    for (const entry of [cli, join(root, 'lib/cli.js')]) {
      const list = (cwd: string, ...args: string[]) => {
        const result = spawnSync(process.execPath, [entry, 'sessions', '--harness', 'codex', '--json', ...args],
          {cwd, env: f.env, encoding: 'utf8'});
        expect(result.status, result.stderr).toBe(0);
        return JSON.parse(result.stdout).sessions.map((row: {workspace: string}) => row.workspace);
      };
      expect(list(f.project)).toEqual([f.project, linked]);
      expect(list(linked)).toEqual([f.project, linked]);
      expect(list(child)).toEqual([f.project, linked]);
      expect(list(f.project, '--include-internal')).toEqual([f.project, linked]);
      expect(list(f.project, '--dir', child)).toEqual([child]);
      expect(list(f.project, '--dir', linkedChild)).toEqual([linkedChild]);
      expect(list(f.project, '--all')).toEqual(locations);
    }
  } finally { rmSync(f.work, {recursive: true, force: true}); }
}, 30_000);

test('import without --ref lists the image, suffixes collisions and protects existing refs', () => {
  const work = realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'capsule-import-')));
  try {
    const env = environment(work);
    const sample = join(root, 'docs', 'samples', 'tdd-bug-hunter.capsule');
    const other = join(root, 'docs', 'samples', 'safe-refactor-architect.capsule');
    const run = (...args: string[]) => output(env, work, ...args, '--store', join(work, 'store'), '--json');
    const original = run('import', other, '--ref', 'tdd-bug-hunter');
    const imported = run('import', sample);
    expect(imported.ref).toBe('tdd-bug-hunter-2');
    expect(run('import', '-i', sample).ref).toBe('tdd-bug-hunter-3');
    const images = run('images').images;
    expect(images).toHaveLength(3);
    expect(images).toContainEqual(expect.objectContaining({name: 'tdd-bug-hunter', image: original.image}));
    expect(images).toContainEqual(expect.objectContaining({name: imported.ref, image: imported.image}));
    expect(run('import', other).ref).toBe('safe-refactor-architect');
    expect(run('images').images).toHaveLength(4);
    const byDigest = join(work, imported.image + '.capsule');
    copyFileSync(sample, byDigest);
    const fallback = run('import', byDigest);
    expect(fallback.ref).toBe('import-' + imported.image.slice(0, 12));
    expect(run('images').images).toContainEqual(expect.objectContaining({name: fallback.ref, image: imported.image}));
  } finally { rmSync(work, {recursive: true, force: true}); }
}, 30_000);

test('save, images, export, import and load form the documented handoff loop', () => {
  const f = fixture();
  try {
    const source = writeSession(f.state, 'rollout-main.jsonl', codexRows({id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', cwd: f.project}), 0);
    const before = readFileSync(source);
    expect(invoke(f.env, f.project, 'sessions').status).toBe(0);

    const savedImage = output(f.env, f.project, 'save', '1', '-t', 'feature', '--json');
    expect(savedImage.name).toBe('feature');
    expect(savedImage.image).toMatch(/^[a-f0-9]{64}$/);
    expect(readFileSync(source)).toEqual(before);

    const images = output(f.env, f.project, 'images', '--json');
    expect(images.images).toHaveLength(1);
    expect(images.images[0]).toMatchObject({name: 'feature', image: savedImage.image, harness: 'codex'});
    expect(images.images[0].size).toBeGreaterThan(0);

    const archive = join(f.work, 'feature.capsule');
    const exported = output(f.env, f.project, 'export', 'feature', '-o', archive, '--json');
    expect(exported.archive).toBe(archive);
    expect(existsSync(archive)).toBe(true);
    expect(statSync(archive).size).toBeGreaterThan(0);

    const imported = output(f.env, f.project, 'import', archive, '--ref', 'imported', '--json');
    expect(imported.image).toBe(savedImage.image);
    const importedOption = output(f.env, f.project, 'import', '-i', archive, '--ref', 'imported-option', '--json');
    expect(importedOption.image).toBe(savedImage.image);
    expect(output(f.env, f.project, 'images', '--json').images.map((row: {name: string}) => row.name).sort())
      .toEqual(['feature', 'imported', 'imported-option']);

    const opened = output(f.env, f.project, 'load', 'imported', '--to', 'codex', '--json');
    expect(opened.harness).toBe('codex');
    expect(opened.workspace).toBe(f.project);
    expect(existsSync(opened.session)).toBe(true);
    // load also accepts a .capsule file directly by importing it first.
    const openedArchive = output(f.env, f.project, 'load', archive, '--to', 'codex', '--json');
    expect(openedArchive.harness).toBe('codex');
    expect(existsSync(openedArchive.session)).toBe(true);
    // A stored digest resolves as an image, not as a same-named file path.
    const openedDigest = output(f.env, f.project, 'load', savedImage.image, '--to', 'codex', '--json');
    expect(openedDigest.harness).toBe('codex');
    expect(readFileSync(source)).toEqual(before);
  } finally { rmSync(f.work, {recursive: true, force: true}); }
}, 30_000);

test('move and mv capture a live session and restore it directly in another client', () => {
  const f = fixture();
  try {
    writeSession(f.state, 'rollout-main.jsonl', codexRows({id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', cwd: f.project}), 0);
    expect(invoke(f.env, f.project, 'sessions').status).toBe(0);
    const moved = output(f.env, f.project, 'move', '1', '--to', 'pi', '--json');
    expect(moved.restored.harness).toBe('pi');
    expect(moved.restored.workspace).toBe(f.project);
    expect(existsSync(moved.restored.session)).toBe(true);
    expect(invoke(f.env, f.project, 'sessions').status).toBe(0);
    const again = output(f.env, f.project, 'mv', '1', '--to', 'claude', '--json');
    expect(again.restored.harness).toBe('claude');
    expect(existsSync(again.restored.session)).toBe(true);
    expect(invoke(f.env, f.project, 'move', '1', '--to', 'codx').status).toBe(1);
  } finally { rmSync(f.work, {recursive: true, force: true}); }
}, 30_000);

test('push and pull route local directories and HTTP registries to the same image', async () => {
  const f = fixture();
  let server: ReturnType<typeof spawn> | undefined;
  try {
    writeSession(f.state, 'rollout-main.jsonl', codexRows({id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', cwd: f.project}), 0);
    expect(invoke(f.env, f.project, 'sessions').status).toBe(0);
    const savedImage = output(f.env, f.project, 'save', '1', '-t', 'feature', '--json');

    const peer = join(f.work, 'peer-store');
    expect(invoke(f.env, f.project, 'push', 'feature', '--to', 'peer-typo').status).toBe(1);
    expect(existsSync(join(f.project, 'peer-typo'))).toBe(false);
    const pushed = output(f.env, f.project, 'push', 'feature', '--to', peer, '--json');
    expect(pushed.image).toBe(savedImage.image);
    expect(output(f.env, f.project, 'images', '--store', peer, '--json').images[0]).toMatchObject({name: 'feature', image: savedImage.image});

    const pulled = output(f.env, f.project, 'pull', 'feature', '--from', peer, '--ref', 'from-path', '--json');
    expect(pulled.image).toBe(savedImage.image);
    expect(output(f.env, f.project, 'images', '--json').images.map((row: {name: string}) => row.name)).toContain('from-path');

    let resolveUrl!: (url: string) => void;
    const urlReady = new Promise<string>(resolve => { resolveUrl = resolve; });
    const serverEnv = {...f.env, CAPSULE_REGISTRY_WRITE_TOKEN: 'test-write'};
    const clientEnv = {...f.env, CAPSULE_REGISTRY_TOKEN: 'test-write'};
    server = spawn(process.execPath, [cli, 'serve', '--port', '0'], {cwd: f.project, env: serverEnv, stdio: ['ignore', 'pipe', 'pipe']});
    let buffer = '';
    server.stdout!.on('data', chunk => {
      buffer += chunk.toString();
      const line = buffer.split('\n')[0];
      if (line.trim()) {
        try { resolveUrl(JSON.parse(line).url); } catch {}
      }
    });
    const url = await urlReady;
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const remote = output(clientEnv, f.project, 'push', 'feature', '--to', url, '--json');
    expect(remote.image).toBe(savedImage.image);
    const fromHttp = output(clientEnv, f.project, 'pull', 'feature', '--from', url, '--ref', 'from-http', '--json');
    expect(fromHttp.image).toBe(savedImage.image);
    expect(output(f.env, f.project, 'images', '--json').images.map((row: {name: string}) => row.name)).toContain('from-http');
  } finally {
    server?.kill('SIGTERM');
    rmSync(f.work, {recursive: true, force: true});
  }
}, 30_000);

test('help examples run against the same session, archive and local store', () => {
  const f = fixture();
  f.env.CAPSULE_STORE = join(f.work, 'library');
  try {
    writeSession(f.state, 'rollout-demo.jsonl', codexRows({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cwd: f.project,
    }), 0);
    const examples = (command: string) => {
      const help = invoke(f.env, f.project, command, '--help');
      expect(help.status, command).toBe(0);
      const block = help.stdout.split(/^Examples(?: \(after .+\))?:\n/m)[1]?.split('\n\n')[0] ?? '';
      expect(block, command).toContain('  cap ');
      return block.trim().split('\n').map(line => line.trim());
    };
    const run = (line: string) => {
      const [cap, ...args] = line.split(' ');
      expect(cap).toBe('cap');
      const result = invoke(f.env, f.project, ...args);
      expect(result.status, line + '\n' + result.stderr).toBe(0);
    };
    run(examples('sessions')[0]);
    for (const example of examples('save')) run(example);
    for (const command of ['export', 'import', 'push', 'pull', 'load', 'move', 'inspect', 'fork', 'diff', 'plan', 'store']) {
      for (const example of examples(command)) run(example);
    }
    expect(existsSync(join(f.project, 'review', 'AGENTS.md'))).toBe(true);
  } finally { rmSync(f.work, {recursive: true, force: true}); }
}, 30_000);

test('version queries print only the package version and leave only diagnostic logs', () => {
  const f = fixture();
  try {
    const {version} = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    for (const flag of ['--version', '-v', 'version']) {
      const result = invoke(f.env, f.project, flag);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toBe(version + '\n');
      expect(result.stderr).toBe('');
    }
    expect(output(f.env, f.project, '--version', '--json')).toEqual({version});
    expect(invoke(f.env, f.project, 'setup', '--version').status).toBe(1);
    expect(readdirSync(f.env.CAPSULE_HOME)).toEqual(['logs']);
  } finally { rmSync(f.work, {recursive: true, force: true}); }
});

test('short help works on aliases, and option validation happens before any operation',()=>{
  const f=fixture();
  try{
    const call=(...args:string[])=>invoke(f.env,f.project,...args);
    expect(call('-h').stdout).toBe(call('--help').stdout);
    expect(call('mv','-h').stdout).toBe(call('move','--help').stdout);
    for(const args of [['save','-v'],['images','--to=pi'],['sessions','-o','test'],['store','fsck','--dry-run']]){
      const result=call(...args,'--json');
      expect(result.status,args.join(' ')).toBe(1);
      expect(result.stdout).toBe('');
      expect(JSON.parse(result.stderr).error).toContain('Unknown option');
    }
    expect(readdirSync(f.env.CAPSULE_HOME)).toEqual(['logs']);
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('command help separates common choices from advanced options and keeps the mv shortcut', () => {
  const f = fixture();
  try {
    const help = (command: string, ...options: string[]) => {
      const child = invoke(f.env, f.project, command, '--help', ...options);
      expect(child.status, command).toBe(0);
      return child.stdout;
    };
    const save = help('save');
    expect(save).toContain('git (save default in repos)');
    expect(save).toContain('--share');
    expect(save).toContain('none');
    expect(save).toContain('cap save --help --all');
    expect(save).not.toMatch(/--verify-all|CAPSULE_STORE/);
    const full = help('save', '--all');
    expect(full).toContain('--verify-all');
    expect(full).toContain('CAPSULE_STORE');
    expect(full).not.toContain('More:');
    expect(help('mv')).toBe(help('move'));
    expect(help('sessions', '--all')).toContain('--include-internal');
    expect(help('sessions')).not.toContain('--include-internal');
    expect(help('move')).toContain('history only');
    expect(save).toContain('--from <image>');
    expect(save).toContain('--turns');
    expect(help('plan', '--all')).toContain('--large-file-bytes');
    expect(help('load')).toContain('after cap save -t fix-login -o fix-login.capsule');
    expect(help('load', '--all')).toContain('skip-workspace');
    expect(help('push', '--all')).toContain('HTTP registry');
  } finally { rmSync(f.work, {recursive: true, force: true}); }
}, 30_000);

test('command help fits common terminal sizes and keeps commands copyable', () => {
  const commands = [
    'version', 'setup', 'sessions', 'images', 'save', 'load', 'export', 'import', 'move', 'push', 'pull', 'serve',
    'inspect', 'diff', 'audit', 'fork', 'doctor', 'plan', 'rebuild', 'store',
    'sync', 'grab', 'clone', 'migrate',
  ];
  for (const command of commands) {
    const brief = commandHelp(command);
    expect(brief, command).toStartWith('cap ' + command + ' ');
    expect(brief.trimEnd().split('\n').length, command).toBeLessThanOrEqual(24);
    const full = commandHelp(command, true);
    expect(full, command).not.toMatch(/example\.com|\x1b|[ \t]+$/m);
    for (const width of [60, 80, 100, 140]) {
      for (const all of [false, true]) {
        const lines = commandHelp(command, all, width).trimEnd().split('\n');
        expect(lines.filter(line => line.length > width), command).toEqual([]);
      }
    }
    const examples = (page: string) => page.split(/^Examples(?: \(after .+\))?:\n/m)[1]?.split('\n\n')[0];
    expect(examples(commandHelp(command, true, 40)), command).toBe(examples(full));
  }
  const rows = commandHelp('save').split('\n').filter(line => /^  (-|1\||name )/.test(line));
  const starts = rows.map(row => row.match(/^  \S.*? {2,}/)?.[0].length);
  expect(starts.length).toBeGreaterThan(5);
  expect(new Set(starts).size).toBe(1);
  expect(commandHelp('save', true, 60)).toContain('--paths <mode>');
  expect(commandHelp('save', false, 140)).toMatch(/^  1\|id .+latest ready session\.$/m);
  expect(commandHelp('save', false, 40)).toContain('--workspace <mode>\n    git');
});

test('three help layers stay concise, grouped and command-specific', () => {
  const f = fixture();
  try {
    const setup = output(f.env, f.project, 'setup', '--json');
    expect(setup).toHaveProperty('hosts');
    const main = spawnSync(process.execPath, [cli, '--help'], {cwd: f.project, env: f.env, encoding: 'utf8'});
    expect(main.status).toBe(0);
    const starts=main.stdout.split('\n').filter(line=>/^  (?!cap )\S/.test(line))
      .map(line=>line.match(/^  .+? {2,}/)?.[0].length);
    expect(starts.length).toBeGreaterThan(10);
    expect(new Set(starts).size).toBe(1);
    expect(main.stdout).not.toMatch(/\x1b|[ \t]+$/m);
    expect(main.stdout.split('\n').length).toBeLessThanOrEqual(35);
    expect(main.stdout).toContain('Core workflow:');
    expect(main.stdout).toContain('Remote & transfer:');
    expect(main.stdout).not.toMatch(/\bstore\b/i);
    expect(main.stdout.match(/^  cap /gm)).toHaveLength(6);
    expect(main.stdout).toContain('Run "cap --help --all" for inspect, share, and maintenance commands.');

    const all = spawnSync(process.execPath, [cli, '--help', '--all'], {cwd: f.project, env: f.env, encoding: 'utf8'});
    expect(all.status).toBe(0);
    expect(all.stdout).toContain('-v, --version [--json]');
    for (const group of ['Core workflow:', 'Remote & transfer:', 'Inspect & share:', 'Maintenance & diagnostics:']) {
      expect(all.stdout).toContain(group);
    }

    for (const command of ['setup','sessions','images','save','load','export','import','move','push','pull','serve']) {
      const help = spawnSync(process.execPath, [cli, command, '--help'], {cwd: f.project, env: f.env, encoding: 'utf8'});
      expect(help.status, command).toBe(0);
      expect(help.stdout).toContain('Usage:');
      expect(help.stdout).toContain('Options:');
    }
  } finally { rmSync(f.work, {recursive: true, force: true}); }
}, 30_000);

test('move to an existing project preserves its business files and rejects protected directories',()=>{
  const f=fixture();
  try{
    writeSession(f.state,'rollout-main.jsonl',codexRows({id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',cwd:f.project}),0);
    const notes=join(f.other,'AGENTS.md');
    writeFileSync(notes,'Destination rules');
    const moved=output(f.env,f.project,'move','--to','pi','--into',f.other,'--json');
    expect(moved.restored.workspace).toBe(f.other);
    expect(moved.restored.workspaceScope).toBe('history-only');
    expect(readFileSync(notes,'utf8')).toBe('Destination rules');
    expect(invoke(f.env,f.project,'move','--to','pi','--into',f.env.CODEX_HOME).status).toBe(1);
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('numbered picks across CLI commands honor the last filtered list and its generation',()=>{
  const f=fixture();
  try{
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    const fail=(...args:string[])=>{const result=invoke(f.env,f.project,...args);expect(result.status,args.join(' ')).toBe(1);return result.stderr;};
    const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const rows=codexRows({id,cwd:f.project,user:'Selected example'});
    const selected=writeSession(f.state,'rollout-older.jsonl',rows,5000);
    writeSession(f.state,'rollout-newer.jsonl',codexRows({id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',cwd:f.project}),0);
    fail('save','--pick','1');
    expect(run('sessions','--grep','Selected example').sessions).toHaveLength(1);
    expect(run('save','-t','first','--pick=1').source.session).toBe(selected);
    expect(run('save','-t','first','--pick',id.slice(0,9)).source.session).toBe(selected);
    expect(run('save','-t','second','--pick','1').source.session).toBe(selected);
    for(const args of [['mv','1'],['move','--pick','1'],
      ['migrate','--pick','1'],['grab',f.project,'--pick','1']]){
      const result=run(...args,'--to','pi');
      expect(readFileSync(result.restored.session,'utf8')).toContain('Selected example');
    }
    fail('save','--strict-single','-t','ambiguous');
    fail('save','1','-t','wrong','--pick',id);
    fail('save','1','-t','wrong','--session',selected,'--harness','codex');
    fail('save','--pick','1','--pick','2');
    fail('save','--pick','2');
    fail('save','1','-t','wrong','--harness','pi');
    fail('move','1','--dir',f.other,'--to','pi');
    fail('grab',f.other,'--pick','1','--to','pi');
    fail('move','--image','first','--to','pi','--pick','1');
    fail('sync','first','--to',f.other,'--pick','1');
    writeFileSync(selected,rows.replace('Selected example','Changed example'));
    expect(fail('move','--pick','1','--to','pi')).toContain('Session changed');
    expect(fail('save','1','-t','wrong')).toContain('Session changed');
    expect(run('images').images.map((row:{name:string})=>row.name).sort()).toEqual(['first','second']);
  }finally{rmSync(f.work,{recursive:true,force:true});}
},30000);

test('live handoffs skip ordinary files in place, protect existing checkouts and populate new ones',()=>{
  const f=fixture();
  try{
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    const original=codexRows({id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project});
    const path=writeSession(f.state,'rollout-live.jsonl',original,0);
    const file='ordinary.txt';
    writeFileSync(join(f.project,file),'Source files');
    writeFileSync(join(f.other,file),'Destination files');
    symlinkSync(f.other,join(f.project,'external'));
    run('sessions');
    const store=new Store(join(f.env.CAPSULE_HOME,'store'));
    const control=invoke(f.env,f.project,'save','1','-t','strict','-w','all','--strict-symlinks');
    expect(control.stderr).toContain('External symbolic link');
    let first:string|undefined;
    for(const args of [['move','1'],['mv','1','--into',f.project],['migrate','--pick','1']]){
      const moved=run(...args,'--to','pi','--strict-symlinks');
      expect(moved.restored).toMatchObject({workspace:f.project,workspaceMode:'none',workspaceScope:'history-only'});
      expect(moved.resume).toContain('--session');
      expect(moved.restored).not.toHaveProperty('resume');
      first??=moved.image;
      expect(moved.image).toBe(first);
      const image=store.image(moved.image);
      expect(image.git).toBeUndefined();
      expect(store.json(image.workspace)).toEqual({kind:'tree',entries:[]});
      expect(image.resources).toBeDefined();
      writeFileSync(join(f.project,file),'Unrelated edits');
    }
    const existing=run('move','1','--to','pi','--into',f.other);
    expect(existing.restored).toMatchObject({workspace:f.other,workspaceMode:'none',workspaceScope:'history-only'});
    expect(readFileSync(join(f.other,file),'utf8')).toBe('Destination files');
    for(const mode of ['all','used']){
      expect(invoke(f.env,f.project,'move','1','--to','pi','--into',f.other,'--workspace',mode).status).toBe(1);
    }
    const fresh=join(f.work,'fresh');
    const full=run('move','1','--to','pi','--into',fresh);
    expect(full.restored).toMatchObject({workspace:fresh,workspaceMode:'full',workspaceScope:'workspace'});
    expect(readFileSync(join(fresh,file),'utf8')).toBe('Unrelated edits');
    const partial=join(f.work,'partial');
    const subset=run('mv','1','--to','pi','--into',partial,'--workspace','used','--include',file);
    expect(subset.restored.workspaceMode).toBe('used');
    expect(readFileSync(join(partial,file),'utf8')).toBe('Unrelated edits');
    expect(existsSync(join(partial,'mentor-private.txt'))).toBe(false);
    const empty=join(f.work,'history');
    run('move','1','--to','pi','--into',empty,'--workspace','none');
    expect(existsSync(join(empty,file))).toBe(false);
    expect(readFileSync(path,'utf8')).toBe(original);
    expect(run('images').images).toHaveLength(0);
  }finally{rmSync(f.work,{recursive:true,force:true});}
},30000);

test('retired commands cannot capture, restore or create a store',()=>{
  const f=fixture();
  try{
    for(const args of [['commit','1','demo'],['open','demo'],['switch','--to','pi'],['pack','demo'],
      ['eject','--to','pi'],['recent'],['bundle','create','demo'],['bundle','unbundle','demo.capsule'],
      ['distill','demo'],['audit-share','demo'],['share','demo']]){
      const result=invoke(f.env,f.project,...args,'--json');
      expect(result.status,args.join(' ')).toBe(1);
      expect(JSON.parse(result.stderr).error).toContain('Unknown command '+args[0]);
      expect(commandHelp(args[0])).toStartWith('No help is available');
    }
    expect(readdirSync(f.env.CAPSULE_HOME)).toEqual(['logs']);
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('sessions, save, export, import and move use the selected or named source',()=>{
  const f=fixture();
  try{
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const selected=writeSession(f.state,'rollout-saved.jsonl',codexRows({id,cwd:f.project}),5000);
    const other=writeSession(f.state,'rollout-other.jsonl',codexRows({
      id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',cwd:f.other,user:'Other project example',
    }),0);
    const recent=run('sessions','-a','-n','12');
    expect(recent.sessions[0]).toMatchObject({session:other,index:1});
    expect(run('save','1','-t','other').source.session).toBe(other);
    expect(run('sessions','--dir',f.project).sessions[0].session).toBe(selected);
    const file=join(f.work,'work.capsule');
    const saved=run('save','1','-t','work','-o',file);
    expect(saved.bundle.image).toBe(saved.image);
    expect(run('load','work','--to','pi').image).toBe(saved.image);
    const moved=run('move','--image','work','--to','pi');
    expect(moved.image).toBe(saved.image);
    expect(moved.restored.workspace).toBe(f.project);
    expect(invoke(f.env,f.project,'move','1','--image','work','--to','pi').status).toBe(1);
    const archive=join(f.work,'export.capsule');
    const exported=output(f.env,f.other,'export','work','-o',archive,'--json');
    expect(readFileSync(archive)).toEqual(readFileSync(file));
    expect(exported).toMatchObject({image:saved.image,ref:'work',archive});
    expect(exported.source).toBeUndefined();
    expect(run('import',archive,'--ref','copy').image).toBe(saved.image);
    expect(run('export','copy','-o',join(f.work,'copy.capsule')).image).toBe(saved.image);
  }finally{rmSync(f.work,{recursive:true,force:true});}
},30000);

test('sync watch follows only explicit saves to its tag across a list refresh',async()=>{
  const f=fixture();
  try{
    const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const chosen=writeSession(f.state,'rollout-watched.jsonl',codexRows({id,cwd:f.project,user:'Original conversation'}),1000);
    writeSession(f.state,'rollout-unrelated.jsonl',codexRows({
      id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',cwd:f.project,user:'Unrelated conversation',
    }),0);
    const list=(grep:string)=>output(f.env,f.project,'sessions','--grep',grep,'--json').sessions[0].session;
    expect(list('Original')).toBe(chosen);
    const peer=new Store(join(f.work,'peer'));
    const save=()=>output(f.env,f.project,'save',id,'-t','watched','--json');
    expect(invoke(f.env,f.project,'sync','--pick','1','--to',peer.root).status).toBe(1);
    save();
    const child=spawn(process.execPath,[cli,'sync','watched','--watch','--interval','150','--to',peer.root,'--json'],
      {env:f.env,cwd:f.project,stdio:['ignore','pipe','pipe']});
    const closed=once(child,'close');
    const timeout=setTimeout(()=>child.kill('SIGKILL'),10000);
    const lines=createInterface({input:child.stdout});
    const received:string[]=[];
    try{
      for await(const line of lines){
        const image=peer.image(JSON.parse(line).image);
        received.push(image.native.map(part=>peer.get(part).toString()).join(''));
        if(received.length===2)break;
        expect(list('Unrelated')).not.toBe(chosen);
        writeFileSync(chosen,codexRows({id,cwd:f.project,user:'Updated conversation'}));
        save();
      }
      expect(received).toHaveLength(2);
      expect(received[0]).toContain('Original conversation');
      expect(received[1]).toContain('Updated conversation');
      expect(received[1]).not.toContain('Unrelated conversation');
    }finally{
      child.kill('SIGTERM');await closed;clearTimeout(timeout);
    }
  }finally{rmSync(f.work,{recursive:true,force:true});}
},15000);

test('short capture, archive, receiver and local deletion commands share the same ref namespace',()=>{
  const f=fixture();
  try{
    writeSession(f.state,'rollout-demo.jsonl',codexRows({id:'abcdefaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project}),0);
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    const fail=(...args:string[])=>expect(invoke(f.env,f.project,...args).status,args.join(' ')).toBe(1);
    for(const args of [['--to','dsh'],['--all'],['--store','x'],['--version','--store','x'],['mv','1','pi','--host','peer']])fail(...args);
    for(const harness of ['ag','deepseek-harness','claude-code'])expect(run('sessions','-a',harness).sessions).toEqual([]);
    expect(run('sessions','codex').sessions).toHaveLength(1);
    const auto=run('save','-n','1','-w','none');
    expect(auto.name).toMatch(/^project-\d{4}-\d{4}/);
    expect(readFileSync(auto.savedPath,'utf8').trim()).toBe(auto.image);
    const unnamed=run('save');
    expect(unnamed.name).not.toBe(auto.name);
    expect(run('inspect',unnamed.name).workspaceMode).toBe('used');
    for(const args of [['demo'],['1','demo'],['missing.capsule']])
      expect(invoke(f.env,f.project,'save',...args).stderr).toContain('Use -t <name>');
    expect(run('save','1','-t','20261217').name).toBe('20261217');
    expect(run('save','--tag','deadbeef','--ref','deadbeef').name).toBe('deadbeef');
    expect(run('save','--ref','compat').name).toBe('compat');
    fail('save','--tag','first','--ref','other');
    fail('save','-t','first','--tag','other');
    const exported=run('save','1','-o','auto.capsule');
    expect(exported.name).toMatch(/^project-\d{4}-\d{4}/);
    expect(exported.archive).toBe(join(f.project,'auto.capsule'));
    const saved=run('save','-rn','1','-t','demo','-o','demo.capsule','-w','none','-I','AGENTS.md','-X','CLAUDE.md');
    expect(saved.archive).toBe(join(f.project,'demo.capsule'));
    fail('export','demo');
    expect(run('export','demo','-f').archive).toBe(saved.archive);
    expect(run('export','demo','copy.capsule').archive).toBe(join(f.project,'copy.capsule'));
    expect(run('import','copy.capsule','demo')).toMatchObject({ref:'demo-2',renamedFrom:'demo'});
    expect(run('import','copy.capsule','demo','-f').ref).toBe('demo');
    expect(run('load','demo','claude-code','-d',f.other+'-new','--isolated-state').harness).toBe('claude');
    expect(run('load','demo','--isolated-state').harness).toBe('codex');
    expect(run('mv','1','pi','--isolated-state').restored.harness).toBe('pi');
    expect(run('rm','demo').removed).toBe('demo');
    fail('rm','demo');
    expect(run('inspect','demo-2').id).toBe(saved.image);
  }finally{rmSync(f.work,{recursive:true,force:true});}
},20000);

test('load without an installed origin resolves a single receiver and explains ambiguous choices',()=>{
  const f=fixture();
  try{
    writeSession(f.state,'rollout-demo.jsonl',codexRows({id:'aaaaeeee-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project}),0);
    output(f.env,f.project,'save','-t','sample','--json');
    const env={...f.env,PATH:f.other,CODEX_HOME:join(f.work,'absent')};
    const load=()=>invoke(env,f.project,'load','sample','--isolated-state','--json');
    expect(load().stderr).toContain('Installed: none');
    mkdirSync(f.env.PI_CODING_AGENT_DIR,{recursive:true});
    writeFileSync(join(f.env.PI_CODING_AGENT_DIR,'settings.json'),'{}');
    expect(JSON.parse(load().stdout).harness).toBe('pi');
    mkdirSync(f.env.CLAUDE_CONFIG_DIR,{recursive:true});
    writeFileSync(join(f.env.CLAUDE_CONFIG_DIR,'settings.json'),'{}');
    expect(load().stderr).toContain('Installed: pi, claude');
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('save detects a Git project and restores an unborn branch with staged content',()=>{
  const f=fixture();
  try{
    writeSession(f.state,'rollout-ready.jsonl',codexRows({id:'abcdefff-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project}),0);
    const git=(cwd:string,...args:string[])=>spawnSync('git',args,{cwd,env:f.env,encoding:'utf8'});
    expect(git(f.project,'init','-q','-b','topic').status).toBe(0);
    expect(git(f.project,'add','AGENTS.md').status).toBe(0);
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    const saved=run('save','-t','initial');
    expect(run('inspect',saved.name).workspaceMode).toBe('git');
    const project=join(f.work,'destination');
    const loaded=run('load',saved.name,'pi','-d',project);
    expect(loaded.workspace).toBe(project);
    expect(git(project,'status','--porcelain').stdout).toBe(git(f.project,'status','--porcelain').stdout);
    expect(git(project,'branch','--show-current').stdout.trim()).toBe('topic');
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('Git archive needs its base and restores both diffs into an existing clone exactly once',()=>{
  const f=fixture();
  try{
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    const git=(cwd:string,...args:string[])=>{
      const result=spawnSync('git',args,{cwd,env:{...f.env,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8'});
      if(result.status!==0)throw new Error(result.stderr);
      return result.stdout.trimEnd();
    };
    const source=(...args:string[])=>git(f.project,...args);
    const commit=(label:string)=>source('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm',label);
    const put=(path:string,text:string)=>writeFileSync(join(f.project,path),text+'\n');
    source('init','-q','-b','topic');
    put('tracked','original');source('add','.');commit('base');
    const base=source('rev-parse','HEAD');
    const clone=join(f.work,'clone');
    source('clone','--no-local','-q',f.project,clone);
    source('update-ref','refs/remotes/origin/topic',base);
    put('tracked','local');source('add','tracked');commit('local');
    put('tracked','staged');source('add','tracked');put('tracked','unstaged');put('work.txt','untracked');
    for(const prefix of ['abcdefff','abcdefee'])
      writeSession(f.state,'rollout-'+prefix+'.jsonl',codexRows({id:prefix+'-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project}),0);
    run('sessions');
    const archive=join(f.work,'review.capsule');
    const saved=run('save','1,2','-t','review','-o',archive);
    const store=new Store(join(f.env.CAPSULE_HOME,'store'));
    const image=store.image(store.collection(saved.image)!.members[0].image);
    expect([...treePaths(store,image.workspace)].map(x=>x.path)).toEqual(['work.txt']);
    expect([...treePaths(store,image.git!)].map(x=>x.path)).toEqual(['local.bundle','staged.patch','unstaged.patch']);
    expect(run('plan','-w','git').workspace.files.map((file:{path:string})=>file.path)).toEqual(['work.txt']);
    const receiver=join(f.work,'receiver'),missing=join(f.work,'no-clone');
    const load=['load',archive,'pi','--store',receiver,'-d'];
    const failed=invoke(f.env,f.project,...load,missing);
    expect(failed.status).toBe(1);
    expect(failed.stderr).toMatch(/Missing Git base.*[Cc]lone or fetch.*-w all/s);
    expect(existsSync(missing)).toBe(false);
    expect(existsSync(f.env.PI_CODING_AGENT_DIR)).toBe(false);
    expect(git(clone,'rev-parse','HEAD')).toBe(base);
    const loaded=run(...load,clone);
    expect(loaded.restored.map((item:{workspace:string})=>item.workspace)).toEqual([clone,clone]);
    expect(git(clone,'rev-parse','HEAD')).toBe(source('rev-parse','HEAD'));
    expect(git(clone,'diff','--cached')).toBe(source('diff','--cached'));
    expect(git(clone,'diff')).toBe(source('diff'));
    expect(readFileSync(join(clone,'work.txt'),'utf8')).toBe('untracked\n');
    expect(invoke(f.env,f.project,...load,clone).stderr).toContain('Dirty Git worktree');
  }finally{rmSync(f.work,{recursive:true,force:true});}
},15000);

test('Git loads a clean base from a scrubbed origin when the target is new',async()=>{
  const f=fixture();
  const requests:string[]=[];
  const server=Bun.serve({hostname:'127.0.0.1',port:0,fetch(request){
    const url=new URL(request.url);
    requests.push(request.url);
    if(request.headers.has('authorization') || !/^\/repo\/(?:info\/refs|HEAD|objects\/(?:info\/packs|[a-f0-9]{2}\/[a-f0-9]{38}))$/.test(url.pathname))
      return new Response(null,{status:404});
    return new Response(Bun.file(join(f.project,'.git',url.pathname.slice(6))));
  }});
  try{
    writeSession(f.state,'rollout-fetch.jsonl',codexRows({id:'abcdefff-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project}),0);
    const git=(...args:string[])=>{
      const result=spawnSync('git',args,{cwd:f.project,env:{...f.env,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8'});
      if(result.status!==0)throw new Error(result.stderr);
      return result.stdout.trimEnd();
    };
    git('init','-q','-b','topic');git('add','.');
    git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','base');
    git('update-server-info');
    const origin=new URL('repo',server.url);
    origin.username='fixture';origin.search='?private';
    git('remote','add','origin',origin.href);
    const saved=output(f.env,f.project,'save','-t','fetchable','--json');
    const store=new Store(join(f.env.CAPSULE_HOME,'store'));
    const image=store.image(saved.image);
    expect(image.gitState?.origins).toEqual([new URL('repo',server.url).href]);
    expect([...treePaths(store,image.workspace)]).toEqual([]);
    expect([...treePaths(store,image.git!)].map(x=>x.path)).toEqual(['staged.patch','unstaged.patch']);
    const into=join(f.work,'fetched');
    const child=Bun.spawn([process.execPath,cli,'load','fetchable','pi','-d',into,'--json'],
      {cwd:f.project,env:f.env,stdout:'pipe',stderr:'pipe'});
    const [status,stderr]=await Promise.all([child.exited,new Response(child.stderr).text()]);
    expect(status,stderr).toBe(0);
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.join(' ')).not.toContain('private');
    expect(git('-C',into,'rev-parse','HEAD')).toBe(git('rev-parse','HEAD'));
    expect(git('-C',into,'status','--porcelain')).toBe('');
    expect(readFileSync(join(into,'AGENTS.md'),'utf8')).toContain('evidence');
  }finally{server.stop(true);rmSync(f.work,{recursive:true,force:true});}
},15000);

test('a collection shares one v1 workspace across three harnesses, archives, GC and selected restores',()=>{
  const f=fixture();
  try{
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    writeSession(f.state,'rollout-source.jsonl',codexRows({id:'ace00000-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project}),10000);
    run('sessions');
    run('mv','1','claude-code');
    run('mv','1','pi');
    const list=run('sessions').sessions;
    expect(list.map((r:{harness:string})=>r.harness).sort()).toEqual(['claude','codex','pi']);
    const library=new Store(join(f.env.CAPSULE_HOME,'store'));
    expect(run('save','1-2').name).toMatch(/^project-\d{4}-\d{4}/);
    const base=run('save','1-2','-t','pair');
    const archive=join(f.work,'team.capsule');
    const saved=run('save','1,2,3','-t','team','-o',archive);
    expect(saved).toMatchObject({sessionCount:3,harnesses:{pi:1,claude:1,codex:1}});
    const collection=library.collection(saved.image)!;
    expect(collection.members.map(m=>m.harness)).toEqual(list.map((r:{harness:string})=>r.harness));
    const children=collection.members.map(m=>library.image(m.image));
    expect(new Set(children.map(child=>child.workspace))).toEqual(new Set([collection.workspace]));
    expect(children.every(child=>child.kind==='image' && child.version===1)).toBe(true);
    const graph=library.reachable(saved.image);
    expect(saved.bundle.transferredObjects).toBe(graph.size);
    expect(run('save','-n','3','-t','by-list').image).toBe(saved.image);
    expect(run('save','--recent','3','-t','by-time').sessionCount).toBe(3);
    expect(run('save','-rn','2','-t','latest-two').sessionCount).toBe(2);
    expect(run('inspect',archive)).toMatchObject({kind:'collection',sessionCount:3,workspaceFiles:0,turns:3});
    expect(run('images').images).toContainEqual(expect.objectContaining({name:'team',sessionCount:3,harnesses:saved.harnesses}));
    const delta=join(f.work,'delta.capsule'),pair=join(f.work,'pair.capsule');
    run('export','pair',pair);
    const exported=run('export','team',delta,'--base','pair');
    const baseGraph=library.reachable(base.image);
    expect(exported.bundle.transferredObjects).toBe([...graph].filter(id=>!baseGraph.has(id)).length);
    const fresh=join(f.work,'receiver');
    const receive=(...args:string[])=>run(...args,'--store',fresh);
    expect(receive('import',pair).image).toBe(base.image);
    expect(receive('import',delta,'all').image).toBe(saved.image);
    receive('rm','pair');
    receive('store','gc');
    expect(receive('store','fsck').valid).toBe(true);
    const target=new Store(fresh);
    for(const id of graph)expect(existsSync(target.objectPath(id))).toBe(true);
    const dest=join(f.work,'received');
    const all=receive('load','all','pi','-d',dest);
    expect(all.restored).toHaveLength(3);
    expect(new Set(all.restored.map((r:{session:string})=>r.session)).size).toBe(3);
    for(const r of all.restored){
      expect(r.workspace).toBe(dest);
      expect(r.resume).toContain('--session');
      expect(existsSync(r.session)).toBe(true);
    }
    expect(readFileSync(join(dest,'AGENTS.md'),'utf8')).toContain('evidence');
    // Publishing a new name with an absence check would fail on a second import.
    const subset=receive('load',archive,'claude','--pick=3,1','--ref','incoming','--expected','absent',
      '--isolated-state','-d',join(f.work,'isolated'));
    expect(target.resolve('incoming')).toBe(saved.image);
    expect(subset).toMatchObject({image:saved.image,sessionCount:2,transferredObjects:saved.bundle.transferredObjects});
    expect(subset.restored.map((r:{image:string})=>r.image)).toEqual([collection.members[2].image,collection.members[0].image]);
    expect(subset.restored[0].workspace).toBe(subset.restored[1].workspace);
    expect(subset).not.toHaveProperty('resume');
    for(const row of subset.restored)expect(row.resume).toContain('claude --resume '+row.sessionId);
    expect(subset.restored.every((r:{session:string})=>existsSync(r.session))).toBe(true);
    for(const invalid of ['1,1','3-1','1,9','1,0','1,,3']){
      expect(invoke(f.env,f.project,'save',invalid,'-t','invalid').status).toBe(1);
      expect(library.readRef('invalid')).toBeNull();
    }
    const forged=library.putJson({...collection,members:[collection.members[0],collection.members[0]]});
    expect(()=>library.publish('bad',forged,null)).toThrow('duplicate');
    rmSync(target.objectPath(collection.members[1].image));
    expect(target.fsck().valid).toBe(false);
    expect(invoke(f.env,f.project,'store','gc','--store',fresh).status).toBe(1);
  }finally{rmSync(f.work,{recursive:true,force:true});}
},30000);

function collectionFixture(){
  const f=fixture();
  try{
    for(const n of [1,2])writeSession(f.state,'rollout-'+n+'.jsonl',codexRows({
      id:String(n).repeat(8)+'-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project,user:'Review item '+n,
    }),n*1000);
    const store=new Store(join(f.env.CAPSULE_HOME,'store'));
    output(f.env,f.project,'sessions','--json');
    const {image}=output(f.env,f.project,'save','1,2','-t','pair','--json');
    const into=join(f.work,'isolated');
    const settings={project:f.project,into,isolated:true,here:false,loadOptions:{}};
    return {f,store,image,settings};
  }catch(error){rmSync(f.work,{recursive:true,force:true});throw error;}
}

test('collection restore checks every selection and receiver before writing the first member',async()=>{
  const {f,store,image,settings}=collectionFixture();
  try{
    const [a,b]=store.collection(image)!.members;
    const first={member:a,target:'pi' as const};
    const restore=(targets:Parameters<typeof restoreCollection>[2])=>restoreCollection(store,image,targets,settings);
    await expect(restore([])).rejects.toThrow('Choose at least one collection member');
    await expect(restore([first,first])).rejects.toThrow('Invalid collection member');
    await expect(restore([first,{member:{...b,image},target:'pi'}])).rejects.toThrow('Invalid collection member');
    await expect(restore([first,{member:b,target:'antigravity'}])).rejects.toThrow('CAPSULE_RECEIVER_UNVERIFIED');
    expect(existsSync(settings.into)).toBe(false);
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('the collection executor reports restored sessions without rendering commands',async()=>{
  const {f,store,settings}=collectionFixture();
  try{
    const prepared=await prepareLoad(store,'pair',{cwd:f.project});
    if(prepared.kind!=='collection')throw new Error('Expected a collection');
    const receipt=await prepared.restore('pi',settings);
    expect(receipt.restored.map(row=>row.image)).toEqual(prepared.collection.members.map(member=>member.image));
    for(const row of receipt.restored){
      expect(existsSync(row.session)).toBe(true);
      expect(row).not.toHaveProperty('resume');
    }
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('a prepared collection never switches to a replacement root after garbage collection',async()=>{
  const {f,store,image,settings}=collectionFixture();
  try{
    const prepared=await prepareLoad(store,'pair',{cwd:f.project});
    if(prepared.kind!=='collection')throw new Error('Expected a collection');
    const replacement=store.putJson({...prepared.collection,members:[...prepared.collection.members].reverse()});
    store.publish('pair',replacement,image);
    collectStore(store);
    expect(existsSync(store.objectPath(image))).toBe(false);
    expect(store.resolve('pair')).toBe(replacement);
    await expect(prepared.restore('pi',settings)).rejects.toThrow();
    expect(existsSync(settings.into)).toBe(false);
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('collection used mode unions tool paths and share audit visits later session content',()=>{
  const f=fixture();
  try{
    const files=['first.txt','second.txt'];
    for(const [i,file] of files.entries()){
      writeFileSync(join(f.project,file),'fixture');
      const rows=codexRows({id:(i?'bbbbcccc':'aaaabbbb')+'-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project}).trimEnd().split('\n');
      const item=(payload:object)=>JSON.stringify({timestamp,type:'response_item',payload});
      rows.splice(-2,0,
        item({type:'function_call',name:'exec_command',call_id:'read',arguments:JSON.stringify({cmd:'cat '+file})}),
        item({type:'function_call_output',call_id:'read',output:i?'later fixture output':'initial output'}));
      writeSession(f.state,'rollout-'+i+'.jsonl',rows.join('\n')+'\n',10000*i);
    }
    writeFileSync(join(f.project,'other.txt'),'unused');
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    run('sessions');
    const saved=run('save','1,2','-t','both','-w','used');
    const store=new Store(join(f.env.CAPSULE_HOME,'store'));
    const collection=store.collection(saved.image)!;
    expect([...treePaths(store,collection.workspace)].map(file=>file.path)).toEqual(files);
    expect([...treePaths(store,store.image(collection.members[0].image).resources!)].map(file=>file.path)).toContain('AGENTS.md');
    const {findings}=auditShare(store,'both',{denyTerms:['later fixture output']});
    expect(findings).toContainEqual(expect.objectContaining({object:collection.members[1].image,plane:'native',rule:'deny-term'}));
    const member=collection.members[1];
    const broken=store.putJson({...store.image(member.image),native:[]});
    const invalid=store.putJson({...collection,members:[collection.members[0],{...member,image:broken}]});
    expect(()=>store.publish('bad',invalid)).toThrow('Invalid distribution image');
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('list counts honor the displayed generation while recent counts select fresh ready sessions',()=>{
  const f=fixture();
  try{
    const first=writeSession(f.state,'rollout-earlier.jsonl',codexRows({
      id:'aaaabbbb-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project,
    }),10000);
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    expect(run('sessions').sessions).toHaveLength(1);
    const newer=writeSession(f.state,'rollout-newer.jsonl',codexRows({
      id:'bbbbcccc-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project,
    }).replaceAll('2025-01-01','2025-01-02'),100);
    // The newer conversation was copied from a backup with an older mtime.
    const copied=new Date(Date.now()-60000);
    utimesSync(newer,copied,copied);
    expect(run('save','-n','1','-t','frozen').source.session).toBe(first);
    expect(run('save','-rn','1','-t','fresh').source.session).toBe(newer);
    expect(invoke(f.env,f.project,'save','-n','2','-t','over').status).toBe(1);
    expect(run('save','-rn','2','-t','both').sessionCount).toBe(2);
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('cap image ls, rm and rename manage local image refs cleanly',()=>{
  const f=fixture();
  try{
    writeSession(f.state,'rollout-a.jsonl',codexRows({id:'aaaabbbb-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project,user:'First'}),2000);
    writeSession(f.state,'rollout-b.jsonl',codexRows({id:'bbbbcccc-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cwd:f.project,user:'Second'}),1000);
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    run('sessions');
    const first=run('save','1','-t','draft-one','-w','none');
    const second=run('save','2','-t','draft-two','-w','none');
    expect(run('image','ls').images.map((item:{name:string})=>item.name).sort()).toEqual(['draft-one','draft-two']);
    expect(invoke(f.env,f.project,'image','ls','--force').status).toBe(1);
    expect(invoke(f.env,f.project,'image','rm','draft-one','--force').status).toBe(1);
    expect(invoke(f.env,f.project,'image','rename','draft-one','draft-one').status).toBe(1);
    expect(invoke(f.env,f.project,'image','rename','missing','shipped').status).toBe(1);
    expect(invoke(f.env,f.project,'image','rename','draft-one','draft-two').status).toBe(1);

    const renamed=run('image','rename','draft-one','shipped');
    expect(renamed).toMatchObject({from:'draft-one',to:'shipped',image:first.image,overwritten:false});
    expect(run('image','ls').images.map((item:{name:string})=>item.name).sort()).toEqual(['draft-two','shipped']);

    const forced=run('image','rename','draft-two','shipped','-f');
    expect(forced).toMatchObject({from:'draft-two',to:'shipped',image:second.image,overwritten:true});
    expect(run('image','ls').images.map((item:{name:string})=>item.name)).toEqual(['shipped']);

    expect(run('image','rm','shipped')).toMatchObject({removed:'shipped',image:second.image});
    expect(run('image','ls').images).toEqual([]);
  }finally{rmSync(f.work,{recursive:true,force:true});}
});

test('save owns content selection while audit and archive transfers preserve the exact digest',()=>{
  const f=fixture();
  try{
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    const user='Review git@private.example:lab/review.git';
    writeSession(f.state,'rollout-share.jsonl',codexRows({id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',cwd:f.project,user}),0);
    writeFileSync(join(f.project,'doc.txt'),'Notes');
    const raw=run('save','--dir',f.project,'-t','original','-w','all');
    const share=run('save','--from','original','--share','-p','remap','-I','doc.txt','-t','lesson','-o','lesson.capsule');
    expect(share.image).not.toBe(raw.image);
    expect(run('inspect','original').id).toBe(raw.image);
    expect(run('inspect','lesson')).toMatchObject({workspaceMode:'none',workspaceFiles:1,
      content:{chat:'text',skills:'auto',paths:'remap'}});
    for(const target of ['lesson','lesson.capsule']){
      const audit=invoke(f.env,f.project,'audit',target,'--json');
      expect(audit.status).toBe(1);
      expect(audit.stdout).toContain('git-remote');
    }
    for(const ext of ['.capsule','.agb']){
      const file='portable'+ext;
      expect(run('export','lesson','-o',file).image).toBe(share.image);
      expect(run('import',file,'--store',join(f.work,'other'+ext)).image).toBe(share.image);
    }
    const saved=run('save','--share','--workspace','none','--include','doc.txt','--exclude','doc.txt',
      '--chat','full','--skills','none','--paths','keep','-t','custom');
    expect(run('inspect',saved.image)).toMatchObject({workspaceFiles:0,content:{chat:'full',skills:'none',paths:'keep'}});
    for(const args of [['save','-c','everything'],['save','-w','full'],['save','-s','git'],['save','-p','all'],
      ['save','--from','original','1'],['distill','original'],['audit-share','original'],['share'],
      ['export','original','--share'],['sync','--to',f.other],['sync','original','--to',f.other,'--chat','text']]){
      expect(invoke(f.env,f.project,...args).status,args.join(' ')).toBe(1);
    }
  }finally{rmSync(f.work,{recursive:true,force:true});}
},20000);

test('deleted workspaces are found by recorded directory and save history without borrowing the current project',()=>{
  const f=fixture();
  try{
    const id=codexId('removed');
    writeSession(f.state,'rollout-old.jsonl',codexRows({cwd:f.other,id}),1000);
    writeSession(f.state,'rollout-child.jsonl',codexRows({cwd:join(f.other,'child'),id:codexId('child')}),2000);
    const archived=join(f.env.CODEX_HOME,'archived_sessions');
    mkdirSync(archived);
    writeSession(archived,'rollout-archive.jsonl',codexRows({cwd:f.other,id:codexId('archived')}),0);
    rmSync(f.other,{recursive:true});
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    expect(run('sessions').total).toBe(0);
    expect(run('sessions','--all').total).toBe(2);
    const list=run('sessions','--dir',f.other);
    expect(list.sessions).toHaveLength(1);
    expect(list.sessions[0]).toMatchObject({id,workspace:f.other,workspaceMissing:true,status:'ready'});
    const saved=run('save','1','-t','removed');
    const store=new Store(join(f.env.CAPSULE_HOME,'store'));
    const image=store.image(saved.image);
    expect(image).toMatchObject({cwd:f.other,workspaceMode:'none',content:{skills:'none'}});
    expect(image.notes.join(' ')).toContain('original project directory');
    expect(image.resources).toBeUndefined();
    expect(image.git).toBeUndefined();
    expect([...treePaths(store,image.workspace)]).toEqual([]);
    expect(run('save',id,'--dir',f.other,'-t','by-id').image).toBe(saved.image);
    const restored=run('load','removed','codex','--isolated-state','--into',join(f.work,'restored'));
    expect(readFileSync(restored.session,'utf8')).toContain('I will check the evidence');
    expect(invoke(f.env,f.project,'save','1','-w','all').status).not.toBe(0);
    expect(existsSync(f.other)).toBe(false);
    mkdirSync(f.other);
    writeFileSync(join(f.other,'AGENTS.md'),'unrelated project');
    expect(invoke(f.env,f.project,'save','1','-t','stale').status).not.toBe(0);
    expect(store.readRef('stale')).toBeNull();
  }finally{rmSync(f.work,{recursive:true,force:true});}
},20000);

test('first Codex questions survive active and stopped replies even after deleting the project',()=>{
  const f=fixture();
  try{
    const user='  A longer question than the preview limit, with the important part here.\nKeep this line too.';
    const rows=codexRows({cwd:f.other,id:codexId('first'),user}).trimEnd().split('\n');
    const run=(...args:string[])=>output(f.env,f.project,...args,'--json');
    rmSync(f.other,{recursive:true});
    for(const state of ['prompt','active','stopped']){
      const input=rows.slice(0,state==='prompt'?4:5);
      if(state==='stopped')input.push(JSON.stringify({timestamp,type:'event_msg',payload:{type:'turn_aborted'}}));
      const file=writeSession(f.state,'rollout-first.jsonl',input.join('\n')+'\n',0);
      const before=readFileSync(file);
      const list=run('sessions','--dir',f.other);
      expect(list.sessions[0]).toMatchObject({unanswered:true,completedAtMs:0,workspaceMissing:true,status:'ready'});
      const saved=run('save','1','-t',state);
      const store=new Store(join(f.env.CAPSULE_HOME,'store'));
      const image=store.image(saved.image);
      expect(image.view.messages.map(id=>store.json<any>(id).content[0].text)).toEqual([user]);
      const restored=run('load',state,'codex','--isolated-state','--into',join(f.work,state));
      const native=readFileSync(restored.session,'utf8');
      expect(native).toContain('Keep this line too.');
      expect(native).not.toMatch(/I will check|task_complete|turn_aborted/);
      // An unanswered first question is recoverable, but sharing it requires
      // an explicit selection. A failed automatic share must leave no ref.
      const name=state+'-share';
      const automatic=invoke(f.env,f.project,'save','1','--share','-t',name,'--json');
      expect(automatic.status).not.toBe(0);
      expect(automatic.stderr).toContain('No answered text to share');
      expect(automatic.stderr).toContain('--turns 1');
      expect(store.readRef(name)).toBeNull();
      const shared=run('save','1','--share','--turns','1','-t',name);
      const reduced=store.image(shared.image);
      expect(reduced.notes.join(' ')).toContain('last submitted question');
      expect(reduced.notes.join(' ')).toContain('original project directory');
      expect(reduced.view.messages.map(id=>store.json<any>(id).content[0].text)).toEqual([user]);
      expect([...store.reachable(shared.image)].map(id=>store.get(id).toString()).join('\n')).not.toContain(f.other);
      expect(readFileSync(file)).toEqual(before);
    }
  }finally{rmSync(f.work,{recursive:true,force:true});}
},20000);
