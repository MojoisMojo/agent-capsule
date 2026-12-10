#!/usr/bin/env bash
# Provision tools only on disposable CI runners; preflight follows bun install.
set -euo pipefail
case "$(uname -s)" in
  Linux)
    sudo apt-get update
    sudo apt-get install -y --no-install-recommends bubblewrap socat ripgrep python3 procps debianutils
    if [[ -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]]; then
      sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
    fi
    ;;
  Darwin)
    missing=()
    command -v rg >/dev/null 2>&1 || missing+=(ripgrep)
    command -v python3 >/dev/null 2>&1 || missing+=(python)
    if (( ${#missing[@]} )); then
      command -v brew >/dev/null 2>&1 || { echo 'Missing CI sandbox tools and Homebrew is unavailable.' >&2; exit 1; }
      HOMEBREW_NO_AUTO_UPDATE=1 brew install "${missing[@]}"
    fi
    ;;
  *) echo 'CI sandbox prerequisites support Linux and macOS only.' >&2; exit 1 ;;
esac
