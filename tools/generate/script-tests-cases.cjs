// The cases of tools/generate/script-tests.cjs: programs run by Node and by the evaluator.
module.exports = [
  {
    name: "classes",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
class A { #p = 1; static s = 2; static get g() { return this.s + 1; } constructor(x) { this.x = x; } get p() { return this.#p; } set p(v) { this.#p = v; } m() { return this.x; } static of(x) { return new this(x); } toString() { return ${"`"}A(${"$"}{this.x})${"`"}; } *[Symbol.iterator]() { yield 1; yield* [2, 3]; return 4; } }
class B extends A { constructor() { super(7); this.y = 1; } m() { return super.m() + 1; } get p() { return super.p + 10; } toJSON() { return { b: this.y }; } }
function F(n) { this.n = n; } F.prototype.get = function () { return this.n; }; F.make = n => new F(n);
function G() { F.call(this, 5); } G.prototype = Object.create(F.prototype); G.prototype.constructor = G;
class E2 extends Error { constructor(m) { super(m); this.name = 'E2'; this.code = 'X'; } }
export default () => {
  t('class', () => { const a = new A(3); const b = new B(); b.p = 5; return [a.m(), b.m(), a.p, b.p, A.g, B.g, ${"`"}${"$"}{a}${"`"}, [...a], JSON.stringify(b), b instanceof A, B.of(1) instanceof B, a, b, A, B, Object.keys(b), a.constructor.name, b.constructor === B]; });
};
`,
  },
  {
    name: "constructor functions",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
class A { #p = 1; static s = 2; static get g() { return this.s + 1; } constructor(x) { this.x = x; } get p() { return this.#p; } set p(v) { this.#p = v; } m() { return this.x; } static of(x) { return new this(x); } toString() { return ${"`"}A(${"$"}{this.x})${"`"}; } *[Symbol.iterator]() { yield 1; yield* [2, 3]; return 4; } }
class B extends A { constructor() { super(7); this.y = 1; } m() { return super.m() + 1; } get p() { return super.p + 10; } toJSON() { return { b: this.y }; } }
function F(n) { this.n = n; } F.prototype.get = function () { return this.n; }; F.make = n => new F(n);
function G() { F.call(this, 5); } G.prototype = Object.create(F.prototype); G.prototype.constructor = G;
class E2 extends Error { constructor(m) { super(m); this.name = 'E2'; this.code = 'X'; } }
export default () => {
  t('func', () => { const f = new F(1), g = new G(); return [f.get(), g.get(), g instanceof F, F.make(2), g, f.constructor === F, Object.keys(f), F.prototype, 'get' in f, f.hasOwnProperty('get')]; });
};
`,
  },
  {
    name: "error classes",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
class A { #p = 1; static s = 2; static get g() { return this.s + 1; } constructor(x) { this.x = x; } get p() { return this.#p; } set p(v) { this.#p = v; } m() { return this.x; } static of(x) { return new this(x); } toString() { return ${"`"}A(${"$"}{this.x})${"`"}; } *[Symbol.iterator]() { yield 1; yield* [2, 3]; return 4; } }
class B extends A { constructor() { super(7); this.y = 1; } m() { return super.m() + 1; } get p() { return super.p + 10; } toJSON() { return { b: this.y }; } }
function F(n) { this.n = n; } F.prototype.get = function () { return this.n; }; F.make = n => new F(n);
function G() { F.call(this, 5); } G.prototype = Object.create(F.prototype); G.prototype.constructor = G;
class E2 extends Error { constructor(m) { super(m); this.name = 'E2'; this.code = 'X'; } }
export default () => {
  t('err', () => { const e = new E2('boom'); return [e instanceof E2, e instanceof Error, String(e), e.name, e.message, e.code, Object.prototype.toString.call(e)]; });
};
`,
  },
  {
    name: "destructuring",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('dest', () => { const { a, b: { c = 5, ...r } = {}, ...rest } = { a: 1, b: { d: 2, e: 3 }, z: 9 }; const [x, , y = 4, ...zs] = [1, 2, undefined, 5, 6]; return [a, c, r, rest, x, y, zs]; });
};
`,
  },
  {
    name: "labels",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('label', () => { const out = []; outer: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { if (j === 1) continue outer; if (i === 2) break outer; out.push(i + ':' + j); } } return out; });
};
`,
  },
  {
    name: "closures in loops",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('closure', () => { const fs = []; for (let i = 0; i < 3; i++) fs.push(() => i); var gs = []; for (var k = 0; k < 3; k++) gs.push(() => k); return [fs.map(f => f()), gs.map(f => f())]; });
};
`,
  },
  {
    name: "try and finally",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('try', () => { const o = []; const f = () => { try { o.push(1); return 'r'; } finally { o.push(2); } }; o.push(f()); try { null.x; } catch ({ message }) { o.push(message); } try { try { throw 1; } finally { o.push('f'); } } catch (e) { o.push(e); } return o; });
};
`,
  },
  {
    name: "switch",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('switch', () => [1, 2, 3, 'x'].map(v => { switch (v) { case 1: return 'one'; case 2: case 3: { return 'few'; } default: return 'other'; } }));
};
`,
  },
  {
    name: "operators",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('ops', () => [1 + '2', '3' * '4', 5 % 3, -5 % 3, 2 ** 10, 7 / 2 | 0, ~5, 1 << 31, 1 >>> 0, -1 >>> 0, -1 >> 1, 5 & 3, 5 | 3, 5 ^ 3, '5' - 2, +true, +'', +' 12 ', +'1x', null + 1, undefined + 1, [] + {}, [] + [], typeof null, void 0, !'', !!'0', '10' < '9', 10 < 9, 'a' < 'b', null ?? 'd', 0 || 'e', 0 ?? 'f', NaN === NaN, null == undefined, null == 0, '1' == 1, [1] == 1]);
};
`,
  },
  {
    name: "toLocaleString",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('loc', () => [(1234567.891).toLocaleString(), (1234).toLocaleString('en-US'), (0.5).toLocaleString('en-US', { minimumFractionDigits: 2 }), (1e6).toLocaleString(), (-1234.5).toLocaleString()]);
};
`,
  },
  {
    name: "matchAll",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('re', () => [...'a1b22'.matchAll(/(?<l>[a-z])(\d+)/g)].map(m => [m.index, m[0], m.groups.l, m[2]]));
};
`,
  },
  {
    name: "regular expressions",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
class A { #p = 1; static s = 2; static get g() { return this.s + 1; } constructor(x) { this.x = x; } get p() { return this.#p; } set p(v) { this.#p = v; } m() { return this.x; } static of(x) { return new this(x); } toString() { return ${"`"}A(${"$"}{this.x})${"`"}; } *[Symbol.iterator]() { yield 1; yield* [2, 3]; return 4; } }
export default () => {
  t('re2', () => { const r = /a(b)?/g; const o = []; let m; while ((m = r.exec('ab a'))) o.push(m[0], m[1], r.lastIndex); return [o, 'x'.match(/y/), 'aXbX'.match(/X/g), 'abc'.search(/c/), 'a.b'.replace(/\./g, () => '-'), 'aBc'.replace(/[A-Z]/g, c => '_' + c.toLowerCase()), /^\p{Lu}/u.test('É'), String(/a\/b/gi), /(?<=\$)\d+/.exec('$42')]; });
};
`,
  },
  {
    name: "sort by several keys",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('sort', () => [{ n: 'b', v: 1 }, { n: 'a', v: 1 }, { n: 'c', v: 0 }].sort((x, y) => x.v - y.v || x.n.localeCompare(y.n)).map(x => x.n));
};
`,
  },
  {
    name: "objects and JSON",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('obj', () => { const o = { b: 1, a: 2, 1: 'x', [${"`"}k${"$"}{1}${"`"}]: 3, get g() { return this.b; }, m() { return 1; } }; delete o.a; return [o, Object.entries(o), Object.assign({}, o, null, { z: 1 }), { ...o, b: 9 }, 'b' in o, o?.q?.r, o.q?.(), Object.fromEntries([['a', 1]]), Object.freeze(o) === o, JSON.stringify(o, null, 2), JSON.stringify({ u: undefined, f() {}, n: null, d: new Date(0), a: [undefined, () => 1], nan: NaN }), JSON.stringify('a"\n\u2028'), JSON.stringify({ a: 1, b: 2 }, ['a']), JSON.stringify({ a: 1 }, (k, v) => typeof v === 'number' ? v + 1 : v), JSON.parse('{"a":[1,2]}', (k, v) => Array.isArray(v) ? v.length : v)]; });
};
`,
  },
  {
    name: "generators",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('gen', () => { function* g(n) { let i = 0; while (i < n) yield i++; return 'end'; } const it = g(2); return [it.next(), it.next(), it.next(), it.next(), [...g(3)], Array.from(g(2)), Math.max(...g(4))]; });
};
`,
  },
  {
    name: "iterators of the program",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('iter', () => { const it = { from: 1, to: 3, [Symbol.iterator]() { let c = this.from, t = this.to; return { next: () => c <= t ? { value: c++, done: false } : { value: undefined, done: true } }; } }; const [a, b] = it; return [[...it], a, b, Math.max(...it), new Set(it), Array.from(it, x => x * 2)]; });
};
`,
  },
  {
    name: "tagged templates",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('tag', () => { const tag = (s, ...v) => s.raw.join('|') + v.join(','); return [tag${"`"}a${"$"}{1}b\n${"$"}{2}c${"`"}, String.raw${"`"}\n${"$"}{1}${"`"}, ${"`"}a${"$"}{[1, 2]}b${"$"}{{}}c${"$"}{null}${"`"}]; });
};
`,
  },
  {
    name: "symbols",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('sym', () => { const s = Symbol('q'); const o = { [s]: 1, a: 2 }; return [o, s.toString(), s.description, Object.keys(o), o[s], typeof s, Symbol.for('z') === Symbol.for('z')]; });
};
`,
  },
  {
    name: "arguments and bind",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('args', () => { function f(a, b = a + 1, ...c) { return [arguments.length, a, b, c, f.length, f.name]; } return [f(1), f(1, 2, 3, 4), f.call(null, 5), f.apply(null, [6, 7]), f.bind(null, 8)(9), (() => {}).name, (function () { return typeof this; }).call(5)]; });
};
`,
  },
  {
    name: "assignment operators",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('comma', () => { let i = 0, j; i++, j = i--; i += 5; i **= 2; j ||= 7; let q = null; q ??= 'n'; let z = 1; z &&= 2; return [i, j, q, z]; });
};
`,
  },
  {
    name: "an unbound name",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('undef', () => undefinedVariable);
};
`,
  },
  {
    name: "a method that is missing",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('notfn', () => { const o = { a: {} }; o.a.b(); });
};
`,
  },
  {
    name: "a call of undefined",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('nofn2', () => { let q; q(); });
};
`,
  },
  {
    name: "a property of null",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('null', () => { const o = { a: null }; return o.a.b.c; });
};
`,
  },
  {
    name: "a frozen object",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('frozen', () => { const o = Object.freeze({ a: 1 }); o.a = 2; return o; });
};
`,
  },
  {
    name: "a malformed URI",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('uri', () => decodeURIComponent('%'));
};
`,
  },
  {
    name: "reduce of nothing",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('reduce', () => [].reduce((a, b) => a));
};
`,
  },
  {
    name: "console.table",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
const issues = [{ filePath: '/a/b/c.ts', symbol: 'foo', line: 3, col: 4, type: 'exports', severity: 'error' }, { filePath: '/a/b/d.ts', symbol: 'bar', type: 'files', severity: 'warn', symbols: [{ symbol: 'x', line: 1 }] }];
export default () => {
  t('table', () => console.table(issues));
};
`,
  },
  {
    name: "console.table with columns",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
const issues = [{ filePath: '/a/b/c.ts', symbol: 'foo', line: 3, col: 4, type: 'exports', severity: 'error' }, { filePath: '/a/b/d.ts', symbol: 'bar', type: 'files', severity: 'warn', symbols: [{ symbol: 'x', line: 1 }] }];
export default () => {
  t('table2', () => console.table(issues, ['symbol', 'line']));
};
`,
  },
  {
    name: "console.table of arrays",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('table3', () => console.table([[1, 2], [3]]));
};
`,
  },
  {
    name: "console.table of an object",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('table4', () => console.table({ a: { x: 1 }, b: { y: 2 } }));
};
`,
  },
  {
    name: "console.table of a map",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('table5', () => console.table(new Map([['k', 1]])));
};
`,
  },
  {
    name: "console.table of primitives",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('table6', () => console.table([1, 'a']));
};
`,
  },
  {
    name: "console.group",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('group', () => { console.group('G'); console.log('in\nner'); console.group(); console.warn('w'); console.groupEnd(); console.info({ a: 1, b: [1, 2] }); console.groupEnd(); console.log('out'); });
};
`,
  },
  {
    name: "console.count",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('count', () => { console.count(); console.count('x'); console.count(); console.countReset(); console.count(); console.assert(1 === 1, 'no'); console.dir({ a: { b: { c: { d: 1 } } } }, { depth: 0 }); });
};
`,
  },
  {
    name: "util.inspect",
    src: String.raw`import util from 'node:util';
const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('insp', () => [util.inspect({ a: 'it\'s', b: "q\"'", c: '${"`"}' }), util.inspect([1, [2, [3, [4, [5]]]]], { depth: 1 }), util.inspect({ a: 1, b: { c: 2 } }, { compact: false }), util.inspect('x'.repeat(5)), util.inspect({ a: 1n, b: Symbol('s'), c: null, d: undefined, e: () => {}, f: class Q {}, g: new Date(0), h: /x/g, i: new Error('m').message, j: -0 }), util.inspect(new Map([[{ a: 1 }, 'v']]), { showHidden: false }), util.inspect({ a: 1 }, { colors: true }), util.inspect({ long: 'a'.repeat(80), b: 1 }), util.inspect(Object.create(null)), util.inspect({ b: 1, a: 2 }, { sorted: true }), util.inspect([, 'a']) && 1, util.inspect('a\nb\'')]);
};
`,
  },
  {
    name: "a circular object",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('circ', () => { const o = { a: 1 }; o.self = o; o.list = [o]; return o; });
};
`,
  },
  {
    name: "long lists",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('long', () => ({ list: Array.from({ length: 120 }, (_, i) => i), words: Array.from({ length: 30 }, (_, i) => 'word' + i), obj: Object.fromEntries(Array.from({ length: 30 }, (_, i) => ['key' + i, i])) }));
};
`,
  },
  {
    name: "nested objects",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('nest', () => [{ a: { b: { c: { d: 1 } } } }, [[[[1]]]], { a: [{ b: 1 }, { c: [1, 2, { d: 3 }] }] }, { 'a-b': 1, 2: 3, valid_id: 4, $x: 5 }]);
};
`,
  },
  {
    name: "node:path",
    src: String.raw`import path from 'node:path';
const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('path', () => [path.relative('/a/b', '/a/c/d.ts'), path.join('a', '..', 'b', './c'), path.resolve('/x', 'y', '../z'), path.basename('/a/b.ts', '.ts'), path.extname('a.b.c'), path.dirname('/a/b/c'), path.parse('/home/u/f.txt'), path.format({ dir: '/x', base: 'y' }), path.normalize('/a//b/../c/'), path.isAbsolute('a'), path.sep, path.posix.join('a', 'b')]);
};
`,
  },
  {
    name: "issues by type",
    src: String.raw`import os from 'node:os';
const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
const issues = [{ filePath: '/a/b/c.ts', symbol: 'foo', line: 3, col: 4, type: 'exports', severity: 'error' }, { filePath: '/a/b/d.ts', symbol: 'bar', type: 'files', severity: 'warn', symbols: [{ symbol: 'x', line: 1 }] }];
export default () => {
  t('group2', () => { const by = {}; for (const i of issues) (by[i.type] ??= []).push(i); return Object.entries(by).map(([k, v]) => ${"`"}${"$"}{k}: ${"$"}{v.map(({ symbol, line = '?' }) => ${"`"}${"$"}{symbol}:${"$"}{line}${"`"}).join(', ')}${"`"}).join(os.EOL); });
};
`,
  },
  {
    name: "a Markdown table",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
const issues = [{ filePath: '/a/b/c.ts', symbol: 'foo', line: 3, col: 4, type: 'exports', severity: 'error' }, { filePath: '/a/b/d.ts', symbol: 'bar', type: 'files', severity: 'warn', symbols: [{ symbol: 'x', line: 1 }] }];
export default () => {
  t('md', () => ['| A | B |', '|:--|--:|', ...issues.map(i => ${"`"}| ${"$"}{i.symbol} | ${"$"}{i.line ?? ''} |${"`"})].join('\n'));
};
`,
  },
  {
    name: "an XML report",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
const issues = [{ filePath: '/a/b/c.ts', symbol: 'foo', line: 3, col: 4, type: 'exports', severity: 'error' }, { filePath: '/a/b/d.ts', symbol: 'bar', type: 'files', severity: 'warn', symbols: [{ symbol: 'x', line: 1 }] }];
export default () => {
  t('xml', () => issues.map(i => ${"`"}<file name="${"$"}{i.filePath.replace(/[<>&"']/g, c => ${"`"}&#${"$"}{c.charCodeAt(0)};${"`"})}" line='${"$"}{i.line}'/>${"`"}).join(''));
};
`,
  },
  {
    name: "util.styleText",
    src: String.raw`import util from 'node:util';
import { styleText } from 'node:util';
const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('style', () => [styleText('red', 'x', { validateStream: false }), util.stripVTControlCharacters('\u001b[31mx\u001b[39m')]);
};
`,
  },
  {
    name: "process.stdout.write",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('write', () => { process.stdout.write('a'); process.stdout.write('b\n'); return process.stdout.isTTY; });
};
`,
  },
  {
    name: "the width of the terminal",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('width', () => [process.stdout.columns, (process.stdout.columns || 80), 'x'.repeat((process.stdout.columns ?? 20) - 10)]);
};
`,
  },
  {
    name: "counting severities",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
const issues = [{ filePath: '/a/b/c.ts', symbol: 'foo', line: 3, col: 4, type: 'exports', severity: 'error' }, { filePath: '/a/b/d.ts', symbol: 'bar', type: 'files', severity: 'warn', symbols: [{ symbol: 'x', line: 1 }] }];
export default () => {
  t('sev', () => { const c = issues.reduce((m, { severity }) => ({ ...m, [severity]: (m[severity] ?? 0) + 1 }), {}); return ${"`"}${"$"}{c.error} error${"$"}{c.error === 1 ? '' : 's'}, ${"$"}{c.warn} warnings${"`"}; });
};
`,
  },
  {
    name: "a file that is missing",
    src: String.raw`import path from 'node:path';
import fs from 'node:fs';
const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('fserr2', () => { try { fs.readFileSync('nope.txt'); } catch (e) { return [e.code, e.syscall, e.path, e.errno]; } });
};
`,
  },
  {
    name: "Intl.Collator and NumberFormat",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('intl', () => [new Intl.NumberFormat('en-US').format(12345.678), ['b10', 'b9', 'a'].sort(new Intl.Collator('en', { numeric: true }).compare), ['b', 'A', 'a', 'B', '_', '1', '-', 'é'].sort((a, b) => a.localeCompare(b)), ['b', 'A', 'a', 'B'].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))]);
};
`,
  },
  {
    name: "sort",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('sorting', () => [5, 1, 4].sort((a, b) => b - a).concat(['b', undefined, 'a'].sort()));
};
`,
  },
  {
    name: "a table of functions",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
const issues = [{ filePath: '/a/b/c.ts', symbol: 'foo', line: 3, col: 4, type: 'exports', severity: 'error' }, { filePath: '/a/b/d.ts', symbol: 'bar', type: 'files', severity: 'warn', symbols: [{ symbol: 'x', line: 1 }] }];
export default () => {
  t('dyn', () => { const h = { exports: s => ${"`"}E:${"$"}{s}${"`"}, files: s => ${"`"}F:${"$"}{s}${"`"} }; return issues.map(i => h[i.type]?.(i.symbol) ?? 'none'); });
};
`,
  },
  {
    name: "structuredClone",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('deep', () => structuredClone({ a: [1, { b: new Date(0) }], m: new Map([[1, 2]]) }));
};
`,
  },
  {
    name: "filter, map and sort",
    src: String.raw`import path from 'node:path';
const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
const issues = [{ filePath: '/a/b/c.ts', symbol: 'foo', line: 3, col: 4, type: 'exports', severity: 'error' }, { filePath: '/a/b/d.ts', symbol: 'bar', type: 'files', severity: 'warn', symbols: [{ symbol: 'x', line: 1 }] }];
export default () => {
  t('chain', () => issues.filter(i => i.line).map(i => ({ ...i, rel: path.relative('/a', i.filePath) })).sort((a, b) => a.rel < b.rel ? -1 : 1));
};
`,
  },
  {
    name: "base64",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('b64', () => Buffer.from('héllo').toString('base64'));
};
`,
  },
  {
    name: "isDeepStrictEqual",
    src: String.raw`import util from 'node:util';
const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('isdeep', () => [util.isDeepStrictEqual({ a: [1] }, { a: [1] }), util.isDeepStrictEqual(new Set([1]), new Set([2]))]);
};
`,
  },
  {
    name: "escaping a regular expression",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('regexesc', () => 'a.b*c'.replace(/[.*+?^${"$"}{}()|[\]\\]/g, '\\$&'));
};
`,
  },
  {
    name: "wrapping words",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('wrap', () => 'the quick brown fox'.replace(/(?![^\n]{1,10}$)([^\n]{1,10})\s/g, '$1\n'));
};
`,
  },
  {
    name: "getters",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('getter', () => { const o = {}; Object.defineProperty(o, 'x', { get: () => 5, enumerable: true }); return [o.x, Object.keys(o), { ...o }]; });
};
`,
  },
  {
    name: "32-bit arithmetic",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('hash', () => 'abc'.split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0));
};
`,
  },
  {
    name: "large numbers",
    src: String.raw`const t = (n, f) => { try { const r = f(); if (r !== undefined) console.log(n, r); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('bits', () => [(1 << 30) * 2, 0xffffffff | 0, 2 ** 53 + 1, 0.1 * 3, 1 / 3, 100 / 3, 1e300 * 1e10]);
};
`,
  },
  {
    name: "BigInt arithmetic",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('big', () => [10n ** 3n, 7n / 2n, -7n / 2n, -7n % 3n, 5n - 8n, 2n * 3n, 1n + 2n, typeof 1n, BigInt(5) + 1n, Number(5n), BigInt('12'), BigInt(1e6)]);
};
`,
  },
  {
    name: "BigInt comparisons",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('bigcmp', () => [1n < 2, 2n >= 2n, 1n == 1, 1n === 1n, 2n > 1.5, 0n == '', 3n == '3']);
};
`,
  },
  {
    name: "BigInt truth",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('bigtruth', () => [0n ? 'y' : 'n', !0n, !!1n, 0n || 'z', 5n && 'w', [0n, 1n].filter(Boolean)]);
};
`,
  },
  {
    name: "BigInt as text",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('bigtext', () => [${"`"}${"$"}{5n}${"`"}, '' + 3n, String(-2n), -3n, (12n).toString(), 'a' + 1n]);
};
`,
  },
  {
    name: "large BigInt",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('bighuge', () => [2n ** 100n, 10n ** 30n / 7n, -(10n ** 30n) % 7n, (10n ** 25n) * 3n - 1n, 10n ** 20n > 1e19, Number(10n ** 20n), BigInt('123456789012345678901234567890') + 1n, 0xffn + 1n]);
};
`,
  },
  {
    name: "BigInt with a number",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('bigmix', () => 1n + 1);
};
`,
  },
  {
    name: "BigInt division by zero",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('bigzero', () => 1n / 0n);
};
`,
  },
  {
    name: "BigInt of a fraction",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('bigfrac', () => BigInt(1.5));
};
`,
  },
  {
    name: "toPrecision",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('prec', () => [(0.12345).toPrecision(2), (123.456).toPrecision(4), (99.99).toPrecision(3), (1).toPrecision(3), (0).toPrecision(3), (0.000123).toPrecision(2), (1234.5).toPrecision(4), (-5.55).toPrecision(2), (9.96).toPrecision(2), (0.1).toPrecision(17), (12).toPrecision(2)]);
};
`,
  },
  {
    name: "the text of a function",
    src: String.raw`const t = (n, f) => { try { console.log(n, f()); } catch (e) { console.log(n, 'threw', e.name, e.message); } };
export default () => {
  t('fntext', () => [String(Map), ${"`"}${"$"}{Set}${"`"}, Function.prototype.toString.call(Object), String(Math.max), String(class Q { a() {} }), String((a, b) => a + b)]);
};
`,
  },
  {
    name: "lodash reads the names of constructors",
    src: String.raw`export default () => console.log([Map.name, Set.name, Object.name, ({}).constructor.name, (() => {}).constructor.name], Function.prototype.toString.call(Map));
`,
  },
  {
    name: "maps and sets with many entries",
    src: String.raw`export default () => {
  const m = new Map(), s = new Set();
  for (let i = 0; i < 500; i++) { m.set('k' + (i * 7) % 211, i); s.add(i % 97); }
  m.delete('k5'); m.set('k5', 'again'); m.set(NaN, 1); m.set(NaN, 2); m.set(-0, 'z');
  console.log(m.size, s.size, m.get('k5'), [...m.keys()].at(-3), m.get(NaN), m.get(0), m.has('k999'), s.has(96), s.has(97));
  m.clear(); m.set('a', 1); console.log(m);
};
`,
  },
  {
    name: "var is visible before its declaration",
    src: String.raw`export default () => { console.log(typeof a, f()); if (true) { var a = 1; } function f() { return a; } console.log(a, f()); };
`,
  },
  {
    name: "callbacks run when the program is done",
    src: String.raw`export default async () => {
  setTimeout(() => console.log('timer'), 5); setTimeout(() => console.log('sooner'), 1);
  process.nextTick(() => console.log('tick'));
  process.on('exit', () => console.log('exit')); console.log('body'); await null; console.log('after await');
};
`,
  },
  {
    name: "asynchronous functions that are waited for",
    src: String.raw`const f = async x => { console.log('start', x); await null; console.log('f', x); return x * 2; };
export default async () => { console.log(await f(1)); await f(2); for (const x of [3, 4]) await f(x); const p = f(5); await p; await Promise.resolve(6).then(x => console.log('then', x)).then(() => console.log('then again')); console.log('end'); };
`,
  },
  {
    name: "an asynchronous function nobody waits for",
    src: String.raw`const f = async () => { await null; console.log('late'); };
export default () => { f(); console.log('first'); };
`,
    expect: "doubt: the order in which asynchronous functions print",
  },
  {
    name: "a callback of a promise that prints",
    src: String.raw`export default () => { Promise.resolve(1).then(v => console.log(v)); console.log('first'); };
`,
    expect: "doubt: the order in which asynchronous functions print",
  },
  {
    name: "asynchronous functions that print in turn",
    src: String.raw`const f = async x => { await null; console.log(x); await null; console.log(x); };
export default async () => { await Promise.all([f(1), f(2)]); };
`,
    expect: "doubt: the order in which asynchronous functions print",
  },
  {
    name: "a generator that prints",
    src: String.raw`function* g() { console.log('a'); yield 1; console.log('b'); }
export default () => { for (const x of g()) console.log(x); };
`,
    expect: "doubt: the order in which asynchronous functions print",
  },
  {
    name: "setting what has only a getter",
    src: String.raw`class A { get p() { return 1; } } class B extends A {}
export default () => { for (const o of [new A(), new B(), { get p() { return 2; } }]) try { o.p = 5; } catch (e) { console.log(e.message); } };
`,
  },
  {
    name: "graphemes",
    src: String.raw`export default () => console.log([...new Intl.Segmenter().segment('a👨‍👩‍👧é🇫🇷')].map(x => x.segment.length), [...'👍🏽'].length);
`,
  },
  {
    name: "dates in UTC",
    src: String.raw`export default () => { const d = new Date('2024-02-29T12:34:56.789Z'); console.log(d, d.toISOString(), d.getTime(), d.getFullYear(), d.getMonth(), d.getDate(), d.getDay(), JSON.stringify({ d })); };
`,
  },
  {
    name: "a class that extends Array",
    src: String.raw`class Rows extends Array { total() { return this.reduce((a, b) => a + b, 0); } }
export default () => { const r = new Rows(); r.push(1, 2, 3); console.log(r.length, r.total(), r instanceof Rows, r instanceof Array, Array.isArray(r), [...r]); };
`,
  },
  {
    name: "a module of Node that it does not have",
    src: String.raw`import { execSync } from 'node:child_process';
export default () => console.log(String(execSync('echo hi')));
`,
    expect: "doubt: \"execSync\" of a module of Node.js",
  },
  {
    name: "a network request",
    src: String.raw`export default async () => { const r = await fetch('https://example.com'); console.log(r.status); };
`,
    expect: "doubt: the global \"fetch\"",
  },
];
