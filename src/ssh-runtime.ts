// Official Node LTS archives include npm. Refresh the version and all four
// digests together from the release's SHASUMS256.txt.
const release='v24.24.0';
const archives=[
  ['Linux:x86_64','linux-x64','dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937'],
  ['Linux:aarch64|Linux:arm64','linux-arm64','b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8'],
  ['Darwin:x86_64','darwin-x64','584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272'],
  ['Darwin:arm64','darwin-arm64','a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14'],
];

// Run inside the authorized bootstrap, with stdin disconnected. Only publish
// the extracted directory after validating both the archive and its binaries.
export const selectRuntime=`
usable_node() {
  node -e 'process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)' >/dev/null 2>&1 &&
    npm --version >/dev/null 2>&1
}
usable_private() (
  [ -x "$1/bin/node" ] && [ -x "$1/bin/npm" ] || exit 1
  export PATH="$1/bin:$PATH"
  usable_node
)
fetch_node() (
  case "$(uname -s):$(uname -m)" in
${archives.map(([system,target,hash])=>'    '+system+') target='+target+'; expected='+hash+' ;;').join('\n')}
    *) echo 'No private Node.js build for this platform. Provide Node.js 22+ and npm on the SSH PATH.'; exit 1 ;;
  esac
  base="node-${release}-$target"
  url="https://nodejs.org/dist/${release}/$base.tar.gz"
  mkdir -p "$prefix" || exit 1
  tmp=$(mktemp -d "$prefix/.node.XXXXXXXX") || exit 1
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM
  archive="$tmp/node.tar.gz"
  if command -v curl >/dev/null 2>&1; then
    curl -q -fsSL --proto '=https' -o "$archive" "$url" || exit 1
  elif command -v wget >/dev/null 2>&1; then
    wget --https-only -O "$archive" "$url" || exit 1
  else
    echo 'Downloading private Node.js requires curl or wget.'
    exit 1
  fi
  if command -v sha256sum >/dev/null 2>&1; then
    checksum=$(sha256sum <"$archive") || exit 1
  elif command -v shasum >/dev/null 2>&1; then
    checksum=$(shasum -a 256 <"$archive") || exit 1
  else
    echo 'Verifying private Node.js requires sha256sum or shasum.'
    exit 1
  fi
  if [ "\${checksum%% *}" != "$expected" ]; then
    echo 'Private Node.js archive failed SHA-256 verification.'
    exit 1
  fi
  tar -xzf "$archive" -C "$tmp" || exit 1
  if ! usable_private "$tmp/$base"; then
    echo 'The official Node.js build cannot run on this host. Check OS and libc compatibility.'
    exit 1
  fi
  "$tmp/$base/bin/node" -e 'require("node:fs").renameSync(process.argv[1],process.argv[2])' "$tmp/$base" "$runtime"
)
runtime="$prefix/runtime"
if usable_private "$runtime"; then
  export PATH="$runtime/bin:$PATH"
elif ! usable_node; then
  if [ -e "$runtime" ] || [ -L "$runtime" ]; then
    echo 'Check the existing private Node.js and npm installation in the SSH runtime directory.'
    exit 1
  fi
  if ! fetch_node; then
    echo 'Could not install private Node.js. Check access to nodejs.org or provide Node.js 22+ and npm on the SSH PATH.'
    exit 1
  fi
  export PATH="$runtime/bin:$PATH"
fi`;
