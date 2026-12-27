"""Exercise a release tarball with npm and isolated synthetic client profiles."""
import argparse
import json
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
VERSION = re.compile(r'(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-dev\.([1-9][0-9]*))?')


def version_key(version):
    match = VERSION.fullmatch(version)
    if not match:
        raise ValueError(f"Invalid Capsule release version: {version}")
    major, minor, patch, preview = match.groups()
    return int(major), int(minor), int(patch), preview is None, int(preview or 0)


def baselines(target, versions):
    limit = version_key(target)
    if not isinstance(versions, list) or not all(isinstance(v, str) for v in versions):
        raise ValueError("Expected an npm version list")
    older = sorted({v for v in versions if VERSION.fullmatch(v) and version_key(v) < limit},
                   key=version_key, reverse=True)
    choices = [] if limit[3] else [v for v in older if not version_key(v)[3]]
    choices.extend(v for v in older if version_key(v)[3])
    if len(choices) < 3:
        raise ValueError("Expected at least three earlier releases")
    return choices[:3]


def archive_version(path, *, tag=None, revision=None):
    with tarfile.open(path, "r:gz") as archive:
        package = json.load(archive.extractfile("package/package.json"))
    require(package["name"] == "agent-capsule", "Unexpected package")
    version_key(package["version"])
    if tag is not None:
        require(tag == "v" + package["version"], "Candidate does not match the release tag")
    if revision is not None:
        require(revision and revision == package.get("gitHead"), "Candidate does not match the release commit")
    return package["version"]


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def scenario(root, candidate, target, sample, base=None, archive=None):
    home = root / (base or "fresh")
    work = home / "project"
    work.mkdir(parents=True)
    prefix = home / "global prefix"
    cap = prefix / "bin/cap"
    launcher = home / ".capsule/bin/cap"
    manifest = prefix / "lib/node_modules/agent-capsule/package.json"
    env = {"HOME": str(home), "CI": "1", "TMPDIR": str(home),
           "PATH": os.pathsep.join([str(prefix / "bin"), str(root / "tools"), os.defpath]),
           "npm_config_prefix": str(prefix), "npm_config_cache": os.environ.get("npm_config_cache", str(root / "npm-cache")),
           "npm_config_prefer_offline": "true", "npm_config_fetch_retry_mintimeout": "500",
           "npm_config_fetch_retry_maxtimeout": "4000",
           "npm_config_update_notifier": "false"}
    for name, body in [(".codex/config.toml", ""), (".claude/settings.json", "{}")]:
        path = home / name
        path.parent.mkdir()
        path.write_text(body)

    def run(*args, extra=None, reject=False):
        result = subprocess.run(args, cwd=work, env={**env, **(extra or {})}, text=True,
                                capture_output=True, timeout=120, stdin=subprocess.DEVNULL)
        require((result.returncode == 0) != reject,
                f"{args[0]} {args[1]} exited {result.returncode}\n{result.stderr or result.stdout}")
        return result.stderr if reject else result.stdout.strip()

    def receipt(*args):
        return json.loads(run(cap, *args, "--json"))

    def install(path, version):
        run("npm", "install", "-g", "--prefix", prefix, path, "--no-audit", "--no-fund")
        package = json.loads(manifest.read_text())
        require((package["name"], package["version"]) == ("agent-capsule", version),
                f"Expected {version} at the original prefix")

    log = home / "installs"
    channel = "next" if "-" in target else "latest"
    update_env = {"NODE_OPTIONS": f'--require="{HERE / "candidate.cjs"}"', "TARGET": target,
                  "CANDIDATE": str(candidate), "INSTALL_LOG": str(log)}
    if base:
        install(archive, base)
        receipt("setup")
        image = receipt("import", sample, "--ref", "before")["image"]

    # Keep user decisions intact during both explicit and automatic setup.
    profiles = home / ".dsh/profiles"
    lock = profiles / "desktop/lock"
    web = profiles / "web/package.json"
    disabled = json.dumps({"dependencies": {"agent-capsule": "1.2.1"}, "dsh": {"profile": {"bundles": []}}})
    for path, body in [(lock, "fixture-lock"), (lock.parent / "package.json", "{}"), (web, disabled)]:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body)

    # Older tags lack cap update. Some also lack --version, so their installed
    # manifests are checked before following the legacy npm upgrade route.
    if base and version_key(base) >= version_key("1.2.4-dev.1"):
        update = [launcher, "update", "--" + channel, "--yes"]
        check = json.loads(run(*update, "--check", "--json", extra=update_env))
        require(check["currentVersion"] == base and check["targetVersion"] == target
                and check["updateAvailable"] is True, "Wrong upgrade offered")
        run(launcher, "update", "--" + channel, extra=update_env)
        require(not log.exists(), "Read-only check or noninteractive probe installed without consent")
        error = run(*update, "--expected", base, extra=update_env, reject=True)
        require("confirm" in error and not log.exists() and run(cap, "--version") == base,
                "Version drift did not stop installation")
        run(*update, "--expected", target, extra=update_env)
        require(log.read_text().splitlines() == [target], "Expected one confirmed installation")
    else:
        install(candidate, target)
        receipt("setup")

    require(web.read_text() == disabled and lock.read_text() == "fixture-lock", "Modified a protected profile")
    for entry in [cap, prefix / "bin/capsule", launcher]:
        require(run(entry, "--version") == target, f"Stale launcher: {entry.name}")
    doctor = receipt("doctor")
    require(doctor["store"]["valid"] and all(doctor["integrations"][key] for key in
            ("launcherPath", "codexSkill", "claudeSkill")), "Invalid store or stale client integration")
    repeated = receipt("setup")
    require(not repeated["installed"] and repeated["dshDesktop"]["status"] == "locked"
            and repeated["dshWeb"]["disabled"], "Setup was not idempotent or ignored a protected profile")
    previous = log.read_bytes() if log.exists() else b""
    run(cap, "update", "--yes", "--expected", target, extra=update_env)
    require((log.read_bytes() if log.exists() else b"") == previous, "Reinstalled a current version")

    if not base:
        image = receipt("import", sample, "--ref", "before")["image"]
    require(receipt("store", "fsck")["refs"]["before"] == image, "Lost the original image")
    restored = receipt("load", "before", "--to", "pi", "--into", home / "received")
    session = Path(restored["session"])
    rows = [json.loads(line) for line in session.read_text().splitlines()]
    require(rows[0]["cwd"] == str(home / "received") and restored["image"] == image,
            "Restored a different project or image")
    messages = [row["message"] for row in rows if row["type"] == "message"]
    require([m["role"] for m in messages] == ["user", "assistant"] * 4
            and all(m["content"][0]["text"].strip() for m in messages),
            "Missing or reordered turns in the Pi transcript")
    saved = receipt("save", "--dir", home / "received", "--session", session,
                    "--harness", "pi", "-w", "none", "-t", "after", "-o", "copy.capsule")
    copy = receipt("import", "copy.capsule", "--ref", "before")
    require(copy["ref"] != "before" and copy["image"] == saved["image"], "Import collision lost data")
    refs = receipt("store", "fsck")["refs"]
    require(refs["before"] == image and refs[copy["ref"]] == saved["image"], "Changed original ref")
    browser = Path(receipt("setup", "--browser")["directory"])
    require(browser.resolve() == home.resolve() / ".capsule/browser/extension" and
            (browser / "manifest.json").is_file() and
            (browser / "capture.js").read_bytes() == (manifest.parent / "integrations/browser/capture.js").read_bytes(),
            "Missing or stale browser extension")
    if not base:
        relay = HERE / "relay.test.ts"
        require(relay.is_file(), "Missing package relay test")
        run("bun", "--no-env-file", "test", relay, extra={"CAPSULE_GOLDEN_PACKAGE": str(manifest.parent)})
        print("PASS candidate CLI relay with synthetic client data", flush=True)
    print(f"PASS {base or 'fresh'} -> {target}: launchers, setup, doctor, Pi round trip", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path)
    args = parser.parse_args()
    candidate = args.candidate.resolve(strict=True)
    target = archive_version(candidate, tag=os.environ.get("RELEASE_TAG"), revision=os.environ.get("RELEASE_SHA"))
    sample = REPO / "docs/samples/safe-refactor-architect.capsule"
    with tempfile.TemporaryDirectory(prefix="capsule-golden-") as tmp:
        root = Path(tmp).resolve()
        # Start with an empty metadata cache so a stale response cannot drop a preview.
        versions = json.loads(subprocess.check_output(
            ["npm", "view", "agent-capsule", "versions", "--json", "--cache", root / "registry"],
            text=True, timeout=90))
        previous = baselines(target, versions)
        print(f"Testing {target} from fresh and {', '.join(previous)}", flush=True)
        tools = root / "tools"
        tools.mkdir()
        for name in ("node", "npm", "bun"):
            executable = shutil.which(name)
            require(executable, f"Missing {name}")
            (tools / name).symlink_to(Path(executable).resolve())
        scenario(root, candidate, target, sample)
        for version in previous:
            subprocess.run(["npm", "pack", "--ignore-scripts", "--loglevel=error", "--pack-destination",
                            root, f"agent-capsule@{version}"], cwd=root, check=True, timeout=120)
            archive = root / f"agent-capsule-{version}.tgz"
            require(archive_version(archive) == version, "Incorrect baseline")
            scenario(root, candidate, target, sample, version, archive)


if __name__ == "__main__":
    main()
