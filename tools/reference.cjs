// Where the reference material is: the source of knip, an installation of it with the
// libraries it is built on, and real projects. `tools/setup.sh` puts the first two in place.
//
// It is all in one directory, by default `fknip-ref` beside the repository; the environment
// variable FKNIP_REF names another one.
const path = require("node:path");

const REF = path.resolve(process.env.FKNIP_REF || path.join(__dirname, "../../fknip-ref"));

module.exports = {
  REF,
  /** The package of knip in its source tree: `src`, `fixtures`, `test`. */
  KNIP: path.join(REF, "knip-src/packages/knip"),
  /** The installed knip and its libraries. */
  MODULES: path.join(REF, "knip-bin/node_modules"),
  /** The program of the installed knip. */
  KNIP_BIN: path.join(REF, "knip-bin/node_modules/knip/bin/knip.js"),
  /** Real projects and what knip printed for them (see `tools/bench/prepare.cjs`). */
  REAL: path.join(REF, "real"),
};
