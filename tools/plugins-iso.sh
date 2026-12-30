#!/bin/sh
# Dev tool for porting plugins in parallel: runs `blood` on a private copy of pkg/plugins
# in which only the plugin folders you name (and the folders their code refers to) keep
# their hand-written files; every other folder keeps only its generated `meta.blood`.
# The registry is generated again inside the copy. So a folder somebody else is in the
# middle of writing cannot break your check, and yours cannot break theirs.
#
#   tools/plugins-iso.sh check eslint            # type-check
#   tools/plugins-iso.sh test eslint -k formatter
#   tools/plugins-iso.sh diff eslint --show 3    # build the replay program from the copy and
#                                                # compare with knip: tools/layers/plugins/diff.cjs --plugin eslint
#   tools/plugins-iso.sh check eslint babel      # several folders (plugin names, `-` or `_`)
#
# Messages point into the copy, whose layout is the repository's. When the port is done,
# run `node tools/generate/plugin-registry.cjs` once on the repository itself.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
[ $# -ge 2 ] || { echo "usage: tools/plugins-iso.sh check|test|diff PLUGIN... [ARGS...]" >&2; exit 2; }
CMD=$1
shift
folders=""
while [ $# -gt 0 ]; do
  case "$1" in -*) break ;; esac
  folder=$(echo "$1" | tr '-' '_')
  [ -d "$ROOT/pkg/plugins/$folder" ] || { echo "no plugin folder pkg/plugins/$folder" >&2; exit 2; }
  folders="$folders $folder"
  shift
done
[ -n "$folders" ] || { echo "name at least one plugin" >&2; exit 2; }
first=$(echo $folders | cut -d' ' -f1)
VIEW=${FKNIP_ISO_DIR:-${TMPDIR:-/tmp}/fknip-iso}/plugins_$first
mkdir -p "$VIEW/pkg/plugins"

# The folders the named ones refer to (`fknip.plugins.babel.config_inputs`), transitively.
queue=$folders
while [ -n "$queue" ]; do
  next=""
  for folder in $queue; do
    for ref in $(cat "$ROOT/pkg/plugins/$folder"/*.blood | grep -o 'fknip\.plugins\.[a-z_0-9]*\.' | sed 's/fknip\.plugins\.\([a-z_0-9]*\)\./\1/' | sort -u); do
      [ -d "$ROOT/pkg/plugins/$ref" ] || continue
      case " $folders " in *" $ref "*) ;; *) folders="$folders $ref"; next="$next $ref" ;; esac
    done
  done
  queue=$next
done

# The packages pkg/plugins and the replay program depend on, as tools/iso.sh finds them.
closure="pkg/plugins apps/fknip-plugins"
queue=$closure
while [ -n "$queue" ]; do
  next=""
  for dir in $queue; do
    for name in $(grep -o 'name: *"fknip\.[a-z_]*"' "$ROOT/$dir/package.blood" | sed 's/.*"fknip\.\([a-z_]*\)"/\1/'); do
      dep="pkg/$name"
      [ -f "$ROOT/$dep/package.blood" ] || continue
      case " $closure " in *" $dep "*) ;; *) closure="$closure $dep"; next="$next $dep" ;; esac
    done
  done
  queue=$next
done

members=""
for dir in $closure; do
  members="$members\"$dir\", "
  [ "$dir" = pkg/plugins ] && continue
  mkdir -p "$VIEW/$dir"
  rsync -a --delete --exclude .blood "$ROOT/$dir/" "$VIEW/$dir/"
done
includes=""
for folder in $folders; do
  includes="$includes --include=/$folder/**"
done
# shellcheck disable=SC2086
rsync -a --delete --delete-excluded --filter='P .blood' --filter='P /registry.blood' \
  --exclude=/registry.blood --include='/*.blood' --include='/*/' --include='/*/meta.blood' $includes --exclude='*' \
  "$ROOT/pkg/plugins/" "$VIEW/pkg/plugins/"
node "$ROOT/tools/gen-registry.cjs" --dir "$VIEW/pkg/plugins" > /dev/null
printf 'Workspace {\n    members: [%s]\n}\n' "${members%, }" > "$VIEW/workspace.blood.new"
cmp -s "$VIEW/workspace.blood.new" "$VIEW/workspace.blood" 2>/dev/null || mv "$VIEW/workspace.blood.new" "$VIEW/workspace.blood"
rm -f "$VIEW/workspace.blood.new"
[ -f "$ROOT/package.lock" ] && rsync -a "$ROOT/package.lock" "$VIEW/package.lock"

cd "$VIEW"
export PATH="$HOME/.blood/bin:$PATH"
case "$CMD" in
  check|test)
    exec blood "$CMD" pkg/plugins "$@" ;;
  diff)
    mkdir -p "$ROOT/build"
    blood build apps/fknip-plugins -o "$ROOT/build/fknip-plugins-$first"
    cd "$ROOT"
    exec node tools/layers/plugins/diff.cjs --bin "$ROOT/build/fknip-plugins-$first" --plugin "$(echo "$first" | tr '_' '-')" "$@" ;;
  *)
    echo "unknown command $CMD (check, test or diff)" >&2; exit 2 ;;
esac
