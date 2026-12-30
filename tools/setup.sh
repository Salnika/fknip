#!/bin/sh
# Puts the reference material in place that the other scripts compare fknip with: the source
# of knip 6.59.0 with its fixtures and tests, and an installation of it with its libraries.
#
#   tools/setup.sh
#
# It goes to `fknip-ref` beside the repository, or to $FKNIP_REF. What is there is kept.
# Needs git, Node 24 and npm. No install script of a package is run.
set -eu
VERSION=6.59.0
root=$(cd "$(dirname "$0")/.." && pwd)
ref=${FKNIP_REF:-$root/../fknip-ref}
mkdir -p "$ref"
ref=$(cd "$ref" && pwd)

if [ ! -d "$ref/knip-src" ]; then
  git clone --depth 1 --branch "knip@$VERSION" https://github.com/webpro-nl/knip.git "$ref/knip-src"
fi
if [ ! -d "$ref/knip-bin/node_modules/knip" ]; then
  mkdir -p "$ref/knip-bin"
  printf '{ "private": true }\n' > "$ref/knip-bin/package.json"
  npm install --prefix "$ref/knip-bin" --ignore-scripts --no-audit --no-fund "knip@$VERSION" typescript
fi
node "$root/tools/probe/install.cjs"
echo "The reference material is in $ref."
