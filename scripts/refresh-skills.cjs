// npm also runs lifecycle scripts in source checkouts and for dependencies.
// Those installations may have no build yet and do not own the global CLI.
async function refreshSkills() {
  if (process.env.CAPSULE_AUTO_REFRESH_SKILLS === '0') return;
  try {
    const {refreshInstalledSkills} = await import('../lib/host-setup.js');
    const updated = refreshInstalledSkills();
    if (updated) console.log('Refreshed ' + updated + ' Capsule skill files. Open a new chat to load them.');
  } catch {
    // A busy or read-only profile must not break an otherwise usable upgrade.
    console.warn('Could not refresh Capsule skills. Check cap doctor and rerun cap setup --skills or cap setup --antigravity.');
  }
}

if (require.main === module && process.env.npm_config_global === 'true') refreshSkills();
module.exports = refreshSkills;
