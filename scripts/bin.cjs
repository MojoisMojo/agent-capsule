#!/usr/bin/env node
// Keep the bootstrap parseable on older system Node versions.
var bun = process.versions.bun;
function supportedBun(version) {
  var parts = version.trim().split('.');
  return +parts[0] > 1 || (+parts[0] === 1 && +parts[1] >= 4);
}
function unsupported() {
  console.error('Capsule requires Node >=22 or Bun >=1.4');
  process.exitCode = 127;
}
if (bun ? supportedBun(bun) : parseInt(process.versions.node, 10) >= 22) {
  import('./cli.js').catch(function (error) {
    console.error(error);
    process.exitCode = 1;
  });
} else if (!bun) {
  var run = require('child_process').spawnSync;
  var check = run('bun', ['--version'], {encoding:'utf8'});
  if (check.status === 0 && supportedBun(check.stdout)) {
    var entry = require('path').join(__dirname, 'cli.js');
    var child = run('bun', [entry].concat(process.argv.slice(2)), {stdio:'inherit'});
    if (child.signal) process.kill(process.pid, child.signal);
    process.exitCode = child.status === null ? 1 : child.status;
  } else unsupported();
} else unsupported();
