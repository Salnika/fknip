// Stand-ins for what knip's plugins pass to configuration functions, for
// tools/layers/eval/call-jobs.cjs: loaded by Node (the oracle) and by fknip-eval alike.

// plugins/babel: the `api` argument of a babel configuration function.
const cacheFn = () => undefined;
cacheFn.forever = () => cacheFn;
cacheFn.never = () => cacheFn;
cacheFn.using = () => cacheFn;
cacheFn.invalidate = () => cacheFn;
export const babelApi = {
  assertVersion: () => true,
  cache: cacheFn,
  caller: () => true,
  env: env => (typeof env === 'string' ? true : 'development'),
  version: '0.0.0',
};

// plugins/karma: `config.set(options)` keeps the options.
export class KarmaConfig {
  set(config) {
    this.config = config;
  }
}

// plugins/gatsby: `actions.setBabelPlugin({ name })` collects the names.
export class GatsbyRecorder {
  names = [];
  actions = { setBabelPlugin: plugin => this.names.push(plugin.name), setBabelPreset: preset => this.names.push(preset.name) };
}
