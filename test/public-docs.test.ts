import {expect,test} from 'bun:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('public docs audit checks fragments, raw markup and repository membership', () => {
  const path = mkdtempSync(join(tmpdir(),'capsule-public-docs-'));
  try {
    mkdirSync(join(path,'scripts'));
    const script = join(path,'scripts/check-public-docs.ts');
    copyFileSync(join(import.meta.dir,'../scripts/check-public-docs.ts'),script);
    execFileSync('git',['-C',path,'init','-q']);
    writeFileSync(join(path,'README.md'),'# Welcome\n\n[go](guide.md#choose-a-file)\n\n```text\n[fake](missing.png)\n```\n');
    writeFileSync(join(path,'guide.md'),'# Choose a file\n');
    execFileSync('git',['-C',path,'add','README.md','guide.md']);
    const audit = () => spawnSync(process.execPath,[script],{cwd:path,encoding:'utf8'});
    expect(audit().status).toBe(0);
    writeFileSync(join(path,'guide.md'),'# Changed title\n\n<img src="only-on-disk.svg" alt="preview">\n\nCapsule Hub\n');
    writeFileSync(join(path,'only-on-disk.svg'),'<svg/>');
    const result = audit();
    expect(result.status).toBe(1);
    const findings:string[] = JSON.parse(result.stdout).issues;
    expect(findings).toHaveLength(3);
    expect(findings.join('\n')).toContain('unknown fragment');
    expect(findings.join('\n')).toContain('missing tracked destination');
    expect(findings.join('\n')).toContain('retired public name');
  } finally { rmSync(path,{recursive:true,force:true}); }
});
