import {shellWord} from './cli-paths.ts';
import {installLoginCommands,remotePrefix} from './ssh-login.ts';
import {selectRuntime} from './ssh-runtime.ts';
import {cliVersion,name} from './integration-files.ts';

export type RemoteInstall = true | (()=>Promise<void>);
export const remotePackage=name+'@'+cliVersion;
export const missingRemote='CAPSULE_SSH_HELPER_MISSING';

// Only the package shipped with this client determines the install command.
// Never put a host, store, selector or response from the peer in shell code.
// The first protocol frames may already be waiting on stdin. Keep npm and
// setup off the transport pipes and discard the private setup receipt.
export function remoteTransport(install:boolean){
  const bootstrap=`
{
case "$HOME" in /*) ;; *) echo 'Remote installation needs an absolute HOME.'; exit 1 ;; esac
${selectRuntime}
if ! npm install -g --prefix "$prefix" --ignore-scripts --no-audit --no-fund ${shellWord(remotePackage)} || [ ! -x "$prefix/bin/capsule" ]; then
  echo 'Remote Capsule installation failed. Check the npm registry and permissions on the SSH host.' >&2
  exit 1
fi
if ! node -e ${shellWord(installLoginCommands)}; then
  echo 'Remote Capsule was installed. Check the login profile, add ~/${remotePrefix}/commands to PATH and run cap setup on the SSH host.'
  exit 1
fi
if ! "$prefix/bin/capsule" setup --json >/dev/null; then
  echo 'Remote Capsule was installed but setup failed. Resolve the error and run ~/${remotePrefix}/commands/capsule setup on the SSH host.' >&2
  exit 1
fi
} </dev/null >&2
exec "$prefix/bin/capsule" transport-stdio`;
  return `if command -v capsule >/dev/null 2>&1; then exec capsule transport-stdio; fi
if command -v agent-go >/dev/null 2>&1; then exec agent-go transport-stdio; fi
prefix="$HOME/${remotePrefix}"
if [ -n "$HOME" ]; then
  for cli in "$HOME/.capsule/bin/cap" "$HOME/.local/bin/capsule"; do
    if [ -x "$cli" ]; then exec "$cli" transport-stdio; fi
  done
  if [ -x "$prefix/bin/capsule" ]; then
    if [ -x "$prefix/commands/capsule" ]; then exec "$prefix/commands/capsule" transport-stdio; fi
    exec "$prefix/bin/capsule" transport-stdio
  fi
fi
${install?bootstrap:`echo '${missingRemote}' >&2; exit 127`}`;
}
