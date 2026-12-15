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
  cap push fix-login --to ssh://workstation/srv/capsules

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

interface CommandHelp {
  summary: string;
  usage: string[];
  arguments?: [string, string][];
  options?: [string, string][];
  environment?: [string, string][];
  examples?: string[];
  notes?: string[];
}

const harnesses = 'pi|dsh|codex|claude|antigravity';
const receivers = 'pi|dsh|codex|claude';
const storeOption: [string, string] = ['--store <DIR>', 'Use a specific capsule image directory'];
const jsonOption: [string, string] = ['--json', 'Print machine-readable JSON'];

const helpSpecs: Record<string, CommandHelp> = {
  setup: {
    summary: 'Configure installed coding agents and report readiness.',
    usage: ['cap setup [--skills] [--dsh-desktop | --dsh-profile desktop|web] [--pi] [--antigravity] [--json]'],
    options: [
      ['--skills', 'Install Skill files without changing plugin registrations'],
      ['--dsh-desktop', 'Use the bundled CLI after initializing and quitting DSH Desktop'],
      ['--dsh-profile desktop|web', 'Select the DeepSeek Harness profile to configure'],
      ['--pi', 'Install the Pi extension'],
      ['--antigravity', 'Install the Antigravity /cap skill'],
      jsonOption,
    ],
    environment: [['CAPSULE_HOME', 'Image library and recent-list location (default ~/.capsule)']],
    examples: ['cap setup', 'cap setup --skills --json'],
    notes: ['With no flags, setup checks detected clients, including DSH Desktop and Web independently.'],
  },
  sessions: {
    summary: 'List active sessions in this workspace or across workspaces.',
    usage: [
      'cap sessions [-a] [--harness <id>] [--workspace <DIR>] [--grep <text>] [-n <count>] [--include-internal] [--json]',
    ],
    options: [
      ['-a, --all', 'List recent sessions across all workspaces (default: current workspace)'],
      ['--harness <id>', `Limit discovery to one client: ${harnesses}`],
      ['--workspace <DIR>', 'Inspect sessions for a specific workspace directory (repeatable)'],
      ['--grep <text>', 'Filter sessions whose title, workspace, or ID contains text'],
      ['-n <count>', 'Print at most count rows (default 10 here, 20 with -a)'],
      ['--include-internal', 'Also show subagent, sidebar, and empty sessions for diagnostics'],
      jsonOption,
    ],
    environment: [['CAPSULE_HOME', 'Location of the recent-list numbering snapshot (default ~/.capsule)']],
    examples: [
      'cap sessions',
      'cap sessions -a -n 50',
      'cap sessions --harness codex --grep login',
      'cap sessions --workspace ~/repo-a --workspace ~/repo-b',
    ],
    notes: [
      'The default list shows the 10 most recent main sessions, including related worktrees.',
      'Empty sessions, marked subagent sessions, and recognizable sidebar helper sessions are hidden.',
      'Numbers refer to the list printed in this terminal; rerun sessions after it changes.',
    ],
  },
  images: {
    summary: 'List saved session images.',
    usage: ['cap images [--store <DIR>] [--json]'],
    options: [storeOption, jsonOption],
    environment: [['CAPSULE_HOME', 'Image library location (default ~/.capsule)'], ['CAPSULE_STORE', 'Explicit image library directory']],
    examples: ['cap images', 'cap images --json'],
    notes: ['Each row is a named ref, the image digest, when the object was written, and its size.'],
  },
  save: {
    summary: 'Snapshot a live session into a local image, optionally exporting it.',
    usage: [
      'cap save [1|id] <name> [-o <file.capsule>] [--harness <id>] [--workspace <DIR>] [--json]',
      'cap save <name> --session <FILE> --harness <id> [options]',
    ],
    arguments: [
      ['1|id', 'Session number from cap sessions or a session ID prefix; omit for the most recent session'],
      ['name', 'Local image ref name to create or update'],
    ],
    options: [
      ['-o, --out <FILE>', 'Also export the committed image as a .capsule file'],
      ['--base <IMAGE>', 'Base image for an incremental export'],
      ['--harness <id>', `Source client: ${harnesses}`],
      ['--workspace <DIR>', 'Project directory to search for sessions'],
      ['--session <FILE>', 'Explicit native session file'],
      ['--runtime <SOURCE>', 'Read the session with an upstream source checkout'],
      ['--resources <DIR>', 'Attach an external resources directory'],
      ['--include <PATH>', 'Include a workspace path that policy would otherwise skip (repeatable)'],
      ['--include-ephemeral', 'Include caches and ephemeral directories'],
      ['--strict-symlinks', 'Reject external symlinks instead of reporting them'],
      ['--workspace-mode full|skeleton|none', 'Choose how much of the workspace to capture'],
      ['--verify-all', 'Re-scan every file instead of using the stat cache'],
      ['--no-stat-cache', 'Disable the stat cache for this capture'],
      ['--allow-active-caller-turn', 'Seal the previous completed turn when called from inside a host'],
      ['--public', 'Apply the public-share audit when also exporting'],
      ['--deny-terms <FILE>', 'Extra private terms to reject with --public'],
      storeOption,
      jsonOption,
    ],
    environment: [['CAPSULE_HOME', 'Image library location (default ~/.capsule)'], ['CAPSULE_STORE', 'Explicit image library directory']],
    examples: [
      'cap save 1 fix-login',
      'cap save fix-login -o fix-login.capsule',
      'cap save fix-login --harness codex',
    ],
    notes: ['The local image is content-addressed and immutable; the ref name can be updated.'],
  },
  load: {
    summary: 'Open an image, .capsule file, or URL in a target agent.',
    usage: [
      'cap load <name|file|url> --to <id> [--into <DIR>] [options]',
      'cap load <name|file|url> --to antigravity --attach <PROJECT> [options]',
    ],
    arguments: [['name|file|url', 'Local image ref, .capsule/.agb file, or HTTPS archive URL']],
    options: [
      ['--to <id>', `Target client: ${receivers}; antigravity requires --attach`],
      ['--target <id>', 'Alias for --to'],
      ['--into <DIR>', 'Materialize a fresh workspace at DIR'],
      ['--attach <PROJECT>', 'Attach files into an existing project without replacing it'],
      ['--on-conflict fail|backup|skip-workspace', 'How to handle an existing attachment target'],
      ['--here, --in-place', 'Resume in the current project directory'],
      ['--isolated-state', 'Use an isolated state directory instead of the host default'],
      ['--dsh-profile desktop|web', 'Override automatic delivery to a running DSH profile or the shared queue'],
      ['--ref <NAME>', 'Ref name to use when importing a file or URL first'],
      ['--expected <SHA|absent>', 'Require the imported ref to have this image or not exist'],
      ['--target-tools <NAMES>', 'Comma-separated tool names available in the target client'],
      ['--no-tool-rewrite', 'Keep tool names unchanged across dialects'],
      storeOption,
      jsonOption,
    ],
    environment: [['CAPSULE_HOME', 'Image library location (default ~/.capsule)'], ['CAPSULE_STORE', 'Explicit image library directory']],
    examples: [
      'cap load feature --to claude',
      'cap load session.capsule --to pi',
      'cap load https://example.com/session.capsule --to codex',
      'cap load feature --to antigravity --attach ~/project',
    ],
    notes: ['The target session is new; the original session in the source client is never overwritten.'],
  },
  export: {
    summary: 'Export an existing image to a .capsule file.',
    usage: ['cap export <name> -o <file.capsule> [--base <base>] [--store <DIR>] [--json]'],
    arguments: [['name', 'Existing image ref or digest']],
    options: [
      ['-o, --out <FILE>', 'Output .capsule (or legacy .agb) archive path'],
      ['--base <IMAGE>', 'Export only objects not already present in this base image'],
      ['--public', 'Apply the public-share audit before writing'],
      ['--deny-terms <FILE>', 'Extra private terms to reject with --public'],
      storeOption,
      jsonOption,
    ],
    environment: [['CAPSULE_HOME', 'Image library location (default ~/.capsule)'], ['CAPSULE_STORE', 'Explicit image library directory']],
    examples: [
      'cap export fix-login -o fix-login.capsule',
      'cap export fix-login -o fix-login-delta.capsule --base previous',
      'cap export fix-login -o public.capsule --public --deny-terms private.txt',
    ],
    notes: ['The default export is fully self-contained. Use --base for an incremental archive.'],
  },
  import: {
    summary: 'Import a .capsule file into the local image library.',
    usage: ['cap import <file.capsule> [-i <file>] [--ref <NAME>] [--store <DIR>] [--json]'],
    arguments: [['file.capsule', 'Archive to import; .agb is accepted for compatibility']],
    options: [
      ['-i, --input <FILE>', 'Archive path when it is not the first positional'],
      ['--ref <NAME>', 'Publish the imported image under this ref'],
      ['--expected <SHA|absent>', 'Require the ref to have this image or not exist'],
      storeOption,
      jsonOption,
    ],
    environment: [['CAPSULE_HOME', 'Image library location (default ~/.capsule)'], ['CAPSULE_STORE', 'Explicit image library directory']],
    examples: ['cap import fix-login.capsule', 'cap import -i fix-login.capsule --ref fix-login'],
    notes: ['Import only writes the local image library. Use load to continue it in a client.'],
  },
  move: {
    summary: 'Move a live session directly to another agent.',
    usage: ['cap move [1|id] --to <id> [--harness <id>] [--workspace <DIR>] [--store <DIR>] [--json]'],
    arguments: [['1|id', 'Session number from cap sessions or a session ID prefix; omit for the most recent session']],
    options: [
      ['--to <id>', `Target client: ${receivers}`],
      ['--harness <id>', `Source client: ${harnesses}`],
      ['--workspace <DIR>', 'Project directory to search for sessions'],
      ['--dsh-profile desktop|web', 'Override automatic delivery to a running DSH profile or the shared queue'],
      storeOption,
      jsonOption,
    ],
    environment: [['CAPSULE_HOME', 'Image library location (default ~/.capsule)'], ['CAPSULE_STORE', 'Explicit image library directory']],
    examples: ['cap move 1 --to dsh', 'cap mv 1 --to codex', 'cap move --to pi'],
    notes: ['move is equivalent to commit followed by open. The source session is left intact.'],
  },
  push: {
    summary: 'Push an image to an HTTP registry, SSH host, or local path.',
    usage: [
      'cap push <name> --to <http(s)://registry> [--ref <NAME>] [--public] [options]',
      'cap push <name> --to <ssh://host> [--ref <NAME>] [options]',
      'cap push <name> --to <directory> [--ref <NAME>] [options]',
    ],
    arguments: [['name', 'Local image ref or digest']],
    options: [
      ['--to <target>', 'HTTP(S) registry, ssh:// endpoint, or local store directory'],
      ['--ref <NAME>', 'Destination ref name'],
      ['--expected <SHA|absent>', 'Require the destination ref to have this image or not exist'],
      ['--public', 'Apply the public-share audit before transfer'],
      ['--deny-terms <FILE>', 'Extra private terms to reject with --public'],
      storeOption,
      jsonOption,
    ],
    environment: [
      ['CAPSULE_HOME', 'Image library location (default ~/.capsule)'],
      ['CAPSULE_REGISTRY_TOKEN', 'Bearer token for a write-protected HTTP registry'],
    ],
    examples: [
      'cap push fix-login --to https://capsules.example.com --ref fix-login',
      'cap push fix-login --to ssh://workstation/srv/capsules',
      'cap push fix-login --to /srv/capsules',
    ],
    notes: ['The transport is selected from the target: http(s) uses the registry protocol, ssh:// uses incremental SSH, and a path copies store objects locally.'],
  },
  pull: {
    summary: 'Pull an image from an HTTP registry, SSH host, or local path.',
    usage: [
      'cap pull <name> --from <http(s)://registry> [--ref <NAME>] [options]',
      'cap pull <name> --from <ssh://host> [--ref <NAME>] [options]',
      'cap pull <name> --from <directory> [--ref <NAME>] [options]',
    ],
    arguments: [['name', 'Remote image ref or digest']],
    options: [
      ['--from <source>', 'HTTP(S) registry, ssh:// endpoint, or local store directory'],
      ['--ref <NAME>', 'Local ref name to update'],
      ['--expected <SHA|absent>', 'Require the local ref to have this image or not exist'],
      storeOption,
      jsonOption,
    ],
    environment: [
      ['CAPSULE_HOME', 'Image library location (default ~/.capsule)'],
      ['CAPSULE_REGISTRY_TOKEN', 'Bearer token for a protected HTTP registry'],
    ],
    examples: [
      'cap pull fix-login --from https://capsules.example.com --ref fix-login',
      'cap pull fix-login --from ssh://workstation/srv/capsules',
      'cap pull fix-login --from /srv/capsules --ref fix-login',
    ],
    notes: ['The transport is selected from the source in the same way as push.'],
  },
  serve: {
    summary: 'Run a local Capsule HTTP registry server.',
    usage: ['cap serve [--host <HOST>] [--port <PORT>] [--store <DIR>] [--json]'],
    options: [
      ['--host <HOST>', 'Bind address (default 127.0.0.1)'],
      ['--port <PORT>', 'TCP port (default 8787)'],
      storeOption,
      jsonOption,
    ],
    environment: [
      ['CAPSULE_REGISTRY_READ_TOKEN', 'Require this bearer token for reads'],
      ['CAPSULE_REGISTRY_WRITE_TOKEN', 'Require this bearer token for writes'],
    ],
    examples: ['cap serve', 'cap serve --port 9000 --store /srv/capsules'],
    notes: ['Set CAPSULE_REGISTRY_READ_TOKEN and CAPSULE_REGISTRY_WRITE_TOKEN to require credentials.'],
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

export function commandHelp(name: string): string {
  const spec = helpSpecs[name];
  if (!spec) return `No help is available for "${name}".\n\n${mainHelp}`;
  const lines = [`cap ${name} — ${spec.summary}`, '', 'Usage:'];
  for (const usage of spec.usage) lines.push('  ' + usage);
  if (spec.arguments?.length) {
    lines.push('', 'Arguments:');
    for (const [name_, description] of spec.arguments) lines.push('  ' + name_.padEnd(24) + description);
  }
  if (spec.options?.length) {
    lines.push('', 'Options:');
    for (const [flag, description] of spec.options) lines.push('  ' + flag.padEnd(38) + description);
  }
  if (spec.environment?.length) {
    lines.push('', 'Environment:');
    for (const [name, description] of spec.environment) lines.push('  ' + name.padEnd(30) + description);
  }
  if (spec.examples?.length) {
    lines.push('', 'Examples:');
    for (const example of spec.examples) lines.push('  ' + example);
  }
  if (spec.notes?.length) {
    lines.push('', 'Notes:');
    for (const note of spec.notes) lines.push('  ' + note);
  }
  return lines.join('\n') + '\n';
}
