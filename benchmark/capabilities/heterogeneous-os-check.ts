import {checkLaunchFiles, launchFiles, launchPackage} from './launch-snapshot.ts';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, resolve} from 'node:path';
const hosts=['darwin','linux'] as const;
const officialCodex={
  darwin:{binary:'891916b913d584562c132428939bab58fd09c57d5c607ffd44ef7df8b68a2692',tarball:'0d1413b2ef4114382cc185bc8adb44ebf146ed4aa8a8d69b097e5f5505e639e2'},
  linux:{binary:'4f2033dede4ba85eafa504928d1fe089c1da2a21a2bfdad17f6e6c8c6fded6bb',tarball:'015b01a54ed3495190bba391096791949b68c60e0f147a88c389a042cbaacbbf'},
};
const harnesses=['pi','dsh','codex'];
const transports=['registry','ssh','bundle'];
const digest=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
const validHash=(id:unknown)=>assert(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),'Missing object or evidence digest');
const bytes=(n:unknown,min=1)=>assert(typeof n==='number'&&Number.isSafeInteger(n)&&n>=min,'Invalid measured byte count');

const probeFiles=['integrations/pi/index.ts','integrations/dsh/index.ts','integrations/workflow.ts',
    'benchmark/probes/distribution-native.ts','benchmark/probes/distribution-host.ts','benchmark/probes/heterogeneous-native.ts','benchmark/probes/codex-host.ts','benchmark/probes/workflow-installed.ts'];

export function heterogeneousFiles(root:string):string[] {
  const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
  const files=(name:string):string[]=>statSync(join(root,name)).isDirectory()?readdirSync(join(root,name)).sort().flatMap(child=>files(name+'/'+child)):[name];
  return [...new Set(['package.json',...pkg.files.flatMap(files),...probeFiles])].sort();
}

export function validateCrossHarnessOS(report:any,root=resolve(import.meta.dir,'../..')) {
  assert.equal(report.schemaVersion,1);assert.equal(report.profile,'cross-os-heterogeneous-native-v1');
  assert.equal(report.sourceDrift,false);assert.equal(report.migrationModelCalls,0);assert.equal(report.externalModelCalls,0);
  assert.equal(report.continuation,'scripted-loopback-http-native-tool');validHash(report.releaseSha256);
  checkLaunchFiles(root, report.sourceHashes, launchFiles(root, ['package.json', ...launchPackage(root).files, ...probeFiles]));
  assert.equal(report.routes.length,36);assert.equal(report.transfers.length,18);
  assert.equal(report.pluginSharing.length,4);
  assert.equal(report.origins.length,6);assert.equal(report.installations.length,6);
  assert.equal(report.pins.pi,'90ed3e3b14b58c48193a467e4d5af035570ce56d');assert.equal(report.pins.dsh,'39163dd30f703a79079e2d2446545cff3c453738');
  assert.equal(report.pins.codex,'0.135.0');
  const samples=Buffer.alloc(1024*1024);for(let i=0;i<samples.length;i+=32)samples.set(createHash('sha256').update(String(i)).digest(),i);
  for(const os of hosts){
    const other=hosts.find(name=>name!==os)!;
    validHash(report.hosts[os].isolationPolicy);assert.equal(report.hosts[os].os,os);assert.equal(report.hosts[os].arch,'x64');
    assert.equal(report.hosts[os].sandbox,'srt');assert.equal(report.hosts[os].sandboxVersion,'0.0.83');assert.equal(report.hosts[os].isolationExit,0);
    for(const source of harnesses){
      const install=report.installations.find((i:any)=>i.os===os&&i.harness===source);assert(install);
      if(source==='codex'){
        assert.equal(install.manager,'official-npm-platform-binary');assert.equal(install.version,'0.135.0');validHash(install.binarySha256);
        assert.equal(install.platformTarballSha256,officialCodex[os].tarball);assert.equal(install.binarySha256,officialCodex[os].binary);
      }else{
        const share=report.pluginSharing.find((s:any)=>s.os===os&&s.harness===source);assert(share);
        assert.equal(share.pluginCommands,6);assert.equal(share.sourceAndContinuationHttpCalls,2);assert.equal(share.migrationModelCalls,0);
        assert.equal(share.defaultLoaderSkillInRequest,true);assert.equal(share.studentFilePreserved,true);assert.equal(share.excludedDraftAbsent,true);
        validHash(share.requestSha256);validHash(share.srtPolicySha256);validHash(share.rawHttpSha256);
        assert.equal(install.entrySha256,report.sourceHashes['lib/'+source+'.js']);assert.equal(install.releaseSha256,report.releaseSha256);
        assert(install.manager.startsWith(source==='pi'?'Pi DefaultPackageManager.installAndPersist':'DSH runPluginCommand'));validHash(install.policySha256);
      }
      const origin=report.origins.find((o:any)=>o.os===os&&o.harness===source);assert(origin);
      validHash(origin.image);validHash(origin.base);assert.notEqual(origin.image,origin.base);validHash(origin.srtPolicySha256);validHash(origin.nextRequestSha256);
      for(const transport of transports){
        const transfer=report.transfers.find((r:any)=>r.sourceOS===os&&r.targetOS===other&&r.source===source&&r.transport===transport);assert(transfer);
        assert.equal(transfer.image,origin.image);assert.equal(transfer.base,origin.base);
        bytes(transfer.initialBytes,1024**2);bytes(transfer.incrementalBytes);assert(transfer.incrementalBytes<65536);validHash(transfer.receiptSha256);
        if(transport==='registry'){
          assert.equal(transfer.uploadBytes,transfer.downloadBytes);assert.equal(transfer.uploadBytes,transfer.initialBytes+transfer.incrementalBytes);
          assert.equal(transfer.repeatBytes,0);
        }else if(transport==='bundle'){
          validHash(transfer.fullDigest);validHash(transfer.deltaDigest);bytes(transfer.fullArchiveBytes,transfer.initialBytes);bytes(transfer.deltaArchiveBytes,transfer.incrementalBytes);
        }else {assert.equal(transfer.sshRemoteLoad,true);assert.equal(transfer.repeatBytes,0);}
        for(const target of harnesses.filter(name=>name!==source)){
          const r=report.routes.find((r:any)=>r.sourceOS===os&&r.targetOS===other&&r.source===source&&r.target===target&&r.transport===transport);
          assert(r,'Missing heterogeneous route '+[os,source,other,target,transport].join('/'));
          assert.equal(r.image,origin.image);assert.equal(r.transferReceiptSha256,transfer.receiptSha256);assert.equal(r.arch,'x64');
          assert.equal(r.tool,target==='codex'?'apply_patch':'write');assert.equal(r.continuationRequests,2);assert.equal(r.migrationModelCalls,0);
          for(const field of ['toolResult','harnessNoticeObserved','platformNoticeObserved','credentialOmitted','exactCase'])assert.equal(r[field],true,field);
          assert.equal(r.nativeFileMode,0o751);assert.equal(r.nativeDirectoryMode,0o750);assert.equal(r.relativeSymlink,'lines.txt');assert.equal(typeof r.caseInsensitiveVolume,'boolean');
          assert.equal(r.payloadSha256,digest(samples));assert.equal(r.crlfSha256,digest('first line\r\n旅行 🌱\r\n'));assert.equal(r.writeSha256,digest('TRAVEL-83 completed on the receiving workspace.\n'));
          for(const field of ['requestSha256','toolResultRequestSha256','srtPolicySha256','rawHttpSha256'])validHash(r[field]);
        }
      }
    }
  }
  assert(report.attempts.length>0);for(const a of report.attempts){assert(a.stage.length>0);assert(['passed','failed'].includes(a.status));validHash(a.recordSha256);}
}
