// Three help layers: one-screen overview, grouped command list, and per-command
// usage. Keep the overview free of maintenance vocabulary so a new user can
// finish the core handoff loop without scanning implementation details.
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

Run "cap <command> --help" for detailed options of any command.
`;

type Row = [string, string];

interface CommandHelp {
  summary: string;
  usage: string[];
  arguments?: Row[];
  options?: Row[];
  advanced?: Row[];
  environment?: Row[];
  examples?: string[];
  notes?: string[];
}

const harnesses = 'pi, dsh, codex, claude, antigravity';
const receivers = 'pi, dsh, codex, claude';
const storeOption: Row = ['--store <dir>', 'Use this local image library instead of the default'];
const jsonOption: Row = ['--json', 'Print machine-readable JSON'];
const libraryEnv: Row[] = [
  ['CAPSULE_HOME', 'Capsule data directory (default ~/.capsule)'],
  ['CAPSULE_STORE', 'Override the image library unless --store is given'],
];
const sourceOption: Row = ['--harness <id>', 'Filter by source client: ' + harnesses];
const projectOption: Row = ['--workspace <dir>', 'Find sessions in this project instead of the current one'];
const selection: Row = ['1|id', 'Row from the last cap sessions in this terminal, or a unique ID prefix. Omit for the latest eligible session.'];
const includeOption: Row = ['--include <path>', 'Add a project-relative path to skeleton only (repeatable)'];
const modeOption: Row = ['--workspace-mode <mode>', 'full (default) saves filtered files and Git if present. skeleton keeps instructions and skills. none omits workspace files and Git.'];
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
  ['--runtime <source>', 'Use a client source checkout to read the session'],
  ['--allow-active-caller-turn', 'Capture the calling agent through its last completed turn'],
  ['--caller-id <id>', 'Identify the caller with --allow-active-caller-turn'],
  ...scanOptions,
  ['-y, --yes', 'Skip the interactive capture confirmation'],
];
const restoreOptions: Row[] = [
  ['--target <id>', 'Alias for --to'],
  ['--dsh-profile <profile>', 'Choose desktop or web for --to dsh. By default, use the active profile, Desktop when both listen, or the shared queue when neither listens.'],
  ['--isolated-state', 'Restore into separate state outside the normal client profile'],
  ['--target-tools <names>', 'Limit tool mapping to a comma-separated list of target tools'],
  ['--no-tool-rewrite', 'Preserve original tool names across clients'],
];
const exportOptions: Row[] = [
  ['--base <image>', 'Write only the changes with -o. The recipient needs the base image.'],
  ['--public', 'Block export with -o if the share audit finds private data'],
  ['--deny-terms <file>', 'With --public, also reject terms listed one per line or as a JSON array'],
];
const expectedOption: Row = ['--expected <sha|absent>', 'Update the destination name only if it points to this digest or, for absent, does not exist'];

const helpSpecs: Record<string, CommandHelp> = {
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
      ['--grep <text>', 'Match title, first or last message, project, client or ID, ignoring case'],
      ['-n, --limit <count>', 'Show at most this many rows (default 10, or 20 with -a)'],
      ['--workspace <dir>', 'Search a specific project (repeatable, cannot combine with -a)'],
    ],
    advanced: [
      ['--include-internal', 'Also show subagents, sidebar helpers and empty sessions'],
      jsonOption,
    ],
    environment: [['CAPSULE_HOME', 'Stores session list numbering (default ~/.capsule)']],
    examples: ['cap sessions', 'cap sessions -a -n 50', 'cap sessions --harness codex --grep login'],
    notes: [
      'Use row numbers with save or move in the same terminal. Each new list replaces the numbering.',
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
      ['-o, --out <file>', 'Write a portable .capsule archive'],
      sourceOption,
      projectOption,
      modeOption,
      includeOption,
    ],
    advanced: [...captureOptions, ...exportOptions, storeOption, jsonOption],
    environment: libraryEnv,
    examples: ['cap save 1 fix-login', 'cap save fix-login -o fix-login.capsule', 'cap save notes --workspace-mode skeleton'],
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
      ['--to <id>', 'Target client (defaults to the source): ' + receivers],
      ['--into <dir>', 'Create a new workspace. The parent must exist and the path must be unused.'],
      ['--here', 'Keep current files and bind the session to this project.'],
      ['--attach <dir>', 'Add files to an existing project. Stop on conflicts by default.'],
    ],
    advanced: [
      ['--on-conflict <action>', 'With --attach, fail (default), backup before replacing files, or skip-workspace to omit project files'],
      ['--in-place', 'Alias for --here'],
      ['--ref <name>', 'Name the local image when importing a file or URL'],
      expectedOption, ...restoreOptions, storeOption, jsonOption,
    ],
    environment: libraryEnv,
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
    options: [['-o, --out <file>', 'Required output archive path (.capsule or legacy .agb)']],
    advanced: [...exportOptions, storeOption, jsonOption],
    environment: libraryEnv,
    examples: ['cap export fix-login -o fix-login.capsule'],
  },
  import: {
    summary: 'Add an archive to cap images. Use cap load to start a session.',
    usage: ['cap import <file.capsule> [options]'],
    arguments: [['file.capsule', 'Local .capsule or legacy .agb archive']],
    options: [['--ref <name>', 'Choose the local image name instead of generating one']],
    advanced: [
      ['-i, --input <file>', 'Supply the archive here instead of as a positional argument'],
      expectedOption, storeOption, jsonOption,
    ],
    environment: libraryEnv,
    examples: ['cap import fix-login.capsule', 'cap import fix-login.capsule --ref copy'],
    notes: ['An incremental archive requires its base image in the same library.'],
  },
  move: {
    summary: 'Continue in another client. The source session stays intact.',
    usage: ['cap move [1|id] --to <id> [options]', 'cap move --image <name> --to <id> [options]'],
    arguments: [selection],
    options: [
      ['--to <id>', 'Required target client: ' + receivers],
      ['--into <dir>', 'Existing project: history only. New directory: copy the workspace by default. Omit for the source project.'],
      ['--image <name>', 'Use a saved image instead of capturing a session'],
      sourceOption, projectOption,
    ],
    advanced: [
      ['--here, --in-place', 'Receive history in the current project instead of the source project'],
      ['--host <ssh-url>', 'Send to a remote host over SSH (requires --into)'],
      ['--from <ssh-url>', 'Restore a remote --image locally (requires --into)'],
      ['--ref <name>', 'Name the captured or transferred image'],
      expectedOption, modeOption, includeOption, ...captureOptions, ...restoreOptions, storeOption, jsonOption,
    ],
    environment: libraryEnv,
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
    environment: [
      ...libraryEnv,
      ['CAPSULE_REGISTRY_READ_TOKEN', 'Require this bearer token for reads'],
      ['CAPSULE_REGISTRY_WRITE_TOKEN', 'Require this bearer token for writes'],
    ],
    examples: ['cap serve', 'cap serve --port 0'],
  },
  // Retained as hidden compatibility surfaces for archives and chat clients
  // written against the pre-0.1 vocabulary. They are intentionally absent from
  // the two overview layers above.
  pack: {
    summary: 'Legacy capture-and-export command (use commit; save exports an image).',
    usage: ['cap pack [NAME] [-o <file.capsule>] [capture options]'],
    arguments: [['NAME', 'Image ref name; defaults to the project ref']],
    options: [
      ['-o, --out <FILE>', 'Also export the captured image'],
      ['--base <IMAGE>', 'Base image for an incremental export'],
      ['--public', 'Apply the public-share audit'],
      ['--deny-terms <FILE>', 'Extra private terms to reject'],
      ['--harness <id>', `Source client: ${harnesses}`],
      ['--session <FILE>', 'Explicit native session file'],
      ['--workspace <DIR>', 'Project directory to search for sessions'],
      ['--pick <NUMBER|ID>', 'Select a session from the current list'],
      ['--strict-single', 'Fail unless exactly one completed session exists'],
      ['--verify-all', 'Re-scan every file'],
      ['--no-stat-cache', 'Disable the stat cache'],
      ['--include <PATH>', 'Include an extra workspace path (repeatable)'],
      ['--include-ephemeral', 'Include caches and ephemeral directories'],
      ['--strict-symlinks', 'Reject external symlinks'],
      ['--workspace-mode full|skeleton|none', 'Choose workspace capture mode'],
      ['--ref <NAME>', 'Ref name'],
      ['--parent <IMAGE>', 'Parent image'],
      ['--view <FILE>', 'View definition'],
      ['--leaf <ID>', 'Native branch leaf'],
      ['--runtime <SOURCE>', 'Upstream source checkout'],
      ['--resources <DIR>', 'External resources directory'],
      storeOption,
      jsonOption,
    ],
  },
  eject: {
    summary: 'Legacy direct move command (use move).',
    usage: [
      'cap eject [IMAGE] --to <id> [--into <DIR>] [capture options]',
      'cap eject IMAGE --from <ssh://host> --into <DIR> [--target <id>]',
    ],
    options: [
      ['--to <id>', `Target client: ${receivers}`],
      ['--target <id>', 'Target client for a store or SSH transfer'],
      ['--into <DIR>', 'Destination workspace'],
      ['--from <ssh://host>', 'Pull and restore directly from SSH'],
      ['--harness <id>', `Source client: ${harnesses}`],
      ['--pick <NUMBER|ID>', 'Select a session from the current list'],
      ['--strict-single', 'Fail unless exactly one completed session exists'],
      ['--isolated-state', 'Use an isolated host state directory'],
      ['--ref <NAME>', 'Ref name'],
      ['--expected <SHA|absent>', 'Expected destination ref'],
      ['--target-tools <NAMES>', 'Target tool names'],
      ['--no-tool-rewrite', 'Keep tool names unchanged'],
      storeOption,
      jsonOption,
    ],
  },
  sync: {
    summary: 'Legacy SSH or store synchronization command (use push and pull).',
    usage: [
      'cap sync <name> --to <ssh://host|directory> [--ref <NAME>] [--expected <SHA|absent>]',
      'cap sync <name> --from <ssh://host> [--ref <NAME>] [--expected <SHA|absent>]',
    ],
    options: [
      ['--to <target>', 'SSH endpoint or local store directory'],
      ['--from <source>', 'SSH endpoint to pull from'],
      ['--ref <NAME>', 'Ref name'],
      ['--expected <SHA|absent>', 'Expected ref'],
      ['--watch', 'Keep synchronizing captured changes'],
      ['--interval <MS>', 'Watch interval in milliseconds'],
      ['--harness <id>', `Source client: ${harnesses}`],
      ['--session <FILE>', 'Explicit native session file'],
      ['--workspace <DIR>', 'Project directory'],
      ['--resources <DIR>', 'External resources directory'],
      storeOption,
      jsonOption,
    ],
  },
  grab: {
    summary: 'Legacy project or archive handoff command (use open or move).',
    usage: ['cap grab <NUMBER|PROJECT|FILE.capsule> --to <id> [--pick <ID>]'],
    options: [['--to <id>', `Target client: ${receivers}`], ['--pick <ID>', 'Session ID selector'], storeOption, jsonOption],
  },
  recent: {
    summary: 'Legacy cross-project recent-session list (use sessions -a).',
    usage: ['cap recent [--json]'],
    options: [jsonOption],
  },
  bundle: {
    summary: 'Legacy create/unbundle archive command (use save and load).',
    usage: ['cap bundle create <name> -o <file.capsule>', 'cap bundle unbundle <file.capsule> [--ref <NAME>]'],
    options: [
      ['-o, --out <FILE>', 'Archive output path'],
      ['--base <IMAGE>', 'Base image for an incremental archive'],
      ['--ref <NAME>', 'Imported ref name'],
      ['--expected <SHA|absent>', 'Expected imported ref'],
      ['--public', 'Apply the public-share audit'],
      ['--deny-terms <FILE>', 'Extra private terms to reject'],
      storeOption,
      jsonOption,
    ],
  },
  clone: {
    summary: 'Legacy pull-and-restore command (use pull then open).',
    usage: ['cap clone <name> --from <http(s)://registry> --into <DIR> [--to <id>]'],
    options: [
      ['--from <source>', 'Registry URL'],
      ['--into <DIR>', 'Destination workspace'],
      ['--to <id>', `Target client: ${receivers}`],
      ['--target <id>', 'Alias for --to'],
      ['--ref <NAME>', 'Ref name'],
      ['--expected <SHA|absent>', 'Expected ref'],
      storeOption,
      jsonOption,
    ],
  },
  migrate: {
    summary: 'Legacy capture-and-restore command (use move).',
    usage: ['cap migrate [<name>] --to <id> [--into <DIR>]', 'cap migrate <name> --to <ssh://host|directory> --into <DIR>'],
    options: [
      ['--to <target>', `Target client or SSH/store endpoint`],
      ['--into <DIR>', 'Destination workspace'],
      ['--target <id>', 'Target client for a store or SSH transfer'],
      ['--from <ssh://host>', 'Pull and restore directly from SSH'],
      ['--harness <id>', `Source client: ${harnesses}`],
      ['--ref <NAME>', 'Ref name'],
      ['--expected <SHA|absent>', 'Expected ref'],
      ['--target-tools <NAMES>', 'Target tool names'],
      ['--no-tool-rewrite', 'Keep tool names unchanged'],
      storeOption,
      jsonOption,
    ],
  },
  doctor: {
    summary: 'Check the store and environment.',
    usage: ['cap doctor [--store <DIR>] [--json]'],
    options: [storeOption, jsonOption],
  },
  inspect: {
    summary: 'Show image metadata.',
    usage: ['cap inspect <name|file> [--store <DIR>]'],
    arguments: [['name|file', 'Image ref/digest or .capsule/.agb archive']],
    options: [storeOption],
  },
  diff: {
    summary: 'Compare two images.',
    usage: ['cap diff <left> <right> [--store <DIR>]'],
    options: [storeOption],
  },
  distill: {
    summary: 'Create a focused image from selected turns.',
    usage: ['cap distill <name> [--turns 1,3-5] [-o <file.capsule>] [--store <DIR>]'],
    arguments: [['name', 'Source image ref or digest']],
    options: [
      ['--turns <LIST>', 'Turns to keep, for example 1,3-5'],
      ['--leaf <ID>', 'Native branch leaf to keep'],
      ['--max-tool-output-bytes <N>', 'Bound captured tool output'],
      ['--workspace-mode full|skeleton|none', 'Choose how much of the workspace to keep'],
      ['--include <PATH>', 'Include an extra workspace path (repeatable)'],
      ['--ref <NAME>', 'Ref name for the distilled image'],
      ['-o, --out <FILE>', 'Also export the result as a .capsule archive'],
      ['--base <IMAGE>', 'Base image for an incremental export'],
      ['--public', 'Apply the public-share audit before export'],
      ['--deny-terms <FILE>', 'Extra private terms to reject with --public'],
      storeOption,
    ],
  },
  'audit-share': {
    summary: 'Check a share payload for private data.',
    usage: ['cap audit-share <name|file> [--deny-terms <FILE>] [--store <DIR>]'],
    options: [
      ['--deny-terms <FILE>', 'Extra private terms to reject'],
      storeOption,
    ],
  },
  fork: {
    summary: 'Create a new image from an existing image.',
    usage: ['cap fork <name> --ref <new-name> [--store <DIR>]'],
    options: [
      ['--ref <NAME>', 'New ref name'],
      storeOption,
    ],
  },
  plan: {
    summary: 'Estimate a capture before writing objects.',
    usage: ['cap plan [--workspace <DIR>] [--resources <DIR>] [--estimate-cas] [--store <DIR>]'],
    options: [
      ['--workspace <DIR>', 'Project directory to inspect'],
      ['--resources <DIR>', 'External resources directory'],
      ['--estimate-cas', 'Estimate content-addressed storage'],
      ['--verify-all', 'Re-scan every file'],
      storeOption,
    ],
  },
  rebuild: {
    summary: 'Rebuild a workspace from a recovery receipt.',
    usage: ['cap rebuild --recovery <FILE> --sandbox'],
    options: [
      ['--recovery <FILE>', 'Recovery receipt to execute'],
      ['--sandbox', 'Required acknowledgement that declarations execute in a sandbox'],
    ],
  },
  store: {
    summary: 'Inspect or maintain the local image object store.',
    usage: [
      'cap store gc [--store <DIR>] [--prune-incoming] [--dry-run]',
      'cap store fsck [--store <DIR>]',
      'cap store unlock <name> [--store <DIR>] [--force-unknown]',
    ],
    arguments: [['gc|fsck|unlock', 'Maintenance operation']],
    options: [
      ['--prune-incoming', 'Also remove abandoned incoming staging directories'],
      ['--dry-run', 'Report what gc would remove without deleting'],
      ['--force-unknown', 'Remove a lock owned by an unrecognized legacy process'],
      storeOption,
    ],
  },
};

export function commandHelp(name: string, all = false): string {
  const spec = helpSpecs[name];
  if (!spec) return `No help is available for "${name}".\n\n${mainHelp}`;
  const lines = [`cap ${name} — ${spec.summary}`];
  const list = (title: string, items?: string[]) => {
    if (items?.length) lines.push('', title + ':', ...items.map(item => '  ' + item));
  };
  const table = (title: string, rows?: Row[]) => {
    if (!rows?.length) return;
    const width = Math.max(...rows.map(([label]) => label.length));
    list(title, rows.map(([label, text]) => label.padEnd(width) + '  ' + text));
  };
  list('Usage', spec.usage);
  table('Arguments', spec.arguments);
  table('Options', spec.options);
  list('Examples', spec.examples);
  if (all) {
    table('Advanced options', spec.advanced);
    table('Environment', spec.environment);
    list('Notes', spec.notes);
  } else if (spec.advanced || spec.environment || spec.notes) {
    lines.push('', `More: cap ${name} --help --all`);
  }
  return lines.join('\n') + '\n';
}
