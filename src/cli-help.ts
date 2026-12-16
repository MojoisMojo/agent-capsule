// Three help layers: one-screen overview, grouped command list, and per-command
// usage. Keep the overview free of maintenance vocabulary so a new user can
// finish the core handoff loop without scanning implementation details.
const globalOptions = `Options:
  -v, --version [--json]               Print the CLI version and exit`;

export const mainHelp = `Usage: cap <command> [options]

Core workflow:
  setup                                Configure installed coding agents and check status
  sessions [-a] [--harness <id>] [--grep <text>]   List active sessions in this workspace (or all with -a)
  images                               List saved session images
  save [1|id] <name> [-o <file.capsule>]  Snapshot a live session into an image, optionally exporting it
  load <name|file|url> --to <id>       Open an image, .capsule file, or URL in target agent
  export <name> -o <file.capsule>      Export an existing image to a .capsule file
  import <file.capsule>                Import a .capsule file as an image
  move, mv [1|id] --to <id>            Move a live session directly to another agent

Remote & transfer:
  push <name> --to <target>            Push an image to an HTTP registry, SSH host, or path
  pull <name> --from <source>          Pull an image from an HTTP registry, SSH host, or path
  serve                                Run a local Capsule HTTP registry server

Examples:
  cap sessions --harness codex
  cap save 1 fix-login
  cap export fix-login -o fix-login.capsule
  cap load fix-login.capsule --to pi
  cap mv 1 --to dsh
  cap push fix-login --to ../shared

${globalOptions}

Run "cap --help --all" for inspect, share, and maintenance commands.
`;

export const allHelp = `Usage: cap <command> [options]

Core workflow:
  setup                                Configure installed coding agents and check status
  sessions                             List active sessions (--harness, --workspace, --grep, -a)
  images                               List saved session images
  save [1|id] <name>                   Snapshot a live session into an image (-o also exports)
  load <name|file|url> --to <id>       Open an image, .capsule file, or URL in target agent
  export <name> -o <file.capsule>      Export an existing image (--base for delta)
  import <file.capsule>                Import a .capsule file as an image
  move, mv [1|id] --to <id>            Move a live session directly to another agent

Remote & transfer:
  push <name> --to <target>            Push an image to an HTTP registry, SSH host, or path
  pull <name> --from <source>          Pull an image from an HTTP registry, SSH host, or path
  serve                                Run a local Capsule HTTP registry server

Inspect & share:
  inspect <name|file>                  Show image metadata, turns, and included files
  diff <left> <right>                  Compare two capsule images
  distill <name>                       Extract selected turns or skeleton workspace for sharing
  audit-share <name|file>              Scan an image or .capsule for secrets and private paths
  fork <name>                          Create a new branch reference from an existing image

Maintenance & diagnostics:
  doctor                               Run detailed integration and store health checks
  plan                                 Preview captured files and estimated store size
  rebuild                              Rebuild a session from recovery.json in sandbox mode
  store gc                             Remove unreferenced objects from local store
  store fsck                           Verify integrity of local store objects
  store unlock <name>                  Clear a stale store lock

${globalOptions}

Run "cap <command> --help" for detailed options of any command.
`;

type Row = [label: string, description: string, ...details: string[]];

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

const harnesses = 'pi, dsh, codex, claude, antigravity';
const receivers = 'pi, dsh, codex, claude';
const storeOption: Row = ['--store <dir>', 'Override the default local image library'];
const jsonOption: Row = ['--json', 'Print machine-readable JSON'];
const captureJsonOption: Row = ['--json', 'Print JSON and skip interactive confirmation'];
const libraryEnv: Row[] = [
  ['CAPSULE_HOME', 'Capsule data directory (default ~/.capsule)'],
  ['CAPSULE_STORE', 'Override the image library unless --store is given'],
];
const sourceOption: Row = ['--harness <id>', 'Source client: ' + harnesses];
const projectOption: Row = ['--workspace <dir>', 'Search this project instead of the current one'];
const selection: Row = ['1|id', 'Number from the last cap sessions in this terminal or a unique ID prefix. Default: latest ready session.'];
const includeOption: Row = ['--include <path>', 'Add a relative path (skeleton only, repeatable)'];
const modeOption: Row = [
  '--workspace-mode <mode>',
  'full (default) — Filtered project files and Git',
  'skeleton — Project instructions and skills',
  'none — No workspace files or Git history',
];
const scanOptions: Row[] = [
  ['--resources <dir>', 'Include resources from an external directory'],
  ['--include-ephemeral', 'Also consider caches and build outputs, subject to Git ignore rules'],
  ['--strict-symlinks', 'Fail on links outside the workspace instead of skipping them'],
  ['--verify-all', 'Reread files even if their metadata is unchanged'],
  ['--no-stat-cache', 'Alias for --verify-all'],
];
const captureOptions: Row[] = [
  ['--pick [1|id]', 'Prompt for a session in a terminal or use the given selection'],
  ['--strict-single', 'Require exactly one eligible session instead of picking the latest'],
  ['--session <file>', 'Read a native session file directly (requires --harness)'],
  ['--leaf <id>', 'Choose a branch tip in the source session'],
  ['--parent <image>', 'Set the parent for a full snapshot instead of the previous image'],
  ['--view <file>', 'Read the conversation view from a file containing messages'],
  ['--runtime <source>', 'Read the session with a client source checkout'],
  ['--allow-active-caller-turn', 'Capture the calling agent through its last completed turn'],
  ['--caller-id <id>', 'Identify the caller with --allow-active-caller-turn'],
  ...scanOptions,
  ['-y, --yes', 'Skip the interactive capture confirmation'],
];
const restoreOptions: Row[] = [
  ['--target <id>', 'Alias for --to'],
  ['--dsh-profile <profile>', 'Choose desktop or web for --to dsh. By default, use the active profile, Desktop when both listen, or the shared queue when neither listens.'],
  ['--isolated-state', 'Keep the session outside the normal client profile'],
  ['--target-tools <names>', 'Map tools to these comma-separated target names'],
  ['--no-tool-rewrite', 'Preserve original tool names across clients'],
];
const exportOptions: Row[] = [
  ['--base <image>', 'Write only the changes with -o. The recipient needs the base image.'],
  ['--public', 'Block export with -o if the share audit finds private data'],
  ['--deny-terms <file>', 'With --public, also reject terms listed one per line or as a JSON array'],
];
const expectedOption: Row = ['--expected <sha|absent>', 'Require the current digest to match. Use absent to create a new name only.'];

const helpSpecs: Record<string, CommandHelp> = {
  version: {
    summary: 'Print the CLI version and exit.',
    usage: ['cap version [--json]', 'cap --version [--json]'],
    options: [jsonOption],
  },
  setup: {
    summary: 'Configure all detected clients, or choose integrations below.',
    usage: ['cap setup [options]'],
    options: [
      ['--skills', 'Install skills without changing plugin registrations'],
      ['--dsh-profile <profile>', 'Configure DeepSeek Harness for desktop or web'],
      ['--pi', 'Install the Pi extension'],
      ['--antigravity', 'Install the Antigravity /cap skill'],
    ],
    advanced: [
      ['--dsh-desktop', 'Alias for --dsh-profile desktop. Open DSH Desktop once, then quit it fully before using the bundled CLI.'],
      jsonOption,
    ],
    environment: [libraryEnv[0]],
    examples: ['cap setup', 'cap setup --skills --json'],
    notes: ['With no flags, setup checks detected clients, including DSH Desktop and Web independently.'],
  },
  sessions: {
    summary: 'List recent main sessions in this project and related worktrees.',
    usage: ['cap sessions [options]'],
    options: [
      ['-a, --all', 'Search all projects instead of the current project'],
      sourceOption,
      ['--grep <text>', 'Search title, first/last message, project, client or ID'],
      ['-n, --limit <count>', 'Show at most this many rows (default 10, or 20 with -a)'],
      ['--workspace <dir>', 'Search one project (repeatable, incompatible with -a)'],
    ],
    advanced: [
      ['--include-internal', 'Also show subagents, sidebar helpers and empty sessions'],
      jsonOption,
    ],
    environment: [['CAPSULE_HOME', 'Stores session list numbering (default ~/.capsule)']],
    examples: ['cap sessions', 'cap sessions -a -n 50', 'cap sessions --harness codex --grep login'],
    notes: [
      'Search ignores case. Use row numbers with save or move in the same terminal. Each new list replaces the numbering.',
      'Skipped sessions stay visible with the reason capture is blocked.',
    ],
  },
  images: {
    summary: 'List named local images with their digest, creation time and size.',
    usage: ['cap images [options]'],
    options: [storeOption, jsonOption],
    environment: libraryEnv,
    examples: ['cap images', 'cap images --json'],
  },
  save: {
    summary: 'Save a session as a local image. Use -o to also write a file.',
    usage: ['cap save [1|id] <name> [options]'],
    arguments: [selection, ['name', 'Local image name to create or update']],
    options: [
      ['-o, --out <file>', 'Write a .capsule archive to an unused path'],
      sourceOption,
      projectOption,
      modeOption,
      includeOption,
    ],
    advanced: [...captureOptions, ...exportOptions, storeOption, captureJsonOption],
    environment: libraryEnv,
    exampleSetup: 'cap sessions',
    examples: ['cap save 1 fix-login', 'cap save notes -o notes.capsule --workspace-mode skeleton'],
    notes: [
      'Run cap plan to preview file selection. Git ignore rules and cache exclusions apply by default.',
      'Skills can travel as resources even with --workspace-mode none.',
      'Use --session with --harness instead of a row number or ID.',
    ],
  },
  load: {
    summary: 'Open a new session. Run from the original project by default.',
    usage: ['cap load <name|file|url> [options]'],
    arguments: [['name|file|url', 'Local image name or digest, .capsule file or direct HTTP(S) archive URL']],
    options: [
      ['--to <id>', receivers + ' (default: source client)'],
      ['--into <dir>', 'Create a workspace at an unused path under an existing directory.'],
      ['--here', 'Use this project and keep its files.'],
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
    exampleSetup: 'cap save fix-login -o fix-login.capsule',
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
    usage: ['cap export <name> -o <file.capsule> [options]'],
    arguments: [['name', 'Image name or digest from cap images']],
    options: [['-o, --out <file>', 'Write to an unused path (.capsule or legacy .agb)']],
    advanced: [...exportOptions, storeOption, jsonOption],
    environment: libraryEnv,
    exampleSetup: 'cap save fix-login',
    examples: ['cap export fix-login -o fix-login.capsule'],
  },
  import: {
    summary: 'Add an archive to cap images. Use cap load to start a session.',
    usage: ['cap import <file.capsule> [options]'],
    arguments: [['file.capsule', 'Local .capsule or legacy .agb archive']],
    options: [['--ref <name>', 'Override the name derived from the archive filename']],
    advanced: [
      ['-i, --input <file>', 'Supply the archive here instead of as a positional argument'],
      expectedOption, storeOption, jsonOption,
    ],
    environment: libraryEnv,
    exampleSetup: 'cap save fix-login -o fix-login.capsule',
    examples: ['cap import fix-login.capsule', 'cap import fix-login.capsule --ref copy'],
    notes: ['An incremental archive requires its base image in the same library.'],
  },
  move: {
    summary: 'Continue in another client. The source session stays intact.',
    usage: ['cap move [1|id] --to <id> [options]', 'cap move --image <name> --to <id> [options]'],
    arguments: [selection],
    options: [
      ['--to <id>', 'Required target client: ' + receivers],
      ['--into <dir>', 'Existing project: history only (default: source project)', 'New directory: include workspace files by default'],
      ['--image <name>', 'Use a saved image instead of capturing a session'],
      sourceOption, projectOption,
    ],
    advanced: [
      ['--here, --in-place', 'Receive history in the current project instead of the source project'],
      ['--host <ssh-url>', 'Send to a remote host over SSH (requires --into)'],
      ['--from <ssh-url>', 'Restore a remote --image locally (requires --into)'],
      ['--ref <name>', 'Name the captured or transferred image'],
      expectedOption, modeOption, includeOption, ...captureOptions, ...restoreOptions, storeOption, captureJsonOption,
    ],
    environment: libraryEnv,
    exampleSetup: 'cap sessions',
    examples: ['cap move 1 --to pi', 'cap mv --to codex --into ./handoff'],
    notes: [
      'Capture options apply to live sessions only. An existing project only accepts --workspace-mode none.',
      'Use --expected for transfers over SSH.',
    ],
  },
  push: {
    summary: 'Copy a local image to another library or registry.',
    usage: ['cap push <name> --to <target> [options]'],
    arguments: [['name', 'Local image name or digest from cap images']],
    options: [
      ['--to <target>', 'Destination directory, ssh:// endpoint or HTTP(S) registry'],
      ['--ref <name>', 'Set a different image name at the destination'],
    ],
    advanced: [
      expectedOption,
      ['--public', 'Block HTTP registry uploads that fail the share audit'],
      ['--deny-terms <file>', 'With --public, also reject terms in a text file or JSON array'],
      storeOption, jsonOption,
    ],
    environment: [...libraryEnv, ['CAPSULE_REGISTRY_TOKEN', 'Bearer token for HTTP registry access']],
    exampleSetup: 'cap save fix-login',
    examples: ['cap push fix-login --to ../shared'],
    notes: ['Use an explicit path such as ./shared for a local directory. Only HTTP registry pushes support --public.'],
  },
  pull: {
    summary: 'Copy an image into the local library. Use cap load to open it.',
    usage: ['cap pull <name> --from <source> [options]'],
    arguments: [['name', 'Image name or digest in the source library']],
    options: [
      ['--from <source>', 'Source directory, ssh:// endpoint or HTTP(S) registry'],
      ['--ref <name>', 'Set a different local image name'],
    ],
    advanced: [expectedOption, storeOption, jsonOption],
    environment: [...libraryEnv, ['CAPSULE_REGISTRY_TOKEN', 'Bearer token for HTTP registry access']],
    exampleSetup: 'cap push fix-login --to ../shared',
    examples: ['cap pull fix-login --from ../shared --ref copy'],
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
  pack: {
    summary: 'Legacy capture command. Use cap save or cap export.',
    usage: ['cap pack [name] [-o <file.capsule>] [options]'],
    arguments: [['name', 'Image name (defaults to the project name with -latest)']],
    options: [
      ['-o, --out <file>', 'Export the image to a new archive'],
      sourceOption, projectOption, modeOption, includeOption,
    ],
    advanced: [
      ['--ref <name>', 'Specify the image name when omitted from the command'],
      ...captureOptions, ...exportOptions, storeOption, jsonOption,
    ],
    notes: ['With a name, -o and no live sessions, pack can export an existing image. Use cap export to request that explicitly.'],
  },
  eject: {
    summary: 'Legacy handoff command. Use cap move.',
    usage: ['cap eject [image] --to <id> [options]', 'cap eject <image> --from <ssh-url> --into <dir> [options]'],
    options: [
      ['--to <target>', 'Receiving client, SSH endpoint or local library directory'],
      ['--into <dir>', 'Destination project (required for SSH and library transfers)'],
      ['--from <ssh-url>', 'Pull an image over SSH before restoring it locally'],
      sourceOption,
    ],
    advanced: [
      ['--target <id>', 'Receiving client for a library or SSH transfer: ' + receivers],
      ['--ref <name>', 'Choose the destination image name'],
      expectedOption, ...captureOptions, storeOption, jsonOption,
      ['--isolated-state', 'Restore separately from the normal client profile'],
      ['--target-tools <names>', 'Map tools to this comma-separated list of target names'],
      ['--no-tool-rewrite', 'Preserve original tool names across clients'],
    ],
  },
  sync: {
    summary: 'Legacy library transfer. Use cap push or cap pull.',
    usage: ['cap sync [name] --to <target> [options]', 'cap sync <name> --from <ssh-url> [options]'],
    options: [
      ['--to <target>', 'Send to an SSH endpoint or local library directory'],
      ['--from <ssh-url>', 'Pull once from an SSH endpoint'],
      ['--ref <name>', 'Set the destination image name'],
      ['--watch', 'Keep sending changes until interrupted'],
      ['--interval <ms>', 'Wait between checks with --watch (default 1000, minimum 100)'],
    ],
    advanced: [expectedOption, sourceOption, projectOption, ...captureOptions, storeOption, jsonOption],
    notes: ['Omit the image name to capture a session for upload. Use --expected only with SSH.'],
  },
  grab: {
    summary: 'Legacy handoff command. Use cap move or cap load.',
    usage: ['cap grab <number|project|file.capsule> --to <id> [options]'],
    options: [
      ['--to <id>', 'Receiving client: ' + receivers],
      ['--pick <id>', 'Select a session by ID in the specified project'],
    ],
    advanced: [storeOption, jsonOption],
  },
  recent: {
    summary: 'List the last 12 sessions across projects. Prefer cap sessions -a.',
    usage: ['cap recent [options]'],
    options: [['-n, --limit <count>', 'Change how many sessions are shown'], jsonOption],
  },
  bundle: {
    summary: 'Legacy archive commands. Use cap export or cap import.',
    usage: ['cap bundle create <name> -o <file.capsule> [options]', 'cap bundle unbundle <file.capsule> [options]'],
    options: [
      ['-o, --output <file>', 'Write a new archive with create'],
      ['--ref <name>', 'Name the image imported by unbundle'],
    ],
    advanced: [...exportOptions, expectedOption, storeOption, jsonOption],
  },
  clone: {
    summary: 'Legacy restore command. Use cap pull followed by cap load.',
    usage: ['cap clone <name> --from <registry> --into <dir> [options]', 'cap clone <url> --into <dir> [options]'],
    options: [
      ['--from <registry>', 'HTTP(S) registry to query for a named image'],
      ['--into <dir>', 'Create a new workspace at an unused path'],
      ['--to <id>', 'Receiving client: ' + receivers],
    ],
    advanced: [
      ['--target <id>', 'Alias for --to'],
      ['--ref <name>', 'Choose the local name for the downloaded image'],
      expectedOption, storeOption, jsonOption,
    ],
  },
  migrate: {
    summary: 'Legacy session transfer. Use cap move.',
    usage: ['cap migrate [name] --to <target> [options]'],
    options: [
      ['--to <target>', 'Receiving client, SSH endpoint or local library directory'],
      ['--into <dir>', 'Destination project (required for SSH and library transfers)'],
      ['--target <id>', 'Receiving client for SSH or library transfers: ' + receivers],
      sourceOption,
    ],
    advanced: [
      ['--from <ssh-url>', 'Pull a named image over SSH instead of sending one'],
      ['--ref <name>', 'Set the destination image name'],
      expectedOption,
      ['--target-tools <names>', 'Map tools to this comma-separated list of target names'],
      ['--no-tool-rewrite', 'Preserve original tool names across clients'],
      storeOption, jsonOption,
    ],
  },
  doctor: {
    summary: 'Check client versions, integrations and local image integrity.',
    usage: ['cap doctor [options]'],
    options: [storeOption, jsonOption],
  },
  inspect: {
    summary: 'Show metadata, tools, turn count and workspace file count.',
    usage: ['cap inspect <name|file> [options]'],
    arguments: [['name|file', 'Local image name, digest or .capsule/.agb archive']],
    options: [storeOption],
    exampleSetup: 'cap save fix-login -o fix-login.capsule',
    examples: ['cap inspect fix-login', 'cap inspect ./fix-login.capsule'],
  },
  diff: {
    summary: 'Compare turns, tools, skills and workspace files in two images.',
    usage: ['cap diff <left> <right> [options]'],
    arguments: [
      ['left', 'Starting local image name or digest'],
      ['right', 'Second image to check for additions, removals and edits'],
    ],
    options: [storeOption],
    exampleSetup: 'cap fork fix-login --ref experiment',
    examples: ['cap diff fix-login experiment'],
  },
  distill: {
    summary: 'Create a smaller image from selected turns and project files.',
    usage: ['cap distill <name> [options]'],
    arguments: [['name', 'Source image name or digest']],
    options: [
      ['--turns <list>', 'Keep one-based turns or ranges such as 1,3-5 (default all)'],
      [
        '--workspace-mode <mode>',
        'skeleton (default) — Project instructions and skills',
        'full — All saved workspace files',
        'none — No workspace files',
      ],
      includeOption,
      ['--ref <name>', 'Name the result so it appears in cap images'],
      ['-o, --output <file>', 'Also write a new .capsule archive'],
    ],
    advanced: [
      ['--leaf <id>', 'Choose the end of the source branch for a Pi image'],
      ['--max-tool-output-bytes <n>', 'Limit retained tool output in bytes (default 16384)'],
      ...exportOptions, storeOption,
    ],
    exampleSetup: 'cap save fix-login',
    examples: ['cap distill fix-login --turns 1 --ref lesson'],
  },
  'audit-share': {
    summary: 'Check for secrets and private paths. Findings cause exit code 1.',
    usage: ['cap audit-share <name|file> [options]'],
    arguments: [['name|file', 'Local image name, digest or .capsule/.agb archive']],
    options: [
      ['--deny-terms <file>', 'Also flag terms listed one per line or as a JSON array'],
      storeOption,
    ],
    exampleSetup: 'cap save fix-login -o fix-login.capsule',
    examples: ['cap audit-share ./fix-login.capsule'],
  },
  fork: {
    summary: 'Create a child image without starting a new client session.',
    usage: ['cap fork <name> [--ref <new-name>]'],
    arguments: [['name', 'Parent image name or digest']],
    options: [
      ['--ref <name>', 'Name the child in cap images. Omit to get an unnamed image.'],
      storeOption,
    ],
    exampleSetup: 'cap save fix-login',
    examples: ['cap fork fix-login --ref experiment'],
  },
  plan: {
    summary: 'Preview workspace selection and size without saving an image.',
    usage: ['cap plan [options]'],
    options: [
      ['--workspace <dir>', 'Inspect this project instead of the current one'],
      modeOption, includeOption,
      ['--estimate-cas', 'Read file contents to estimate extra storage after deduplication'],
    ],
    advanced: [
      ['--large-file-bytes <n>', 'Report files at or above this size (default 64 MiB)'],
      ...scanOptions, storeOption,
    ],
    examples: ['cap plan', 'cap plan --workspace-mode skeleton --estimate-cas'],
    notes: ['The default scan uses metadata. --verify-all and --no-stat-cache require --estimate-cas.'],
  },
  rebuild: {
    summary: 'Run rebuild steps from a recovery receipt and verify outputs.',
    usage: ['cap rebuild --recovery <file> --sandbox'],
    options: [
      ['--recovery <file>', 'Path to recovery.json for a restored workspace'],
      ['--sandbox', 'Required to allow the declared commands to run in a sandbox'],
    ],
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
      ['--prune-incoming', 'Also remove abandoned incoming transfers during gc'],
      ['--force-unknown', 'Allow unlock when the lock owner cannot be identified'],
    ],
    examples: ['cap store gc --dry-run', 'cap store fsck'],
  },
};

export function commandHelp(name: string, all = false, columns = 80): string {
  const spec = helpSpecs[name];
  if (!spec) return `No help is available for "${name}".\n\n${mainHelp}`;
  const width = Math.max(40, columns || 80);
  const lines: string[] = [];

  function paragraph(text: string, first = '', indent = first) {
    let prefix = first;
    let line = '';
    for (const word of text.split(' ')) {
      if (line && prefix.length + line.length + 1 + word.length > width) {
        lines.push(prefix + line);
        prefix = indent;
        line = '';
      }
      line += (line ? ' ' : '') + word;
    }
    lines.push(prefix + line);
  }

  // Keep one description column across sections. Stack long labels and
  // narrow terminals so a single flag cannot squeeze the entire page.
  const tables = [spec.arguments, spec.options, ...(all ? [spec.advanced, spec.environment] : [])];
  const lengths = tables.flatMap(rows => rows?.map(([label]) => label.length) ?? []);
  const column = 4 + Math.max(0, ...lengths.filter(n => width >= 56 && n <= width - 36));
  function table(title: string, rows?: Row[]) {
    if (!rows?.length) return;
    lines.push('', title + ':');
    for (const [label, description, ...more] of rows) {
      const stacked = label.length + 4 > column;
      const indent = ' '.repeat(stacked ? 4 : column);
      if (stacked) lines.push('  ' + label);
      paragraph(description, stacked ? indent : ('  ' + label).padEnd(column), indent);
      for (const text of more) paragraph(text, indent);
    }
  }

  paragraph(`cap ${name} — ${spec.summary}`, '', '  ');
  lines.push('', 'Usage:');
  for (const usage of spec.usage) paragraph(usage, '  ', '    ');
  table('Arguments', spec.arguments);
  table('Options', spec.options);
  if (spec.examples?.length) {
    // Preserve each command as one line for copying, even in a narrow terminal.
    const heading = spec.exampleSetup ? `Examples (after ${spec.exampleSetup}):` : 'Examples:';
    lines.push('', heading, ...spec.examples.map(example => '  ' + example));
  }
  if (all) {
    table('Advanced options', spec.advanced);
    table('Environment', spec.environment);
    if (spec.notes?.length) {
      lines.push('', 'Notes:');
      for (const note of spec.notes) paragraph(note, '  ');
    }
  } else if (spec.advanced || spec.environment || spec.notes) {
    lines.push('', `More: cap ${name} --help --all`);
  }
  return lines.join('\n') + '\n';
}
