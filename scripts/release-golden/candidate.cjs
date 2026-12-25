// Only the unpublished version lookup and package spec are substituted.
// Keep the real npm process, prefix selection, lifecycle scripts and CLI setup.
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const {appendFileSync} = require('node:fs');
const {syncBuiltinESMExports} = require('node:module');
const os = require('node:os');

const {TARGET, CANDIDATE, INSTALL_LOG} = process.env;
const channel = TARGET.includes('-') ? 'next' : 'latest';
os.networkInterfaces = () => ({fixture: [{internal: false}]});
globalThis.fetch = async url => {
  assert.equal(String(url), 'https://registry.npmjs.org/agent-capsule/' + channel);
  return Response.json({name: 'agent-capsule', version: TARGET});
};
const run = cp.execFileSync;
cp.execFileSync = (cmd, args, options) => {
  if (cmd === 'npm' && args[0] !== 'root') {
    assert.deepEqual(args.slice(0, 3), ['install', '-g', 'agent-capsule@' + TARGET]);
    appendFileSync(INSTALL_LOG, TARGET + '\n');
    args = [...args];
    args[2] = CANDIDATE;
    const env = {...process.env};
    delete env.NODE_OPTIONS;
    options = {...options, env};
  }
  return run(cmd, args, options);
};
syncBuiltinESMExports();
