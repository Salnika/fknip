#!/bin/sh
# Dev tool: runs a `blood` command on one package in a private copy of the workspace that
# holds only that package and the fknip packages it depends on.
#
#   tools/iso.sh check pkg/model
#   tools/iso.sh test pkg/glob -k brace
#   tools/iso.sh build apps/fknip -o build/fknip
#
# Why: `blood` loads every package of a workspace, so a file that someone else is in the
# middle of editing (an unbound name, a manifest error) makes every command fail, also for
# packages that do not use it. The copy is refreshed on each call (only changed files are
# copied, so the compiler's cache stays warm); paths in messages point into the copy, whose
# layout is the same as the repository's. An output path (`-o`) is taken from the directory
# the script is called in.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
[ $# -ge 2 ] || { echo "usage: tools/iso.sh COMMAND PACKAGE_DIR [ARGS...]" >&2; exit 2; }
CMD=$1
TARGET=${2%/}
shift 2
# `blood` runs in the copy: make the path after `-o` absolute.
left=$#
previous=""
while [ "$left" -gt 0 ]; do
  arg=$1
  shift
  if [ "$previous" = "-o" ]; then
    case $arg in /*) ;; *) arg=$PWD/$arg ;; esac
  fi
  set -- "$@" "$arg"
  previous=$arg
  left=$((left - 1))
done
[ -f "$ROOT/$TARGET/package.blood" ] || { echo "no package at $TARGET" >&2; exit 2; }
VIEW=${FKNIP_ISO_DIR:-${TMPDIR:-/tmp}/fknip-iso}/$(echo "$TARGET" | tr '/' '_')
mkdir -p "$VIEW"

# The package and, transitively, the `fknip.NAME` packages it names in `deps` (pkg/NAME).
closure=$TARGET
queue=$TARGET
while [ -n "$queue" ]; do
  next=""
  for dir in $queue; do
    for name in $(grep -o 'name: *"fknip\.[a-z_]*"' "$ROOT/$dir/package.blood" | sed 's/.*"fknip\.\([a-z_]*\)"/\1/'); do
      dep="pkg/$name"
      [ "$dep" = "$dir" ] && continue
      [ -f "$ROOT/$dep/package.blood" ] || continue
      case " $closure " in *" $dep "*) ;; *) closure="$closure $dep"; next="$next $dep" ;; esac
    done
  done
  queue=$next
done

members=""
keep=""
for dir in $closure; do
  mkdir -p "$VIEW/$dir"
  rsync -a --delete --exclude .blood "$ROOT/$dir/" "$VIEW/$dir/"
  members="$members\"$dir\", "
  keep="$keep $dir"
done
# Drop packages copied by an earlier call that are no longer needed.
for old in "$VIEW"/pkg/* "$VIEW"/apps/*; do
  [ -d "$old" ] || continue
  rel=${old#"$VIEW"/}
  case " $keep " in *" $rel "*) ;; *) rm -rf "$old" ;; esac
done
printf 'Workspace {\n    members: [%s]\n}\n' "${members%, }" > "$VIEW/workspace.blood.new"
cmp -s "$VIEW/workspace.blood.new" "$VIEW/workspace.blood" 2>/dev/null || mv "$VIEW/workspace.blood.new" "$VIEW/workspace.blood"
rm -f "$VIEW/workspace.blood.new"
[ -f "$ROOT/package.lock" ] && rsync -a "$ROOT/package.lock" "$VIEW/package.lock"

cd "$VIEW"
PATH="$HOME/.blood/bin:$PATH" exec blood "$CMD" "$TARGET" "$@"
