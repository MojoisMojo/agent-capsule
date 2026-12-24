// Official Node LTS archives include npm. Refresh the version and all four
// digests together from the release's SHASUMS256.txt.
const release='v24.24.0';
const archives=[
  ['Linux:x86_64','linux-x64','dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937'],
  ['Linux:aarch64|Linux:arm64','linux-arm64','b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8'],
  ['Darwin:x86_64','darwin-x64','584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272'],
  ['Darwin:arm64','darwin-arm64','a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14'],
];

// Official Bun release SHASUMS256.txt. Use baseline builds for older x64 CPUs.
const bunRelease='bun-v1.4.5';
const bunArchives=[
  ['Linux:x86_64','linux-x64-baseline','dcb23a18a1c2fff12d57bcef696dbbb42eb67fde29f43816ecb595459a24c463'],
  ['Linux:aarch64|Linux:arm64','linux-aarch64','18656a3bf0ea5641f5796ae4213b75255579a70a0fded2f337933785568cdf84'],
  ['Darwin:x86_64','darwin-x64-baseline','fb0121739a7e80e7511b6bfe4d2116422b48ba18a013acadef0c425348e95891'],
  ['Darwin:arm64','darwin-aarch64','b5d6bc2e13caf14e57c89661e89efd073ff16165b41bfe43882616410609cd10'],
  ['Linux:x86_64:musl','linux-x64-musl-baseline','96fb94108eed872ff623ed39007d6b5699a83a5d0086fcfba84921c18145e3e6'],
  ['Linux:aarch64:musl|Linux:arm64:musl','linux-aarch64-musl','d655765d3a0c0fdf707e27c7aa1a4f2c84f1bbc1f759db7e6e3d3c5be414396c'],
];

function platforms(rows:string[][]){
  return rows.map(([system,target,hash])=>'    '+system+') target='+target+'; expected='+hash+' ;;').join('\n');
}

// Run inside the authorized bootstrap, with stdin disconnected. Only publish
// the extracted directory after validating both the archive and its binaries.
export const selectRuntime=`
usable_private() (
  [ -x "$1/bin/node" ] && [ -x "$1/bin/npm" ] || exit 1
  export PATH="$1/bin:$PATH"
  node -e 'process.exit(parseInt(process.versions.node)>=22 ? 0 : 1)' >/dev/null 2>&1 && npm --version >/dev/null 2>&1
)
fetch_runtime() (
  system="$(uname -s):$(uname -m)"
  if [ "$1" = node ]; then
    case "$system" in
${platforms(archives)}
      *) echo 'No private Node.js build for this platform. Provide Node.js 22+ and npm on the SSH PATH.'; exit 1 ;;
    esac
    base="node-${release}-$target"
    url="https://nodejs.org/dist/${release}/$base.tar.gz"
  else
    command -v unzip >/dev/null 2>&1 || exit 1
    case "$system" in Linux:*) if ldd --version 2>&1 | grep -qi musl; then system="$system:musl"; fi ;; esac
    case "$system" in
${platforms(bunArchives)}
      *) exit 1 ;;
    esac
    base="bun-$target"
    url="https://github.com/oven-sh/bun/releases/download/${bunRelease}/$base.zip"
  fi
  mkdir -p "$prefix" || exit 1
  tmp=$(mktemp -d "$prefix/.node.XXXXXXXX") || exit 1
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM
  archive="$tmp/archive"
  if command -v curl >/dev/null 2>&1; then
    curl -q -fsSL --proto '=https' -o "$archive" "$url" || exit 1
  elif command -v wget >/dev/null 2>&1; then
    wget --https-only -O "$archive" "$url" || exit 1
  else
    echo 'Downloading a private runtime requires curl or wget.'
    exit 1
  fi
  if command -v sha256sum >/dev/null 2>&1; then
    checksum=$(sha256sum <"$archive") || exit 1
  elif command -v shasum >/dev/null 2>&1; then
    checksum=$(shasum -a 256 <"$archive") || exit 1
  else
    echo 'Verifying a private runtime requires sha256sum or shasum.'
    exit 1
  fi
  if [ "\${checksum%% *}" != "$expected" ]; then
    echo "Private $1 archive failed SHA-256 verification."
    exit 65
  fi
  if [ "$1" = bun ]; then
    unzip -q "$archive" -d "$tmp" || exit 1
    "$tmp/$base/bun" -e 'require("node:fs").renameSync(process.argv[1],process.argv[2])' "$tmp/$base" "$prefix/bun"
    exit $?
  fi
  tar -xzf "$archive" -C "$tmp" || exit 1
  if ! usable_private "$tmp/$base"; then
    echo 'The official Node.js build cannot run on this host. Check OS and libc compatibility.'
    exit 1
  fi
  "$tmp/$base/bin/node" -e 'require("node:fs").renameSync(process.argv[1],process.argv[2])' "$tmp/$base" "$runtime"
)
runtime="$prefix/runtime"
# Reuse a working CLI even on hosts without npm. Exit 42 requests the
# next engine only when the installer needs a usable package manager.
original_path="$PATH"
for engine in "$runtime/bin/node" node "$HOME/.local/bin/node" "$HOME"/.nvm/versions/node/*/bin/node "$prefix/bun/bun" "$HOME/.bun/bin/bun" bun; do
  "$engine" -e 'process.exit(process.versions.bun || parseInt(process.versions.node)>=22 ? 0 : 1)' >/dev/null 2>&1 || continue
  case "$engine" in /*) export PATH="\${engine%/*}:$original_path" ;; esac
  if cli=$(run_installer "$engine"); then return 0; else status=$?; fi
  [ "$status" = 42 ] || return 1
  export PATH="$original_path"
done
if [ ! -e "$runtime" ] && [ ! -L "$runtime" ] && fetch_runtime node; then
  export PATH="$runtime/bin:$PATH"
  cli=$(run_installer node) || return 1
elif [ "$?" = 65 ]; then
  return 1
elif [ ! -e "$prefix/bun" ] && [ ! -L "$prefix/bun" ] && fetch_runtime bun; then
  engine="$prefix/bun/bun"
  cli=$(run_installer "$engine") || return 1
else
  echo 'Could not install a private runtime. Check access to nodejs.org or provide Node.js 22+ and npm or Bun 1.4+ on the SSH PATH.'
  return 1
fi`;
