#!/bin/bash
set -e

# Claude Code splits its login state across ~/.claude/ (mounted volume) and
# ~/.claude.json (in the ephemeral home dir). Symlink the latter into the
# volume so login state survives container rebuilds.
if [ -f ~/.claude.json ] && [ ! -L ~/.claude.json ] && [ ! -f ~/.claude/claude.json ]; then
  mv ~/.claude.json ~/.claude/claude.json
fi
if [ ! -L ~/.claude.json ]; then
  rm -f ~/.claude.json
  ln -s ~/.claude/claude.json ~/.claude.json
fi

# Download Playwright's browser binaries. The playwright-deps feature installs
# the OS-level libraries (libnss3, libatk, etc.) but not the browsers
# themselves, so `playwright test` fails with "Executable doesn't exist"
# unless this also runs.
npx playwright install chromium

# Copy tmux config (no sudo required)
cp .devcontainer/.tmux.conf ~/.tmux.conf

# Claude Code CLI, installed as node (not via a devcontainer feature, which
# would install as root) so the global npm dir stays node-owned and Claude
# Code's own auto-updater can write to it later. Global npm packages don't
# survive a container rebuild on their own, so reinstall here every time.
npm install -g @anthropic-ai/claude-code
