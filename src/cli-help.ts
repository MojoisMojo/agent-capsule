import {displayText,pairs,theme,wrap,type Display,type Pair as Row} from './cli-ui.ts';
import {remoteSetupNotice,recallUsage,numberedUsage} from './history/hosts.ts';

// Keep the overview brief. Detailed signatures and less common options
// belong to the individual command pages below.
const groups: [string,Row[]][] = [
  ['Core workflow', [
    ['setup', 'Sync integrations to this Capsule version'],
    ['update', 'Check for a release and upgrade Capsule'],
    ['recall, history [text]', 'Find local coding, office, web and SSH chats'],
    ['sessions [-a] [<harness>]', 'List project sessions (-a for all projects)'],
    ['rm <name>', 'Remove a local image name'],
    ['images, image ls|rm|rename', 'List, remove or rename local images'],
    ['save [1|id] [-t name]', 'Save a session or use --from <image> and --share'],
    ['load <name|file> [<harness>]', 'Open an image, archive or URL in a harness'],
    ['export <name> [file.capsule]', 'Write an image to a .capsule file'],
    ['import <file.capsule> [name]', 'Import an archive as a local image'],
    ['move, mv [1|id] <harness>', 'Continue a session in another harness'],
  ]],
  ['Remote & transfer', [
    ['sync <name> --to <target>', 'Copy a saved image, optionally watch its tag'],
    ['remote add|ls|rm', 'Manage global transfer targets'],
    ['push <name> <target>', 'Send an image to a registry, SSH or path'],
    ['pull <name> <target>', 'Fetch an image from a registry, SSH or path'],
    ['serve', 'Run a local Capsule HTTP registry server'],
  ]],
  ['Inspect & share', [
    ['inspect <name|file>', 'Show metadata, turns and included files'],
    ['diff <left> <right>', 'Compare two images'],
    ['audit <name|file>', 'Check for secrets and private paths'],
    ['fork <name>', 'Branch from an existing image'],
  ]],
  ['Maintenance & diagnostics', [
    ['doctor', 'Check integrations and local store health'],
    ['plan', 'Preview file selection and estimated size'],
    ['rebuild', 'Rebuild from recovery.json in a sandbox'],
    ['store gc', 'Remove unreferenced objects'],
    ['store fsck', 'Verify local store integrity'],
    ['store unlock <name>', 'Clear a stale store lock'],
  ]],
];
const examples = ['cap recall','cap history "cache"','cap sessions codex','cap mv 1 dsh',
  'cap save -t login -o login.capsule','cap load login.capsule pi'];

function signatureStyle(t:ReturnType<typeof theme>){
  return (label:string)=>label.replace(/^(\s*)([^<\[]+)?(.*)$/,(_,indent,name,args)=>indent+t.heading(name??'')+t.dim(args));
}

export function renderMainHelp({all=false,columns=80,color}:Display & {all?:boolean}={}){
  const t=theme(color);
  const sections=all?groups:groups.slice(0,2);
  const options:Row[]=[
    ['-h, --help','Show help (add --all for more detail)'],
    ['-v, --version [--json]','Print the CLI version and exit'],
  ];
  const labels=[...sections.flatMap(([,rows])=>rows),...options];
  const signature=signatureStyle(t);
  const lines=[t.heading('Usage:')+' '+t.heading('cap')+' '+t.dim('<command> [options]')];
  for(const [title,rows] of sections){
    lines.push('',t.heading(title+':'),...pairs(rows,columns,signature,labels));
  }
  if(!all)lines.push('',t.heading('Examples:'),...examples.map(example=>'  '+example));
  lines.push('',t.heading('Options:'),...pairs(options,columns,signature,labels),
    ...wrap(all?'Run "cap <command> --help" for detailed options of any command.':
      'Run "cap --help --all" for inspect, share, and maintenance commands.',columns).map(t.dim));
  return lines.join('\n')+'\n';
}

interface CommandHelp {
  summary: string;
  usage: string[];
  arguments?: Row[];
  options?: Row[];
  advanced?: Row[];
  environment?: Row[];
  exampleSetup?: string;
  examples?: string[];
  notes?: string[];
}

const harnesses = 'pi, pi-roam, dsh/deepseek-harness, codex, claude/claude-code, ag/antigravity, t3code';
const receivers = 'pi, pi-roam (text), dsh/deepseek-harness, codex, claude/claude-code, t3code';
const storeOption: Row = ['--store <dir>', 'Override the default local image library'];
const jsonOption: Row = ['--json', 'Print machine-readable JSON'];
const captureJsonOption: Row = ['--json', 'Print JSON and skip interactive confirmation'];
const libraryEnv: Row[] = [
  ['CAPSULE_HOME', 'Capsule data directory (default ~/.capsule)'],
  ['CAPSULE_STORE', 'Override the image library unless --store is given'],
];
const sourceOption: Row = ['--harness <harness>', 'Source: ' + harnesses];
const projectOption: Row = ['--dir <dir>', 'Search this project instead of the current one'];
const selection: Row = ['1|id', 'Row or ID. Default: latest ready session.'];
const includeOption: Row = ['-I, --include <path>', 'Add a relative path (repeatable)'];
const modeOption: Row = [
  '-w, --workspace <mode>',
  'git (save default in repos), used (elsewhere)',
  'none (only -I paths), or all (filtered project files)',
];
const scanOptions: Row[] = [
  ['--resources <dir>', 'Include resources from an external directory'],
  ['--include-ephemeral', 'Also consider caches and build outputs, subject to Git ignore rules'],
  ['--strict-symlinks', 'Fail on links outside the workspace instead of skipping them'],
  ['--verify-all', 'Reread files even if their metadata is unchanged'],
  ['--no-stat-cache', 'Alias for --verify-all'],
];
const captureOptions: Row[] = [
  ['-X, --exclude <path>', 'Exclude a workspace path (repeatable)'],
  ['--pick [1|id]', 'Prompt for a session in a terminal or use the given selection'],
  ['--strict-single', 'Require exactly one eligible session instead of picking the latest'],
  ['--session <file>', 'Read a native session file directly (requires --harness)'],
  ['--leaf <id>', 'Choose a branch tip in the source session'],
  ['--view <file>', 'Read the conversation view from a file containing messages'],
  ['--runtime <source>', 'Read the session with a harness source checkout'],
  ['--allow-active-caller-turn', 'Capture the calling agent through its last completed turn'],
  ['--caller-id <id>', 'Identify the caller with --allow-active-caller-turn'],
  ...scanOptions,
  ['-y, --yes', 'Skip the interactive capture confirmation'],
];
const restoreOptions: Row[] = [
  ['--t3-import-project <id>', 'Authorize project-wide T3 Code import after a matching single-session scan. Without this flag, only scan.'],
  ['--t3-provider <name>', 'Use claude or codex for local --to t3code. Claude sources default to Claude, all others to Codex.'],
  ['--target <harness>', 'Alias for --to'],
  ['--dsh-profile <profile>', 'Choose desktop or web for --to dsh. By default, use the active profile, Desktop when both listen, or the shared queue when neither listens.'],
  ['--isolated-state', 'Keep the session outside the normal harness profile'],
  ['--target-tools <names>', 'Map tools to these comma-separated target names'],
  ['--no-tool-rewrite', 'Preserve original tool names across harnesses'],
];
const exportOptions: Row[] = [
  ['--base <image>', 'Write only the changes with -o. The recipient needs the base image.'],
];
const installRemoteOption: Row = ['--install-remote', 'Accepted for compatibility. SSH setup is automatic.'];

const expectedOption: Row = ['--expected <sha|absent>', 'Require the current digest to match. Use absent to create a new name only.'];

const helpSpecs: Record<string, CommandHelp> = {
  version: {
    summary: 'Print the CLI version and exit.',
    usage: ['cap version [--json]', 'cap --version [--json]'],
    options: [jsonOption],
  },
  update: {
    summary: 'Check for a newer Capsule release. A global CLI can install it and run setup.',
    usage: ['cap update [--latest|--next] [--check] [-y|--yes] [--expected <version>] [--json]'],
    options: [
      ['--latest | --next', 'Select the stable or prerelease channel (defaults to the installed channel)'],
      ['--expected <version>', 'Install only if the channel still points to this exact release'],
      ['--check', 'Only report the available version and upgrade instructions'],
      ['-y, --yes', 'Confirm the global CLI upgrade without prompting'],
      ['--json', 'Return only the check result as JSON'],
    ],
    notes: ['Without a terminal, pass --yes to install. Plugin installations and checkouts receive instructions.'],
  },
  setup: {
    summary: 'Configure all detected harnesses, or choose integrations below.',
    usage: ['cap setup [options]'],
    options: [
      ['--skills', 'Install Codex and Claude Code skills, plus Antigravity and Pi Roam skills when detected'],
      ['--browser [extension-id|disconnect]', 'Show the Chrome extension folder, connect its ID for local import, or disconnect'],
      ['--dsh-profile <profile>', 'Configure DeepSeek Harness for desktop or web'],
      ['--pi', 'Install or upgrade the Pi extension'],
      ['--pi-roam', 'Install the Pi Roam @cap skill, command palette and text receiver plugin'],
      ['--antigravity', 'Install the Antigravity /cap skill'],
    ],
    advanced: [
      ['--dsh-desktop', 'Alias for --dsh-profile desktop. Open DSH Desktop once, then quit it fully before using the bundled CLI.'],
      jsonOption,
    ],
    environment: [libraryEnv[0]],
    examples: ['cap setup', 'cap setup --skills --json'],
    notes: ['With no flags, setup checks detected harnesses, including DSH Desktop and Web independently.',
      'Setup upgrades older enabled DSH and Pi plugins to the CLI version. Disabled plugins stay disabled.'],
  },
  recall: {
    summary: 'Collect coding and office chats from all local accounts. The optional desktop link selects ChatGPT, Gemini and Doubao by default. Open it within 5 minutes in Chrome, Chromium, Edge or Brave. Safari on a Mac supports ChatGPT and Gemini.',
    usage: ['cap recall [--local | --host <alias>] [--harness <clients>]',
      'cap recall --local --harness pi,pi-roam,codex [--json]',
      'cap recall --local --harness pi-roam (--list-authors | --author <id>) [--json]',
      'cap recall export [--index] [-o chats.hcapsule]', 'cap recall import <file>'],
    options: [
      ['--local','Scan this computer without prompting or opening a browser'],
      ['--host <alias>','Add an SSH host (coding clients only). Repeat for more hosts'],
      ['--harness <clients>','Select all or mix names, e.g. codex,workbuddy or chatgpt,gemini'],
      ['--list-authors','List local Pi Roam speakers and counts without saving chats'],
      ['--author <id>','Save just one listed speaker’s main user messages in a new History directory for Recap'],
      ['--local --harness qoder,qodercli','Opt in to local Qoder desktop and CLI history for Recap'],
      ['--safari','Collect web chats in Safari on a Mac without an extension. Enable Develop → Allow JavaScript from Apple Events and keep the terminal open'],
      ['--index','Also index exported chats locally, including office chats'],
      ['-o, --output <file>','Write an unencrypted .hcapsule including indexed web and office imports'],
      jsonOption,
    ],
    examples:['cap recall --local','cap history "cache"','cap recall import export.zip','cap recall import export.zip --harness deepseek'],
    advanced:[
      ['--profile <id>','Limit one office client to a 12-character account ID'],
      ['--list-hosts','List SSH aliases without connecting or collecting'],
      ['--pick-hosts <numbers>', 'Add selected rows from --list-hosts, such as 2,5,9-12'],
      ['--except-hosts <numbers>', 'Add all listed hosts except these rows'],
      ['--list-id <id>', 'Use the listId returned with the numbered choices'],
      ['--all-hosts','Include every concrete SSH alias'],
      ['--on-conflict keep-both','Import a separate copy of changed sessions'],
      ['--web-range since|year|all','Collect changes (default), the past year or all visible web chats'],
      ['--web','Receive one extension preview with a five-minute pairing code'],
      ['diagnose-web','Check sidebar visibility without collecting messages'],
      ['agentsview','Import one web client from an AgentsView database'],
    ],
    environment: [['CAPSULE_HOME', 'History lives under this directory (default ~/.capsule/history)']],
    notes: ['cap '+recallUsage, 'cap '+numberedUsage,
      'Local clients: codex, claude, pi, dsh, antigravity, workbuddy, qwenwork, dumate. SSH scans only the first five. Machine scans skip archives. History is stored locally in plain text.',
      'Name pi-roam explicitly with --local, alone or with other local coding and office clients. Shared sessions can include messages from several people.',
      'Use --harness all for all local clients and an optional web link on a desktop. Selecting chatgpt, gemini or doubao-web opens the browser. Switch the range with Left/Right or F2 when searching.',
      'Use cap recall --harness doubao-web in Chrome, Chromium, Edge or Brave.',
      'Use cap recall --safari --harness gemini --web-range year for the past 12 months in Safari. Allow the terminal to control Safari when prompted.',
      'For a single office account use cap recall --harness workbuddy --profile ID. The JSON receipt lists profileIds. Import Doubao Work or CLI exports with --harness doubao.',
      'cap recall export --harness codex,workbuddy --index includes fresh local chats. Wait for web collection to finish before exporting.',
      'cap recall agentsview <chatgpt|gemini> <sessions.db> [--on-conflict keep-both] includes archived chats.',
      'Import official ChatGPT, Google Takeout or DeepSeek web ZIPs directly. Use deepseek for web exports and dsh for DeepSeek Harness. Extracted JSON, numbered files, Gemini activity HTML and extension previews also work.',
      remoteSetupNotice],
  },
  history: {
    summary:'Browse or search conversations collected by cap recall. Works offline.',
    usage:['cap history [text] [options]','cap history --session <id> [options]','cap history --status [--year YYYY] [--json]'],
    options:[
      ['--status','Check for a local collection today without reading chat text or contacting SSH hosts'],
      ['--session <id>','Read a conversation in original line order'],
      ['--branches <id>','List or search alternate branches of a Pi or Pi Roam conversation by its main History ID'],
      ['--year <YYYY>','Filter by UTC calendar year or count messages by client with --status'],
      ['--since <YYYY-MM-DD>','Include messages from this UTC date'],
      ['--until <YYYY-MM-DD>','Stop before this UTC date'],
      ['--role <role>','List messages by user or assistant'],
      ['--project <name>','Match part of a project folder name'],
      ['--source <name>','Filter by local, SSH alias or imported source ID'],
      ['--harness <id>','Filter by client. Use doubao for both Doubao Work and CLI'],
      ['--include-internal','Include delegated chats and sidechains. Each alternate Pi branch has its own --session ID'],
      ['-n, --limit <n>','Return 1–100 results (default 20)'],
      ['--offset <n>','Skip this many matching results'],
      jsonOption,
    ],
    examples:['cap history','cap history "build error" --role user','cap history --since 2026-03-01 --until 2026-04-01 --json','cap history --status --year 2026'],
    notes:['Search message text with a quoted literal phrase. Matching ignores case. Without a phrase or role, each row shows one session with its title when available and a message preview.',
      'Previous scans are marked when a source was offline or omitted. JSON includes relative paths and one-based line numbers.'],
  },
  sessions: {
    summary: 'List recent main sessions at this workspace and linked worktree roots.',
    usage: ['cap sessions [-a] [<harness>] [-i]'],
    options: [
      ['-a, --all', 'Search all projects instead of the current project'],
      sourceOption,
      ['--grep <text>', 'Search title, first/last message, project, harness or ID'],
      ['-n, --limit <count>', 'Show at most this many rows (default 10, or 20 with -a)'],
      ['--dir <dir>', 'Match project paths, even after deletion (repeatable)'],
      ['-i, --pick', 'Interactively filter and select sessions in a terminal'],
    ],
    advanced: [
      ['--include-internal', 'Also show subagents, sidebar helpers and empty sessions'],
      jsonOption,
    ],
    environment: [['CAPSULE_HOME', 'Stores session list numbering (default ~/.capsule)'],
      ['T3CODE_HOME','T3 Code profile root (default ~/.t3)']],
    examples: ['cap sessions', 'cap sessions -a -n 50', 'cap sessions --harness codex --grep login'],
    notes: [
      'All clients match only the workspace and linked Git worktree roots; subdirectories are not searched.',
      'Use --dir <dir> for an exact path, including a deleted project, or --all to search client histories.',
      'Search ignores case. Use row numbers with save or move in the same terminal. Each new list replaces the numbering.',
      'Running follow-ups use the last completed reply. A first or stopped turn can retain its submitted question. Skipped rows show the reason.',
    ],
  },
  rm: {
    summary:'Remove a local image name. Unreferenced objects remain until GC.',
    usage:['cap rm <name>'],options:[storeOption,jsonOption],
  },
  images: {
    summary: 'List named local images with their digest, creation time and size.',
    usage: ['cap images [options]'],
    options: [storeOption, jsonOption],
    environment: libraryEnv,
    examples: ['cap images', 'cap images --json'],
  },
  image: {
    summary: 'Manage named local images (ls, rm, rename).',
    usage: ['cap image ls', 'cap image rm <name>', 'cap image rename <old> <new> [-f]'],
    arguments: [
      ['ls', 'List saved local images (same as cap images)'],
      ['rm <name>', 'Remove a local image name (same as cap rm <name>)'],
      ['rename <old> <new>', 'Rename a local image reference without copying objects'],
    ],
    options: [
      ['-f, --force', 'Overwrite <new> if an image with that name already exists (rename only)'],
      storeOption,
      jsonOption,
    ],
    environment: libraryEnv,
    examples: ['cap image ls', 'cap image rename draft-1 shipped', 'cap image rm old-draft'],
    notes: ['cap images and cap rm <name> remain top-level shortcuts.'],
  },
  save: {
    summary: 'Save a session as a local image. Use -o to also write a file.',
    usage: ['cap save [1|id|--from <image>|-i] [-t <name>] [-o <file>] [options]'],
    arguments: [selection],
    options: [
      ['--share', 'Preset text / none / auto / remap, overridable below'],
      ['-c, --chat <depth>', 'text, calls (results omitted), full (default)'],
      ['-w, --workspace <mode>', 'git (save default in repos), used (elsewhere), none, all'],
      ['-s, --skills <mode>', 'none, local (default), auto (+ global skills read)'],
      ['-p, --paths <mode>', 'keep (default), remap project and home, mask personal'],
      ['--turns <list>', 'One-based turns and ranges such as 1,3-5'],
      ['-I, --include <path>', 'Add files even with -w none. Use -X to exclude.'],
      ['--dir <dir>', 'Match a current or deleted project'],
    ],
    advanced: [
      ['--from <image>', 'Derive from saved content only, by local name or digest'],
      ['-t, --tag <name>', 'Name the image. Default: project and time. Alias: --ref'],
      ['-o, --out <file>', 'Write a .capsule archive to an unused path'],
      ['-i','Choose sessions and all four content options interactively'],
      sourceOption,
      ['-n <N>','Select rows 1 through N from the last list'],
      ['-rn, --recent <N>','Select the latest N ready sessions'],
      ['-f, --force','Replace an existing archive'],
      ...captureOptions, ...exportOptions, storeOption, captureJsonOption],
    environment: libraryEnv,
    exampleSetup: 'cap sessions',
    examples: ['cap save 1 -t fix-login', 'cap save --from fix-login --share -t lesson -o a.capsule'],
    notes: [
      'Git saves local commits, patches and filtered untracked files. Restore needs the base commit in a clean clone or at the saved origin. Use -w all for offline backups.',
      'With -X, -s none or path rewriting, Git saves patches against HEAD and omits local commit bundles. Restore needs that HEAD.',
      'Used keeps files referenced by tools. Select project rules and skills independently with -s.',
      'Run cap plan to preview file selection. Git ignore rules and cache exclusions apply by default.',
      'Local saves normally run without confirmation. With --share, Capsule checks the final contents and groups warnings and name conflicts into one choice.',
      'Without --turns, text shares keep answered exchanges. Default --share masks personal home names, repository links and long hex IDs in chat. Explicit -p uses only that path mode.',
      'Use cap audit <name|file> for details. Review the text before sending it.',
      'Use --session with --harness to select a native log file. For T3 Code, select a thread by number or ID.',
      'T3 Code uses text history unless a complete Claude or Codex log is verified. Task folders omit files and skills.',
    ],
  },
  load: {
    summary: 'Open a new session. Run from the original project by default.',
    usage: ['cap load <name|file|url> [<harness>] [options]'],
    arguments: [['name|file|url', 'Local image name or digest, .capsule file or direct HTTP(S) archive URL']],
    options: [
      ['--to <harness>', receivers + ' (prefer installed source)'],
      ['-d, --into <dir>', 'Create a workspace or apply a Git delta to a clean clone at its base.'],
      ['-i, --pick', 'Select collection members (default: restore all)'],
      ['--here', 'Use this project. Git deltas require a clean matching checkout.'],
      ['--attach <dir>', 'Add files to an existing project. Stop on conflicts.'],
    ],
    advanced: [
      [
        '--on-conflict <action>',
        'With --attach, choose how to handle project files.',
        'fail (default) — Stop on conflicts',
        'backup — Back up files before replacing them',
        'skip-workspace — Skip project files, keep setup files',
      ],
      ['--in-place', 'Alias for --here'],
      ['--ref <name>', 'Name the local image when importing a file or URL'],
      expectedOption, ...restoreOptions, storeOption, jsonOption,
    ],
    environment: libraryEnv,
    exampleSetup: 'cap save -t fix-login -o fix-login.capsule',
    examples: ['cap load fix-login --to claude', 'cap load ./fix-login.capsule --to codex --into ./review'],
    notes: [
      'By default, run from the original project or a related worktree. For a different project, choose --here, --into or --attach.',
      'Names take priority over files. Use ./ to force a file. A number selects an image name, never a session row.',
      'Legacy .agb archives are also accepted.',
      'Use --to antigravity with --attach for skills and rules only. It does not create a session.',
    ],
  },
  export: {
    summary: 'Write a self-contained archive from an existing local image.',
    usage: ['cap export <name> [file.capsule] [options]'],
    arguments: [['name', 'Image name or digest from cap images']],
    options: [['-o, --out <file>', 'Default ./<name>.capsule'],['-f, --force','Replace an existing archive']],
    advanced: [...exportOptions, storeOption, jsonOption],
    environment: libraryEnv,
    exampleSetup: 'cap save -t fix-login',
    examples: ['cap export fix-login -o fix-login.capsule'],
  },
  import: {
    summary: 'Add an archive to cap images. Use cap load to start a session.',
    usage: ['cap import <file.capsule> [name] [options]'],
    arguments: [['file.capsule', 'Local .capsule or legacy .agb archive']],
    options: [['--ref <name>', 'Default to filename stem, append -2, -3 on collision'],['-f, --force','Replace an existing name']],
    advanced: [
      ['-i, --input <file>', 'Supply the archive here instead of as a positional argument'],
      expectedOption, storeOption, jsonOption,
    ],
    environment: libraryEnv,
    exampleSetup: 'cap save -t fix-login -o fix-login.capsule',
    examples: ['cap import fix-login.capsule', 'cap import fix-login.capsule --ref copy'],
    notes: ['An incremental archive requires its base image in the same library.'],
  },
  move: {
    summary: 'Continue locally. For remote transfers use push and load.',
    usage: ['cap mv <1|id> <harness> [options]', 'cap move --image <name> --to <harness> [options]'],
    arguments: [selection],
    options: [
      ['--to <harness>', 'Target: ' + receivers],
      ['-d, --into <dir>', 'Existing project: history only (default: source project)', 'New directory: include workspace files by default'],
      ['--image <name>', 'Use a saved image instead of capturing a session'],
      sourceOption, projectOption,
    ],
    advanced: [
      ['--here, --in-place', 'Receive history in the current project instead of the source project'],
      ['--host <ssh-url>', 'Legacy move only. Send to a remote host over SSH (requires --into)'],
      ['--from <ssh-url>', 'Legacy move only. Restore a remote --image locally (requires --into)'],
      ['--ref <name>', 'Name the captured or transferred image'],
      expectedOption, modeOption, includeOption, ['--parent <image>', 'Set the parent for a full snapshot'], ...captureOptions, ...restoreOptions, storeOption, captureJsonOption,
    ],
    environment: libraryEnv,
    exampleSetup: 'cap sessions',
    examples: ['cap move 1 --to pi', 'cap mv --to codex --into ./handoff'],
    notes: [
      'Capture options apply to live sessions only. An existing project only accepts --workspace none.',
      'Use --expected for transfers over SSH.',
    ],
  },
  remote: {
    summary:'Manage global transfer targets in ~/.capsule/config.json.',
    usage:['cap remote add <name> <url-or-path>','cap remote ls','cap remote rm <name>'],
    options:[jsonOption],environment:libraryEnv,
    notes:['Use ssh://host for the remote default library. Relative paths are resolved when added.'],
  },
  push: {
    summary: 'Copy a local image to another library or registry.',
    usage: ['cap push <name> <target> [options]', 'cap push <name> --to <target> [options]'],
    arguments: [['name', 'Local image name or digest from cap images']],
    options: [
      ['ssh://host[/path]', 'Default remote library or explicit library path. Use cap load to restore a project.'],
      ['--to <target>', 'Alias, SSH Host, user@host, URL or explicit path'],
      ['--ref <name>', 'Set a different image name at the destination'],
      installRemoteOption,
    ],
    advanced: [
      expectedOption,
      storeOption, jsonOption,
    ],
    environment: [...libraryEnv, ['CAPSULE_REGISTRY_TOKEN', 'Bearer token for HTTP registry access']],
    exampleSetup: 'cap save -t fix-login',
    examples: ['cap push fix-login --to ../shared'],
    notes: [remoteSetupNotice, 'Use an explicit path such as ./shared for a local directory.'],
  },
  pull: {
    summary: 'Copy an image into the local library. Use cap load to open it.',
    usage: ['cap pull <name> <target> [options]', 'cap pull <name> --from <source> [options]'],
    arguments: [['name', 'Name or digest of an image already saved in the source library']],
    options: [
      ['ssh://host[/path]', 'Default remote library or explicit library path. Use cap load to restore a project.'],
      ['--from <source>', 'Alias, SSH Host, user@host, URL or explicit path'],
      ['--ref <name>', 'Set a different local image name'],
      installRemoteOption,
    ],
    advanced: [expectedOption, storeOption, jsonOption],
    environment: [...libraryEnv, ['CAPSULE_REGISTRY_TOKEN', 'Bearer token for HTTP registry access']],
    exampleSetup: 'cap push fix-login --to ../shared',
    examples: ['cap pull fix-login --from ../shared --ref copy'],
    notes: [remoteSetupNotice, 'Save the source image with cap save first.'],
  },
  serve: {
    summary: 'Serve the local image library over HTTP until Ctrl+C.',
    usage: ['cap serve [options]'],
    options: [
      ['--host <host>', 'Listen on this address (default 127.0.0.1)'],
      ['--port <port>', 'Listen on this TCP port (default 8787, 0 picks a free port)'],
      storeOption,
    ],
    advanced: [jsonOption],
    environment: [
      ...libraryEnv,
      ['CAPSULE_REGISTRY_READ_TOKEN', 'Require this bearer token for reads'],
      ['CAPSULE_REGISTRY_WRITE_TOKEN', 'Require this bearer token for writes'],
    ],
    examples: ['cap serve', 'cap serve --port 0'],
  },
  // Compatibility commands stay out of both overviews.
  sync: {
    summary: 'Copy a saved image without changing its content or digest.',
    usage: ['cap sync <name> --to <target> [options]', 'cap sync <name> --from <ssh-url> [options]'],
    options: [
      ['--to <target>', 'Send to an SSH endpoint or local library directory'],
      ['--from <ssh-url>', 'Pull once from an SSH endpoint'],
      ['--ref <name>', 'Set the destination image name'],
      ['--watch', 'Keep sending changes until interrupted'],
      ['--interval <ms>', 'Wait between checks with --watch (default 1000, minimum 100)'],
    ],
    advanced: [expectedOption, storeOption, jsonOption],
    notes: ['Use --expected only with SSH. Run cap save first to capture a session.'],
  },
  grab: {
    summary: 'Legacy handoff command. Use cap move or cap load.',
    usage: ['cap grab <number|project|file.capsule> --to <harness> [options]'],
    options: [
      ['--to <harness>', 'Receiving harness: ' + receivers],
      ['--pick <id>', 'Select a session by ID in the specified project'],
    ],
    advanced: [storeOption, jsonOption],
  },
  clone: {
    summary: 'Legacy restore command. Use cap pull followed by cap load.',
    usage: ['cap clone <name> --from <registry> --into <dir> [options]', 'cap clone <url> --into <dir> [options]'],
    options: [
      ['--from <registry>', 'HTTP(S) registry to query for a named image'],
      ['-d, --into <dir>', 'Create a new workspace at an unused path'],
      ['--to <harness>', 'Receiving harness: ' + receivers],
    ],
    advanced: [
      ['--target <harness>', 'Alias for --to'],
      ['--ref <name>', 'Choose the local name for the downloaded image'],
      expectedOption, storeOption, jsonOption,
    ],
  },
  migrate: {
    summary: 'Legacy session transfer. Use cap move.',
    usage: ['cap migrate [name] --to <target> [options]'],
    options: [
      ['--to <target>', 'Receiving harness, SSH endpoint or local library directory'],
      ['-d, --into <dir>', 'Destination project (required for SSH and library transfers)'],
      ['--target <harness>', 'Receiving harness for SSH or library transfers: ' + receivers],
      sourceOption,
    ],
    advanced: [
      ['--from <ssh-url>', 'Pull a named image over SSH instead of sending one'],
      ['--ref <name>', 'Set the destination image name'],
      expectedOption,
      ['--target-tools <names>', 'Map tools to this comma-separated list of target names'],
      ['--no-tool-rewrite', 'Preserve original tool names across harnesses'],
      storeOption, jsonOption,
    ],
  },
  doctor: {
    summary: 'Check harness versions, integrations and local image integrity.',
    usage: ['cap doctor [options]'],
    options: [['--report, --log','Print diagnostics and recent logs for a bug report'],
      ['-n, --limit <count>','Log entries and errors per report (default 30, max 200)'],storeOption, jsonOption],
  },
  inspect: {
    summary: 'Show metadata, tools, turn count and workspace file count.',
    usage: ['cap inspect <name|file> [options]'],
    arguments: [['name|file', 'Local image name, digest or .capsule/.agb archive']],
    options: [storeOption, jsonOption],
    exampleSetup: 'cap save -t fix-login -o fix-login.capsule',
    examples: ['cap inspect fix-login', 'cap inspect ./fix-login.capsule'],
  },
  diff: {
    summary: 'Compare turns, tools, skills and workspace files in two images.',
    usage: ['cap diff <left> <right> [options]'],
    arguments: [
      ['left', 'Starting local image name or digest'],
      ['right', 'Second image to check for additions, removals and edits'],
    ],
    options: [storeOption, jsonOption],
    exampleSetup: 'cap fork fix-login --ref experiment',
    examples: ['cap diff fix-login experiment'],
  },
  'audit': {
    summary: 'Check for secrets and private paths. Findings cause exit code 1.',
    usage: ['cap audit <name|file> [options]'],
    arguments: [['name|file', 'Local image name, digest or .capsule/.agb archive']],
    options: [
      jsonOption,
      ['--deny-terms <file>', 'Also flag terms listed one per line or as a JSON array'],
      storeOption,
    ],
    exampleSetup: 'cap save -t fix-login -o fix-login.capsule',
    examples: ['cap audit ./fix-login.capsule'],
  },
  fork: {
    summary: 'Create a child image without starting a new harness session.',
    usage: ['cap fork <name> [--ref <new-name>]'],
    arguments: [['name', 'Parent image name or digest']],
    options: [
      jsonOption,
      ['--ref <name>', 'Name the child in cap images. Omit to get an unnamed image.'],
      storeOption,
    ],
    exampleSetup: 'cap save -t fix-login',
    examples: ['cap fork fix-login --ref experiment'],
  },
  plan: {
    summary: 'Preview workspace selection and size without saving an image.',
    usage: ['cap plan [options]'],
    options: [
      ['--dir <dir>', 'Inspect this project instead of the current one'],
      modeOption, includeOption,
      ['--estimate-cas', 'Read file contents to estimate extra storage after deduplication'],
    ],
    advanced: [
      jsonOption,
      ['--large-file-bytes <n>', 'Report files at or above this size (default 64 MiB)'],
      ...scanOptions, storeOption,
    ],
    examples: ['cap plan', 'cap plan --workspace used --estimate-cas'],
    notes: ['The default scan uses metadata. --verify-all and --no-stat-cache require --estimate-cas.'],
  },
  rebuild: {
    summary: 'Run rebuild steps from a recovery receipt and verify outputs.',
    usage: ['cap rebuild --recovery <file> --sandbox'],
    options: [
      ['--recovery <file>', 'Path to recovery.json for a restored workspace'],
      ['--sandbox', 'Required to allow the declared commands to run in a sandbox'],
    ],
    notes: process.platform==='win32' ? [
      'Requires the optional Windows SRT backend (alpha). See INSTALL.md for one-time setup with windows-install --skip-profile-grant.',
      'Run only trusted rebuilds. Use commands installed on Windows. Capsule never starts an unsandboxed fallback.',
    ] : [],
  },
  store: {
    summary: 'Check or maintain a local image library.',
    usage: ['cap store gc [options]', 'cap store fsck [options]', 'cap store unlock <name> [options]'],
    arguments: [
      ['gc', 'Delete unreferenced objects. Preview with --dry-run first.'],
      ['fsck', 'Verify stored objects and report integrity problems'],
      ['unlock <name>', 'Clear a stale lock on an image name'],
    ],
    options: [
      ['--dry-run', 'Preview gc without deleting anything'],
      storeOption,
    ],
    advanced: [
      jsonOption,
      ['--prune-incoming', 'Also remove abandoned incoming transfers during gc'],
      ['--force-unknown', 'Allow unlock when the lock owner cannot be identified'],
    ],
    examples: ['cap store gc --dry-run', 'cap store fsck'],
  },
};

export function shortUsage(name:string){
  return Object.hasOwn(helpSpecs,name)?helpSpecs[name].usage[0]:undefined;
}

export function commandHelp(name:string, all=false, columns=80, color=false):string {
  const spec=Object.hasOwn(helpSpecs,name)?helpSpecs[name]:undefined;
  if(!spec)return 'No help is available for "' + displayText(name) + '".\n\n'+renderMainHelp({columns,color});
  const t=theme(color);
  const lines=wrap(`cap ${name} — ${spec.summary}`,columns,'','  ');
  lines[0]=lines[0].replace('cap '+name,t.heading('cap '+name));
  const labels=[spec.arguments,spec.options,...(all?[spec.advanced,spec.environment]:[])].flatMap(rows=>rows??[]);
  function table(title:string,rows?:Row[]){
    if(rows?.length)lines.push('',t.heading(title+':'),...pairs(rows,columns,signatureStyle(t),labels));
  }

  lines.push('',t.heading('Usage:'));
  for(const usage of spec.usage)lines.push(...wrap(usage,columns,'  ','    ').map(line=>line.replace(/<[^>]+>|\[[^\]]+\]/g,t.dim)));
  table('Arguments',spec.arguments);
  table('Options',spec.options);
  if(spec.examples?.length){
    // Preserve each command as one line for copying, even in a narrow terminal.
    const heading=spec.exampleSetup?`Examples (after ${spec.exampleSetup}):`:'Examples:';
    lines.push('',spec.exampleSetup?t.heading('Examples')+t.dim(heading.slice(8)):t.heading(heading),...spec.examples.map(example=>'  '+example));
  }
  if(all){
    table('Advanced options',spec.advanced);
    table('Environment',spec.environment);
    if(spec.notes?.length){
      lines.push('',t.heading('Notes:'));
      for(const note of spec.notes)lines.push(...wrap(note,columns,'  '));
    }
  }else if(spec.advanced || spec.environment || spec.notes){
    lines.push('',t.dim(`More: cap ${name} --help --all`));
  }
  return lines.join('\n')+'\n';
}
