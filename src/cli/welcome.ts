import {version} from '../../package.json' with {type:'json'};
import {clip,displayText,pairs,theme,type Display} from '../cli-ui.ts';
// Read the project preview in a short-lived process. A slow network home or a
// very large history must not hold the initial help screen open.
import {spawnSync} from 'node:child_process';
import {hostLocation} from '../host-locations.ts';
import {harnessCatalog, registeredHarnesses} from '../harnesses/catalog.ts';
import {resolveWorkspace, type DiscoveredSession} from '../session-discovery.ts';

export function welcome() {
  const clients = registeredHarnesses.filter(name => hostLocation(name).detected)
    .map(name => harnessCatalog[name].displayName);
  const {workspace} = resolveWorkspace();
  const result = clients.length ? spawnSync(process.execPath, [process.argv[1], 'sessions', '--dir', workspace, '--json'], {
    encoding:'utf8', timeout:800, maxBuffer:512 * 1024, killSignal:'SIGKILL',
  }) : undefined;
  let latest: DiscoveredSession | undefined;
  if (result?.status === 0) {
    latest = JSON.parse(result.stdout).sessions.find((row:DiscoveredSession) => !row.skipped);
  }
  return {clients, latest:latest && {harness:latest.harness, title:latest.firstMessage || latest.id},
    scanComplete:!result || result.status === 0};
}

export function welcomeText(card:ReturnType<typeof welcome>,view:Display={}) {
  const t=theme(view.color);
  const frame=!!view.rich;
  const columns=(view.columns??80)-(frame?3:0);
  const preview=card.latest?harnessCatalog[card.latest.harness].displayName+' · '+clip(displayText(card.latest.title),90)
    :card.scanComplete?'No completed conversation found here.':'Run cap sessions to finish searching this project.';
  const lines=[
    ...pairs([['Detected:',card.clients.join(' · ')||'no local harnesses yet'],['This project:',preview]],columns,t.dim),
    ...(frame?['']:[]),
    ...pairs([
      ['cap setup','Connect your installed harnesses'],
      ['cap recall','Collect coding and office chats on this computer'],
      ['cap history "cache"','Find an earlier discussion'],
      ['cap sessions','List recent conversations'],
      ['cap save 1 -t work','Snapshot session 1 as image "work"'],
      ['cap load work --to dsh','Open image "work" in DeepSeek Harness'],
      ['cap --help','Show commands and options'],
    ],columns,t.heading),
  ];
  if(!frame)return ['Agent Capsule',...lines].join('\n');
  return [t.dim('┌ ')+t.heading('Agent Capsule')+t.dim(' v'+version),
    ...lines.map(line=>t.dim('│')+line),t.dim('└')].join('\n');
}
