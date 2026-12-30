#!/bin/sh
# Runs a knip-compatible binary on the real projects prepared by tools/bench/prepare.cjs
# and compares it with the recorded runs of knip 6.59.0.
#
#   tools/bench/real.sh build/fknip            # every prepared project
#   tools/bench/real.sh build/fknip mocha astro-prod
#
# A project is a directory NAME.baseline holding:
#   command.txt  clone=DIR, cwd=DIR (inside the clone), flags=... (the knip flags)
#   json.out     what knip printed with `--reporter json --no-exit-code`
#   time.txt     knip's timings, one run per line, wall seconds first
#   files.txt    files=N, lines=N
# The binary runs 3 times per project with the same flags and, like the recorded runs,
# with CI=1 and NO_COLOR=1 (knip reads CI: its lefthook plugin depends on it).
# One line per project:
#   name, source files, knip's best wall time, the binary's best wall time, speed-up,
#   whether the JSON report equals knip's (the `issues` array sorted by `file`).
#
# REAL_DIR overrides the directory of the projects, RUNS the number of runs.

root=$(cd "$(dirname "$0")/../.." && pwd)
real=${REAL_DIR:-${FKNIP_REF:-$root/../fknip-ref}/real}
runs=${RUNS:-3}

if [ $# -lt 1 ]; then
  echo "usage: $0 BINARY [name...]" >&2
  exit 2
fi
bin=$1
shift
case $bin in
  /*) ;;
  *) bin=$PWD/$bin ;;
esac
if [ ! -x "$bin" ]; then
  echo "$0: not an executable: $bin" >&2
  exit 2
fi

if [ $# -eq 0 ]; then
  for dir in "$real"/*.baseline; do
    [ -f "$dir/command.txt" ] || continue
    name=${dir##*/}
    set -- "$@" "${name%.baseline}"
  done
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM

# Prints the value of KEY in a `key=value` file.
field() {
  sed -n "s/^$1=//p" "$2" | head -n 1
}

# Prints "same" when two JSON reports are equal once `issues` is sorted by `file`.
same_report() {
  node -e '
    const fs = require("fs")
    const load = path => {
      let doc
      try { doc = JSON.parse(fs.readFileSync(path, "utf8")) } catch { return null }
      if (doc && Array.isArray(doc.issues)) {
        doc.issues.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
      }
      return JSON.stringify(doc)
    }
    const want = load(process.argv[1])
    const got = load(process.argv[2])
    console.log(got === null ? "not-json" : want === got ? "same" : "different")
  ' "$1" "$2"
}

printf '%-24s %7s %9s %9s %8s  %s\n' project files knip_s binary_s speedup json
status=0
for name in "$@"; do
  base=$real/$name.baseline
  if [ ! -f "$base/command.txt" ]; then
    echo "$0: no baseline for $name in $real" >&2
    status=1
    continue
  fi
  clone=$(field clone "$base/command.txt")
  cwd=$(field cwd "$base/command.txt")
  flags=$(field flags "$base/command.txt")
  files=$(field files "$base/files.txt")
  knip_best=$(grep -v '^#' "$base/time.txt" | awk 'NR == 1 || $1 < best { best = $1 } END { print best }')

  best=
  i=0
  while [ "$i" -lt "$runs" ]; do
    i=$((i + 1))
    # $flags is split on purpose: one word per flag.
    # shellcheck disable=SC2086
    (cd "$real/$clone/$cwd" && CI=1 NO_COLOR=1 /usr/bin/time -f %e -o "$tmp/time" \
      "$bin" $flags --reporter json --no-exit-code >"$tmp/out" 2>"$tmp/err")
    wall=$(tail -n 1 "$tmp/time")
    best=$(awk -v a="$wall" -v b="$best" 'BEGIN { print (b == "" || a < b) ? a : b }')
  done

  verdict=$(same_report "$base/json.out" "$tmp/out")
  [ "$verdict" = same ] || status=1
  speedup=$(awk -v k="$knip_best" -v b="$best" 'BEGIN { if (b > 0) printf "%.1fx", k / b; else print "-" }')
  printf '%-24s %7s %9s %9s %8s  %s\n' "$name" "$files" "$knip_best" "$best" "$speedup" "$verdict"
done
exit $status
