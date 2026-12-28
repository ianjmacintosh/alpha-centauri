#!/usr/bin/env bash
#
# Run a memory-hungry command (dev server, build, typecheck, test run) only
# when the machine has room for it.
#
# Usage: scripts/memory-guard.sh <command> [args...]
#
# First stops orphaned workerd processes (reparented to PID 1 after an unclean
# shutdown), then refuses to start if MemAvailable is under APP_MIN_MEM_MB
# (default 1536). Skipped in CI/Workers Builds or when APP_SKIP_MEMORY_GUARD=1.

set -uo pipefail

if [[ "${APP_SKIP_MEMORY_GUARD:-}" == "1" || -n "${CI:-}" || -n "${WORKERS_CI:-}" || ! -r /proc/meminfo ]]; then
  exec "$@"
fi

MIN_MB="${APP_MIN_MEM_MB:-1536}"

available_mb() {
  awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo
}

me=$(id -un)
orphans=()
while read -r pid ppid user comm; do
  if [[ "$comm" == "workerd" && "$ppid" == "1" && "$user" == "$me" ]]; then
    orphans+=("$pid")
  fi
done < <(ps -eo pid=,ppid=,user=,comm=)

if ((${#orphans[@]} > 0)); then
  kill -TERM "${orphans[@]}" 2>/dev/null
  for _ in 1 2 3 4 5; do
    alive=()
    for pid in "${orphans[@]}"; do
      kill -0 "$pid" 2>/dev/null && alive+=("$pid")
    done
    ((${#alive[@]} == 0)) && break
    sleep 1
  done
  ((${#alive[@]} > 0)) && kill -KILL "${alive[@]}" 2>/dev/null && sleep 1
  echo "memory-guard: stopped ${#orphans[@]} orphaned workerd process(es); $(available_mb) MB now available" >&2
fi

available=$(available_mb)
if ((available < MIN_MB)); then
  {
    echo "memory-guard: only ${available} MB available, ${MIN_MB} MB needed — not starting: $*"
    echo
    echo "Biggest processes:"
    ps -eo rss=,pid=,args= --sort=-rss | head -8 |
      awk '{ mb = int($1 / 1024); $1 = ""; printf "  %5d MB %s\n", mb, substr($0, 2, 100) }'
    echo
    echo "Stop a dev server, test run, or idle session you started, then try again."
    echo "APP_MIN_MEM_MB lowers the bar; APP_SKIP_MEMORY_GUARD=1 skips this check."
  } >&2
  exit 1
fi

exec "$@"
