import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, relative, isAbsolute } from 'node:path';

const project = resolve(import.meta.dir, '../..');
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const matrixPath = join(import.meta.dir, 'matrix.json');

/** Validate declarations against the hashed reports before rendering support views. */
export function validateMatrix(matrix: any, root = project) {
  assert.equal(matrix.version, 1);
  assert(/^\d{4}-\d{2}-\d{2}$/.test(matrix.asOf));
  for (const values of [matrix.harnesses.map((item: any) => item.id), matrix.scenarios.map((item: any) => item.id), matrix.dimensions.map((item: any) => item.id)]) {
    assert.equal(new Set(values).size, values.length, 'Duplicate dimension identity');
  }
  assert.deepEqual(matrix.operatingSystems, ['macos', 'linux', 'windows']);
  assert.deepEqual(matrix.architectures, ['x64', 'arm64']);
  assert.deepEqual(matrix.harnesses.map((item: any) => item.id), ['pi', 'dsh', 'codex', 'claude']);
  assert.deepEqual(matrix.harnesses.map((item: any) => item.adapter), ['extension', 'plugin', 'absent', 'absent']);
  assert.equal(matrix.routes.length, 4, 'The current evidence profile contains four directed routes');
  assert.deepEqual(matrix.scenarios.map((item: any) => item.id), ['coding', 'office', 'personal', 'physical']);
  assert.deepEqual(matrix.dimensions.map((item: any) => item.id), ['history', 'tools', 'skills', 'files', 'environment', 'external-state']);
  const reports: Record<string, any> = {};
  for (const [id, reference] of Object.entries(matrix.evidence) as [string, any][]) {
    const path = resolve(root, reference.path);
    const local = relative(root, path);
    assert(local && !local.startsWith('..') && !isAbsolute(local), 'Evidence must remain inside the project');
    const bytes = readFileSync(path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), reference.sha256, `Changed evidence ${id}`);
    if (reference.path.endsWith('.json')) reports[id] = JSON.parse(bytes.toString('utf8'));
  }
  for (const section of [...matrix.scenarios, ...matrix.dimensions]) {
    for (const id of section.evidence) assert(matrix.evidence[id], `Unknown evidence ${id}`);
    if (section.status === 'scoped') assert(section.evidence.length, 'Scoped scenario needs evidence');
  }
  for (const scenario of matrix.scenarios) {
    assert(['scoped', 'not-evaluated'].includes(scenario.status));
    if (scenario.status === 'scoped') {
      const profiles: Record<string, {profile: string; evidence: string[]}> = {
        coding: {profile: '本地文本项目、Git/worktree与文件工具fixture', evidence: ['baseline', 'integration']},
        office: {profile: 'Context-Bench合成文本记录查询与写入', evidence: ['replay', 'live']},
      };
      assert(profiles[scenario.id], 'Scenario has no evaluated profile');
      assert.equal(scenario.profile, profiles[scenario.id].profile, 'Scenario profile differs from evidence');
      assert.deepEqual(scenario.evidence, profiles[scenario.id].evidence);
      assert.deepEqual(scenario.evaluatedHarnesses, ['pi', 'dsh']);
    } else assert.deepEqual(scenario.evaluatedHarnesses, []);
  }
  const ids = new Set<string>();
  for (const route of matrix.routes) {
    const id = JSON.stringify([route.from, route.to, route.sourceVersion, route.targetVersion, route.sourceOS,
      route.targetOS, route.sourceArch, route.targetArch, route.profile, route.operation]);
    assert(!ids.has(id), 'Duplicate route'); ids.add(id);
    const report = reports[route.evidence];
    const live = reports[route.liveEvidence];
    assert(report && live, 'Runtime route needs both declared reports');
    assert.equal(route.status, 'verified-scoped');
    assert.equal(route.profile, 'context-bench-text');
    assert.equal(route.operation, 'resume');
    for (const side of ['source', 'target']) {
      assert.equal(route[`${side}OS`], 'macos');
      assert.equal(route[`${side}Arch`], 'x64');
    }
    assert.equal(report.platform, 'darwin-x64');
    assert.equal(live.platform, 'darwin-x64');
    for (const harnessId of [route.from, route.to]) {
      const harness = matrix.harnesses.find((item: any) => item.id === harnessId);
      assert(harness && harness.adapter !== 'absent', 'Adapter absent for claimed route');
      assert.equal(report.harnesses[harnessId]?.revision, harness.revision);
      assert.equal(live.harnesses[harnessId]?.revision, harness.revision);
    }
    assert.equal(route.sourceVersion, matrix.harnesses.find((item: any) => item.id === route.from).version);
    assert.equal(route.targetVersion, matrix.harnesses.find((item: any) => item.id === route.to).version);
    const rows = report.results.flatMap((item: any) => item.routes).filter((item: any) => item.from === route.from && item.to === route.to);
    const trials = live.results.flatMap((item: any) => item.routes).filter((item: any) => item.from === route.from && item.to === route.to);
    assert.equal(rows.length, 20); assert.equal(trials.length, 20);
    const checks: Record<string, string> = { 'workspace-integrity': 'dataIntegrity', 'effective-history': 'conversationPreserved',
      'tool-execution': 'toolOperational', 'next-payload-exact': 'promptViewEquivalent', 'scripted-full-replay-exact': 'fullReplayEquivalent' };
    assert(route.assertions.includes('workspace-integrity') && route.assertions.includes('effective-history') && route.assertions.includes('tool-execution'));
    for (const claim of route.assertions) {
      assert(checks[claim], `Unknown assertion ${claim}`);
      assert(rows.every((item: any) => item.passed && item[checks[claim]] === true), `Unproven assertion ${id} ${claim}`);
    }
    assert(trials.every((item: any) => item.passed), 'Live migration routes differ from declared result');
  }
  const baseline = reports.baseline;
  assert.equal(baseline.native.platform, 'darwin');
  assert.equal(baseline.native.architecture, 'x64');
  assert.equal(baseline.native.pi.installed, true);
  assert(baseline.native.pi.planCommand && baseline.native.dsh.planCommand);
  assert.equal(baseline.native.pi.commandInferenceRequests, 0);
  assert.equal(baseline.native.dsh.zeroModelCallsDuringCommands, true);
  for (const entry of matrix.platformEvidence) {
    assert.equal(entry.evidence, 'baseline');
    assert.equal(entry.status, 'historical-core');
    assert.equal(entry.targetOS, 'linux');
    assert(['linux', 'macos'].includes(entry.sourceOS));
    assert.equal(entry.operation, entry.sourceOS === 'macos' ? 'cli-restore' : 'core-suite', 'Unproven platform operation');
    assert.equal(entry.sourceArch, 'x64'); assert.equal(entry.targetArch, 'x64');
    assert.equal(baseline.legacyCore.linux.architecture, 'x64');
    assert(baseline.legacyCore.linux.crossMachineRestore.nativeCwdMatchesDestination);
    assert(baseline.legacyCore.linux.crossMachineRestore.workspaceContentsVerified);
  }
  for (const entry of matrix.fileEvidence) {
    assert.equal(entry.status, 'measured');
    if (entry.operation === 'capture-sync') {
      assert.equal(entry.evidence, 'baseline');
      assert(baseline.incremental.measurements.every((item: any) => item.bulkFileBytes === entry.logicalFileBytes));
    } else {
      assert.equal(entry.operation, 'metadata-preflight'); assert.equal(entry.evidence, 'preflight');
      assert.equal(reports.preflight.operation, 'metadata-preflight');
      assert.equal(entry.logicalFileBytes, reports.preflight.selectedSparseFile.logicalBytes);
      assert.equal(reports.preflight.payloadContentReads, 0); assert.equal(reports.preflight.objectWrites, 0);
    }
  }
  if (matrix.streamingProfile) validateStreaming(matrix.streamingProfile,reports,root);
  return reports;
}

function validateStreaming(profile:any,reports:Record<string,any>,root:string) {
  const measured=reports[profile.evidence];
  const pressure=reports[profile.pressureEvidence];
  assert(measured&&pressure,'Streaming profile requires measured reports');
  assert.equal(profile.platform,'darwin-x64');
  assert.equal(profile.workspaceHarness,'pi');
  assert.deepEqual(profile.projectionHarnesses,['pi','dsh']);
  assert.equal(profile.historyRounds,10000);
  assert.equal(profile.workspaceBytes,1024**3);
  assert.equal(measured.platform,profile.platform);
  assert.equal(measured.llmCalls,0);
  assert.equal(pressure.llmCalls,0);
  assert.equal(pressure.sourceDrift,false);
  assert.equal(pressure.platform,'darwin');
  assert.equal(pressure.architecture,'x64');
  const stage=(name:string)=>pressure.steps.find((item:any)=>item.name===name);
  assert.deepEqual(pressure.steps.map((item:any)=>item.name),['seed','plan','save','sync','unchanged-sync','load','verify']);
  for(const item of pressure.steps){
    assert.equal(item.exitCode,0);assert.equal(item.timedOut,false);
    assert.equal(item.resources.rssLimitExceeded,false);
    assert.equal(item.resources.rssLimitBytes,768*1024**2);
    assert(item.resources.peakObservedTreeRssBytes>0&&item.resources.peakObservedTreeRssBytes<=item.resources.rssLimitBytes);
    assert(item.resources.monitorSamples>0);
    assert.equal(item.sandbox.name,'srt');
  }
  assert.equal(stage('seed').result.entropyBytes,profile.workspaceBytes);
  assert(stage('seed').result.entropyPhysicalBytes>=profile.workspaceBytes);
  assert.equal(stage('seed').result.sparseLogicalBytes,100*1024**3);
  assert.equal(stage('seed').result.sparsePhysicalBytes,0);
  assert.equal(stage('seed').result.rounds,2000);
  assert(stage('seed').result.nativeBytes>256*1024**2);
  assert(stage('sync').result.transferredBytes>=profile.workspaceBytes);
  assert.equal(stage('unchanged-sync').result.transferredBytes,0);
  assert.equal(stage('verify').result.verified,true);
  assert.equal(stage('verify').result.nativeRows,4001);
  for(const name of ['localFsck','remoteFsck']){
    assert.equal(stage('verify').result[name].valid,true);
    assert.equal(stage('verify').result[name].unreferenced,0);
    assert.deepEqual(stage('verify').result[name].locks,[]);
  }
  assert.equal(measured.cdc.inputBytes,64*1024**2);
  assert.equal(measured.cdc.insertedBytes,16);
  assert(measured.cdc.transferredBytes>0&&measured.cdc.transferredBytes<4*1024**2);
  assert.deepEqual(measured.sessions.projectionHarnesses,['pi','dsh']);
  assert.equal(measured.sessions.rounds,profile.historyRounds);
  assert.equal(measured.sessions.messagesPerHarness,20000);
  assert(measured.sessions.descriptorBytesMaximum<4096);
  assert(measured.sessions.legacyRecordBytes>64*1024**2);
  for(const id of ['pi','dsh']){
    const cache=measured.rebuild.find((item:any)=>item.cacheHarnessGate===id);
    assert(cache,'Missing native cache recovery');
    assert.equal(cache.cacheBytes,32*1024**2);
    assert.equal(cache.rebuilt,'verified');
    assert.equal(cache.nextToolCalls,1);assert.equal(cache.nextToolFailures,0);
    assert.equal(cache.negativeToolFailures,1);assert.equal(cache.negativeCounterUnchanged,true);
    assert.equal(measured.native[id].commandInferenceRequests,0);
  }
  assert.equal(measured.native.dsh.tarballInstall,'passed');
  assert.equal(measured.native.pi.extractedReleaseDirectoryInstall,'passed');
  assert.equal(measured.regression.failures,0);assert.equal(measured.regression.typecheck,true);
  assert.equal(measured.release.byteIdenticalRebuild,true);
  for(const hashes of [measured.sourceHashes,pressure.sourceHashes,measured.release.entrypoints,measured.release.fileHashes,reports.replay.codeHashes]){
    assert(hashes&&Object.keys(hashes).length);
    for(const [file,expected]of Object.entries(hashes)){
      const absolute=resolve(root,file);
      const local=relative(root,absolute);
      assert(local&&!local.startsWith('..')&&!isAbsolute(local));
      assert.equal(createHash('sha256').update(readFileSync(absolute)).digest('hex'),expected,`Streaming source drift ${file}`);
    }
  }
  assert.equal(reports.replay.summary.routes,80);assert.equal(reports.replay.summary.passedRoutes,80);
}

function table(headers: string[], rows: string[][]): string {
  return [headers, headers.map(() => '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n');
}

export function renderMatrix(matrix: any, reports: Record<string, any>): string {
  const names = Object.fromEntries(matrix.harnesses.map((item: any) => [item.id, item.label]));
  const sourceLink = (id: string) => `[${id}](../${matrix.evidence[id].path})`;
  const sources = (ids: string[]) => ids.map(sourceLink).join(' · ');
  const osName: Record<string, string> = {macos: 'macOS', linux: 'Linux', windows: 'Windows'};
  const harnessGrid = matrix.harnesses.map((source: any) => [source.label, ...matrix.harnesses.map((target: any) => {
    if (source.adapter === 'absent' || target.adapter === 'absent') return '适配器未接入';
    const route = matrix.routes.find((item: any) => item.from === source.id && item.to === target.id && item.profile === 'context-bench-text'
      && item.sourceOS === 'macos' && item.targetOS === 'macos' && item.sourceArch === 'x64' && item.targetArch === 'x64'
      && item.sourceVersion === source.version && item.targetVersion === target.version);
    if (!route) return '未评估';
    return route.assertions.includes('next-payload-exact') ? '下一请求等价＋工具续用' : '有效历史保留＋工具续用';
  })]);
  const routeRows = matrix.routes.map((route: any) => {
    const trials = reports[route.liveEvidence].results.flatMap((item: any) => item.routes).filter((item: any) => item.from === route.from && item.to === route.to);
    return [`${names[route.from]} → ${names[route.to]}`, '20/20', '20/20', `${trials.filter((item: any) => item.taskCorrect).length}/20`, sources([route.evidence, route.liveEvidence])];
  });
  const osGrid = matrix.operatingSystems.map((source: string) => [osName[source], ...matrix.operatingSystems.map((target: string) => {
    if (source === 'macos' && target === 'macos') return 'x64固定版本运行期验收';
    const row = matrix.platformEvidence.find((item: any) => item.sourceOS === source && item.targetOS === target);
    const operations: Record<string, string> = {'cli-restore': 'CLI文件与native cwd恢复', 'core-suite': '核心文件系统/CAS/Git/view测试'};
    return row ? `${operations[row.operation]}（历史）` : '未评估';
  })]);
  const scenarioRows = matrix.scenarios.map((item: any) => [item.label, item.status === 'scoped' ? '限定profile验证' : '未评估', item.profile, item.dependencies, sources(item.evidence)]);
  const scenarioGrid = matrix.scenarios.map((item: any) => [item.label, ...matrix.harnesses.map((harness: any) => {
    if (harness.adapter === 'absent') return '适配器未接入';
    return item.evaluatedHarnesses.includes(harness.id) ? '限定profile验证' : '未评估';
  })]);
  const complexityRows = matrix.dimensions.map((item: any) => [item.id, item.metrics.join('、'), item.observed, sources(item.evidence)]);
  const architectureGrid = matrix.architectures.map((source: string) => [source, ...matrix.architectures.map((target: string) => source === 'x64' && target === 'x64' ? '按上述OS/profile分别验收' : '未评估')]);
  const scale=matrix.streamingProfile?reports[matrix.streamingProfile.evidence]:undefined;
  const pressure=matrix.streamingProfile?reports[matrix.streamingProfile.pressureEvidence]:undefined;
  const streamingSection=scale?`## 流式规模与重建验收

${table(['profile','输入与操作','观察'],[
    ['Pi完整迁移','1GiB真实高熵工作文件＋2000轮原生会话，save→sync→load',`采样进程树峰值${Math.max(...pressure.steps.map((item:any)=>item.resources.peakObservedTreeRssBytes))} bytes，768MiB watchdog通过`],
    ['Sparse策略','100GiB sparse，显式omit','物理0bytes，manifest记录逻辑大小，恢复后省略'],
    ['CDC头插','64MiB归档头部插入16bytes',`新增${scale.cdc.transferredBytes} bytes，门禁<4MiB`],
    ['Pi与DSH长历史','各10000轮原生投影，各20000条消息','磁盘spool descriptor<4096bytes'],
    ['Pi与DSH缓存','各32MiB缓存省略→srt重建→下一轮工具','正例工具成功，错误omit负例各一次工具失败'],
  ])}

上述规模profile固定macOS x64与所列Harness版本。1GiB完整迁移profile使用Pi，DSH长期历史对应捕获投影，缓存闭环覆盖两者。RSS为外部进程树采样值，采样间瞬态另有测量边界。新捕获单记录/header上限64MiB，旧v1读取按最大记录分配，ID与坐标元数据随记录数量增长。${sources([matrix.streamingProfile.evidence,matrix.streamingProfile.pressureEvidence])}

`:'';
  return `# Agent Go 迁移能力矩阵

证据快照日期为${matrix.asOf}，审阅实现为\`${matrix.reviewedImplementation.slice(0, 7)}\`。本页由[结构化矩阵](../benchmark/capabilities/matrix.json)与对应报告生成。每个单元绑定其输入、操作、方向和检查项目。

当前场景已验证单元采用macOS x64的本地合成profile，版本与依赖见各节。

## 场景总览

${table(['场景 / Harness', ...matrix.harnesses.map((item: any) => item.label)], scenarioGrid)}

${table(['场景', '当前评估', '已定义profile', '关键状态依赖', '证据'], scenarioRows)}

办公profile使用合成文本记录。文档格式应用、远程办公插件、个人账号服务及物理设备状态各自保留独立评估单元。

## Harness迁移方向

以下已验证组合固定在macOS x64。Pi版本为1.5.2（90ed3e3），DeepSeek Harness为0.2.2-rc.3（39163dd）。表格行表示源，列表示目标。

${table(['源 → 目标', ...matrix.harnesses.map((item: any) => item.label)], harnessGrid)}

同构请求比较映射workspace/resources根路径后完整相等。异构检查源有效user/assistant/tool历史在目标请求中有序保留、工具配对、文件完整性与实际工具执行，目标使用自身system和工具声明。Pi原始分支树的同构保留与跨Harness有效历史转换分别验证。

${table(['方向', 'Replay迁移检查', '历史Live迁移检查', '历史Live原题答案', '证据'], routeRows)}

原题答案严格评分另行记录，历史未迁移baseline为34/40。Live原始实验使用QuickJS，后续replay报告记录新增srt探针和实现hash。各报告保留其采集日期与执行环境。

## OS与硬件架构

${table(['源 → 目标', ...matrix.operatingSystems.map((item: string) => osName[item])], osGrid)}

Linux条目采集于${reports.baseline.legacyCore.date}，实现${reports.baseline.legacyCore.implementation}，覆盖21项核心测试及CLI文件/native cwd恢复。恢复后的Linux原生Harness续轮单独评估。${sources(['baseline'])}

${table(['源 → 目标', ...matrix.architectures], architectureGrid)}

x64与arm64记录源和目标各自的实际架构。原生二进制、解释器依赖和工具执行单独验收。

## Agent复杂度

${table(['维度', '独立计量', '现有覆盖', '证据'], complexityRows)}

用户轮次、LLM工具循环请求、消息条数使用各自计数。技能文件随镜像保存，接收端全局技能、扩展及账户通过其自身配置激活。技能依赖闭包与激活后工具行为按profile验收。

## 文件规模与选择

| 操作 | 实测输入 | 观察 |
| --- | --- | --- |
| 历史保存与增量同步 | 4 MiB随机文件＋两轮会话fixture | 重复sync为0对象字节，单字节修改约传输1.05 MB（约1.003 MiB） |
| 历史元数据预检 | 100 GiB sparse已选文件，物理占用${reports.preflight.selectedSparseFile.physicalBytes} bytes | 报告107374182400逻辑字节，并标记大文件复核 |
| 历史Git根缓存选择 | Git ignored目录中100 GiB sparse文件 | 排除目录，目录子树字节保持未测量 |

${sources(['baseline', 'preflight'])}

预检统计已选工作区和资源文件的逻辑字节。Git对象、原生会话、CAS开销与传输字节各自计量。100 GiB条目对应元数据预检。保存、恢复、传输与下一轮工具续用分别记录实际测过的规模。预检后的RSS记录为采样值，峰值内存另行采集。

在Pi或DSH会话中运行\`/go plan\`，或使用CLI查看完整文件决策。

\`\`\`sh
bun run agent-go plan --workspace /path/to/project --large-file-bytes 67108864
\`\`\`

Git根工作区按tracked和非ignored untracked文件选择。子目录与非Git工作区使用内置排除规则。node_modules、__pycache__、凭据文件等按现有规则处理，.git由单独的Git状态捕获处理。默认64 MiB阈值用于复核列表，大文件继续保留其原文件选择结果。当前保存/恢复逐块处理，工作区policy显式记录keep/rebuild/reference/omit。增加--estimate-cas可扫描预计新增CAS对象，显式rebuild --sandbox校验缓存重建。

${streamingSection}## 更新与复核

\`\`\`sh
bun benchmark/capabilities/check.ts
bun benchmark/capabilities/check.ts --write
\`\`\`

新增或重跑评估后，更新对应报告、证据hash、场景/profile、源与目标版本/OS/架构、操作、输入规模和检查项目，再重建本页。检查器核对hash、报告中的方向与断言，拒绝将异构历史保留声明为完整请求等价，拒绝将元数据预检声明为同规模完整迁移。文件选择与新功能通过常规回归和原生安装runner验收。
`;
}

if (import.meta.main) {
  const matrix = read(matrixPath);
  const reports = validateMatrix(matrix);
  const generated = renderMatrix(matrix, reports);
  const output = join(project, 'docs/MIGRATION-MATRIX.md');
  if (process.argv.includes('--write')) writeFileSync(output, generated);
  else assert.equal(readFileSync(output, 'utf8'), generated, 'Regenerate docs/MIGRATION-MATRIX.md with --write');
  console.log(JSON.stringify({valid: true, routes: matrix.routes.length, scenarios: matrix.scenarios.length, dimensions: matrix.dimensions.length, evidence: Object.keys(matrix.evidence).length}));
}
