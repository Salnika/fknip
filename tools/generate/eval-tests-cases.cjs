// The cases of tools/generate/eval-tests.cjs: group name -> list of { name, src | files, entry?, calls? }.
// `src` is the text of the entry file (config.ts unless `entry` says otherwise); `files` adds
// other files. Keep every case small and about one thing; the expectation comes from Node.
const r = String.raw;

const language = [
  { name: 'number arithmetic', src: r`export default [0.1 + 0.2, 1 / 3, 1e21, 1e-7, 0xff, 0b101, 0o17, 1_000, 5 % 3, -5 % 3, 5.5 % 2, 2 ** 10, 2 ** -1, 7 / 2, 1 / 0, -1 / 0, 0 / 0]` },
  { name: 'number bit operators', src: r`export default [7 / 2 | 0, 1 << 31, 1 >>> 0, -1 >>> 0, -9 >> 1, ~5, 5 & 3, 5 | 3, 5 ^ 3, 2 ** 32 | 0, 1 << 33]` },
  { name: 'number to string', src: r`export default [String(1e21), String(1e-7), String(123456789012345680000), String(0.000001), String(-0), (255).toString(16), (255).toString(2), (-255).toString(36), 1.5.toFixed(1), (1.005).toFixed(2), (0).toFixed(2), (1234.5678).toFixed(0), 100 + '', 1 / 3 + '']` },
  { name: 'string to number', src: r`export default [+'12', +' 12 ', +'', +'1e3', +'0x1f', +'abc', +'1.5.2', Number('  '), Number(null), Number(undefined), Number(true), Number([5]), Number([1, 2]), Number({}), parseInt('12px'), parseInt('0x1f'), parseInt('101', 2), parseInt(''), parseFloat('3.14abc'), parseFloat('.5'), parseFloat('-1e2x')]` },
  { name: 'string concatenation and templates', src: 'const n = 3, o = { a: 1 }, arr = [1, [2, 3]];\nexport default [`a${n}b`, `${o}`, `${arr}`, "x" + 1 + 2, 1 + 2 + "x", `${null} ${undefined} ${true}`, `line\n2`, `\\${n}`, "a" + [] + {}, `${() => 1}`.length > 0]' },
  { name: 'string escapes', src: r`export default ['\x41\u0042\u{1F600}\n\t\\\'', "\"", '\0'.length, 'a\
b', '😀'.length, '😀'.charCodeAt(0), '😀'.codePointAt(0), [...'a😀b'].length]` },
  { name: 'equality', src: r`export default [1 == '1', 1 === '1', null == undefined, null === undefined, NaN == NaN, [] == '', [1] == 1, '0' == false, null == 0, undefined == 0, 'a' == 'a', {} == {}, [] === [], true == 1, '' == 0, Object.is(NaN, NaN), Object.is(0, -0)]` },
  { name: 'relational operators', src: r`export default [1 < 2, 'a' < 'b', 'a' < 'B', '10' < '9', 10 < 9, '10' < 9, null < 1, undefined < 1, 'abc' < 'abd', 2 >= 2, [2] > 1, NaN < 1, 'a' > 'A']` },
  { name: 'typeof', src: r`class C {} function f() {}
export default [typeof 1, typeof 'a', typeof true, typeof undefined, typeof null, typeof {}, typeof [], typeof f, typeof C, typeof (() => 1), typeof Symbol(), typeof 10n, typeof notDeclared, typeof Math, typeof JSON.parse, typeof /a/, typeof new Map(), typeof process, typeof require, typeof window]` },
  { name: 'logical operators', src: r`export default [0 || 'a', 1 && 'b', null ?? 'c', 0 ?? 'd', '' || null || 0, 1 && 0 && 2, !0, !!'a', !null, false || undefined, (0, 1, 2), void 0, null?.x, undefined?.[1], ({ a: { b: 1 } }).a?.b, ({}).a?.b.c.d, (null as any)?.f(), ({ f() { return 7 } }).f?.()]` },
  { name: 'assignment operators', src: r`let a = 1; a += 2; a *= 3; a -= 1; a /= 2; a **= 2; a %= 7; let s = 'x'; s += 1; let n: any = null; n ??= 5; n ||= 6; n &&= 7; let u: any; u ||= 'u'; let i = 0; const seq = [i++, i++, ++i, i--, --i, i]; let b = 6; b <<= 2; b >>= 1; b |= 1; b &= 6; b ^= 5;
export default { a, s, n, u, seq, b }` },
  { name: 'array destructuring', src: r`const [a, , b = 5, ...rest] = [1, 2, undefined, 4, 5]; const [[x], [y = 2] = []] = [[1]]; let p = 1, q = 2; [p, q] = [q, p]; const [c1, c2] = 'hi';
export default { a, b, rest, x, y, p, q, c1, c2 }` },
  { name: 'object destructuring', src: r`const { a, b: { c = 3, d } = {}, e = 'e', ...rest } = { a: 1, b: { d: 4 }, f: 6, g: 7 }; const key = 'k'; const { [key]: computed, ['x' + 1]: x1 = 9 } = { k: 'kv' }; const { length } = 'abc'; let m, n; ({ m, n = 2 } = { m: 1 });
export default { a, c, d, e, rest, computed, x1, length, m, n }` },
  { name: 'parameter destructuring', src: r`const f = ({ a, b = 2 }: any, [c, d]: any = [3, 4], ...rest: any[]) => [a, b, c, d, rest]; function g({ x = 1 } = {}) { return x }
export default [f({ a: 1 }), f({ a: 1, b: 9 }, [5, 6], 7, 8), g(), g({ x: 5 }), g({})]` },
  { name: 'spread', src: r`const a = [1, 2], o = { x: 1, y: 2 }; const f = (...args: any[]) => args.length;
export default { arr: [...a, 3, ...a], obj: { ...o, y: 3, ...{ z: 4 } }, str: [...'ab'], call: f(...a, ...a), over: { y: 0, ...o }, nul: { ...null, ...undefined, a: 1 }, strObj: { ...'ab' }, arrObj: { ...['p', 'q'] }, set: [...new Set([1, 1, 2])], map: [...new Map([[1, 2]])] }` },
  { name: 'conditionals', src: r`const pick = (n: number) => { if (n < 0) return 'neg'; else if (n === 0) return 'zero'; return n > 10 ? 'big' : 'small' };
export default [pick(-1), pick(0), pick(5), pick(50), true ? 1 : 2, null ? 1 : 2]` },
  { name: 'switch', src: r`const f = (x: any) => { let out = ''; switch (x) { case 1: out += 'one'; case 2: out += 'two'; break; case 'a': out += 'A'; break; default: out += 'dflt'; case 3: out += 'three' } return out };
export default [f(1), f(2), f('a'), f(3), f(9), f('1')]` },
  { name: 'loops', src: r`const out: any[] = []; for (let i = 0; i < 3; i++) out.push(i); let n = 0; while (n < 3) n++; do { n += 10 } while (n < 5); for (const v of [1, 2]) out.push(v * 10); for (const k in { a: 1, b: 2 }) out.push(k); for (const [k, v] of Object.entries({ p: 1 })) out.push(k + v); for (const i in ['x', 'y']) out.push(i); for (const ch of 'hi') out.push(ch);
export default { out, n }` },
  { name: 'break continue and labels', src: r`const out: number[] = []; outer: for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) { if (j === 2) continue outer; if (i === 3) break outer; out.push(i * 10 + j) } } let k = 0; for (;;) { if (++k > 4) break; if (k % 2) continue; out.push(k) } blk: { out.push(100); break blk; }
export default out` },
  { name: 'closures in loops', src: r`const fs: Array<() => number> = []; for (let i = 0; i < 3; i++) fs.push(() => i); var gs: Array<() => number> = []; for (var j = 0; j < 3; j++) gs.push(() => j); const hs: any[] = []; for (const x of [1, 2]) hs.push(() => x);
export default [fs.map(f => f()), gs.map(g => g()), hs.map(h => h())]` },
  { name: 'try catch finally', src: r`const run = (f: () => any) => { const log: any[] = []; try { log.push(f()) } catch (e: any) { log.push(e instanceof Error ? e.name + ':' + e.message : e) } finally { log.push('fin') } return log };
const g = () => { try { return 'try' } finally { /* runs */ } }; const h = () => { try { throw 1 } catch { return 'caught' } }; const k = () => { for (const x of [1, 2]) { try { continue } finally { } } return 'done' };
export default [run(() => 1), run(() => { throw new TypeError('bad') }), run(() => { throw 'str' }), run(() => (null as any).x), g(), h(), k()]` },
  { name: 'error objects', src: r`class MyError extends Error { code = 42; constructor(m: string) { super(m); this.name = 'MyError' } } const e = new MyError('boom'); const c = new Error('outer', { cause: e });
export default [e.message, e.name, e.code, e instanceof Error, e instanceof MyError, String(e), c.cause === e, new RangeError('r').name, String(new Error('x')), Object.keys(new Error('y')), new Error().message]` },
  { name: 'functions', src: r`function decl(a: number, b = a + 1, ...rest: number[]) { return [a, b, rest] } const expr = function named() { return typeof named }; const arrow = (x: number) => x * 2; const iife = (() => 'iife')(); function hoisted() { return later() } function later() { return 'later' }
export default [decl(1), decl(1, 5, 6, 7), expr(), arrow(4), iife, hoisted(), decl.length, decl.name, arrow.name, (function () { return arguments.length })(1, 2, 3), ((a, b) => a)(1)]` },
  { name: 'closures and recursion', src: r`const counter = () => { let n = 0; return { inc: () => ++n, get: () => n } }; const c = counter(); c.inc(); c.inc(); const fib = (n: number): number => n < 2 ? n : fib(n - 1) + fib(n - 2); const compose = (...fns: Function[]) => (x: any) => fns.reduceRight((acc, f) => f(acc), x); const memo: Record<number, number> = {}; const fact = (n: number): number => memo[n] ??= n <= 1 ? 1 : n * fact(n - 1);
export default [c.get(), fib(15), compose((x: number) => x + 1, (x: number) => x * 2)(5), fact(10), Object.keys(memo).length]` },
  { name: 'this and call apply bind', src: r`const obj = { n: 1, get() { return this.n }, arrow: () => typeof this, nested() { return [1].map(() => this.n) } }; function who(this: any, a: number, b: number) { return [this?.n, a, b] } const bound = who.bind({ n: 9 }, 1);
export default [obj.get(), obj.arrow(), obj.nested(), who.call({ n: 2 }, 1, 2), who.apply({ n: 3 }, [4, 5]), bound(7), (0, obj.get).call({ n: 5 }), bound.name]` },
  { name: 'classes', src: r`class A { x = 1; static s = 's'; #priv = 7; constructor(public y = 2) {} get z() { return this.x + this.y } set z(v) { this.x = v } m() { return 'A.m' } static make() { return new this(5) } priv() { return this.#priv } toString() { return 'A!' } }
class B extends A { x = 10; constructor() { super(3) } m() { return super.m() + '>B.m' } static s2 = B.s + '2' } const a = new A(), b = new B(); a.z = 4;
export default [a.x, a.y, a.z, b.x, b.y, b.z, b.m(), A.s, B.s, B.s2, A.make().y, a.priv(), String(a), a + '', b instanceof A, a instanceof B, typeof A, A.name, b.constructor.name, Object.keys(b), JSON.stringify(b)]` },
  { name: 'members read through super', src: r`class Node { get names() { return {} } static get kind() { return 'node' } static make() { return 'made' } } class Parent extends Node { constructor(public nodes: any[] = []) { super() } get names() { return this.nodes.reduce((names, n) => Object.assign(names, n.names), {}) } }
class Block extends Parent {} class If extends Block { constructor(public condition: string, nodes: any[]) { super(nodes) } get names() { const names: any = super.names; names[this.condition] = 2; return names } static get kind() { return super.kind + '/if' } static make() { return super.make() + '!' } missing() { return (super.names as any).nothing } }
class Leaf extends Node { constructor(public n: string) { super() } get names() { return { [this.n]: 1 } } } const inner = new If('c', [new Leaf('q')]);
export default [new Node().names, inner.names, new Parent([inner, new Leaf('z')]).names, If.kind, If.make(), typeof inner.missing()]` },
  { name: 'class fields and static blocks', src: r`let order: string[] = []; class P { a = order.push('P.a'); constructor() { order.push('P.ctor') } } class C extends P { b = order.push('C.b'); static count = 0; static { C.count = 5 } constructor() { super(); order.push('C.ctor') } static inc() { return ++this.count } ['comp' + 'uted'] = 1; arrow = () => this.b } const c = new C(); C.inc();
export default { order, count: C.count, keys: Object.keys(c).filter(k => k !== 'arrow'), arrow: c.arrow() }` },
  { name: 'class instance as value', src: r`class Config { name = 'cfg'; items = [1, 2]; get computed() { return 1 } method() {} } export default new Config()` },
  { name: 'object literals', src: r`const k = 'dyn', v = 1; const o = { v, [k]: 2, ['a' + 'b']: 3, 'quoted-key': 4, 5: 'five', method() { return this.v }, get g() { return this.v + 1 }, async am() { return 1 }, nested: { deep: [1, { x: 1 }] } };
export default { o, m: o.method(), g: o.g, keys: Object.keys(o), has: 'g' in o, dup: { a: 1, b: 2, a: 3 } }` },
  { name: 'property order with numeric keys', src: r`const o: any = { b: 1, 2: 'two', a: 2, 1: 'one', '-1': 'neg', '01': 'lead' }; o[0] = 'zero'; o.c = 3;
export default [Object.keys(o), JSON.stringify(o), Object.keys({ ...o, 10: 1 }), Object.keys(Object.assign({ z: 1 }, { 5: 1, y: 1 }))]` },
  { name: 'getters and setters', src: r`let log: any[] = []; const o = { _v: 1, get v() { log.push('get'); return this._v }, set v(x) { log.push('set' + x); this._v = x } }; o.v = 5; const r = o.v; const copy = { ...o };
export default { r, log, copy, own: Object.getOwnPropertyDescriptor(copy, 'v')?.value }` },
  { name: 'delete in and instanceof', src: r`const o: any = { a: 1, b: 2 }; delete o.a; const arr = [1, 2, 3];
export default ['a' in o, 'b' in o, 'toString' in o, 0 in arr, 5 in arr, 'length' in arr, [] instanceof Array, [] instanceof Object, {} instanceof Object, (() => 1) instanceof Function, /a/ instanceof RegExp, new Map() instanceof Map, Object.keys(o)]` },
  { name: 'comma void and sequence', src: r`let x = 0; const y = (x++, x++, x); const z = void x;
export default [x, y, z === undefined]` },
  { name: 'var hoisting and function scope', src: r`function f() { const before = typeof v; var v = 1; { var w = 2; let hidden = 3 } return [before, v, w, typeof hidden] } var top = 1; { var top = 2 }
export default [f(), top]` },
  { name: 'async and promises', src: r`const wait = async (v: number) => v * 2; const chain = Promise.resolve(1).then(v => v + 1).then(v => v * 10); const all = Promise.all([wait(1), 2, Promise.resolve(3)]);
export default (async () => ({ a: await wait(2), chain: await chain, all: await all, thenable: await { then(r: any) { r('thenable') } }, plain: await 5, settled: await Promise.allSettled([Promise.resolve(1)]), race: await Promise.race([Promise.resolve('first'), wait(2)]) }))()` },
  { name: 'promise constructor and catch', src: r`const p = new Promise<number>(resolve => resolve(7)); const rejected = async () => { throw new Error('nope') };
export default (async () => { let caught = ''; try { await rejected() } catch (e: any) { caught = e.message } const viaCatch = await rejected().catch(e => 'recovered:' + e.message); const fin: string[] = []; await Promise.resolve(1).finally(() => fin.push('f')); return { p: await p, caught, viaCatch, fin } })()` },
  { name: 'top level await', src: r`const v = await Promise.resolve({ loaded: true }); const [a, b] = await Promise.all([1, 2].map(async n => n + 1));
export default { ...v, a, b }` },
  { name: 'tagged templates', src: 'const tag = (strings: TemplateStringsArray, ...vals: any[]) => strings.raw.join("|") + "#" + vals.join(",") + "#" + strings.length;\nexport default [tag`a${1}b${2}c`, String.raw`x\\ny${1}`, tag``, ((s: any) => s[0])`plain`]' },
  { name: 'symbols', src: r`const s = Symbol('desc'); const o = { [s]: 1, a: 2 };
export default [typeof s, s.description, s.toString(), Object.keys(o), o[s], Symbol.for('k') === Symbol.for('k'), s === s, Symbol('x') === Symbol('x'), typeof Symbol.iterator]` },
  { name: 'iteration helpers', src: r`const m = new Map([['a', 1], ['b', 2]]); const s = new Set(['x', 'y']); const out: any[] = []; for (const [k, v] of m) out.push(k + v); for (const v of s) out.push(v); for (const [i, v] of ['p', 'q'].entries()) out.push(i + v); for (const k of m.keys()) out.push(k); for (const v of Object.values({ z: 26 })) out.push(v);
export default out` },
  { name: 'exceptions cross function calls', src: r`const deep = (n: number): number => { if (n === 0) throw new Error('bottom'); return deep(n - 1) }; let msg = ''; try { deep(20) } catch (e: any) { msg = e.message } const safe = (f: () => any, d: any) => { try { return f() } catch { return d } };
export default [msg, safe(() => JSON.parse('{bad'), 'fallback'), safe(() => JSON.parse('[1]'), 'fallback')]` },
  { name: 'getter on exported object is read when printed', src: r`export default { get lazy() { return ['computed'] }, plain: 1 }` },
  { name: 'optional call and nullish chains', src: r`const o: any = { a: null, f: null, g: () => 'g', list: [{ v: 1 }] };
export default [o.a?.b, o.f?.(), o.g?.(), o.list?.[0]?.v, o.list?.[5]?.v, o.missing?.deep.deeper, o?.['g'](), (o.a ?? {}).x, o.a?.b ?? 'dflt']` },
  { name: 'exponent and unary', src: r`export default [-(2 ** 2), (-2) ** 2, +true, -'3', +[], +{}, -null, typeof -undefined, !'' + 1, +'1' + +'2', - -1, 2 ** 3 ** 2]` },
  { name: 'string comparison and sort', src: r`export default [['b', 'a', 'C', 'ä', '10', '9', 'B'].sort(), [10, 9, 1, 100].sort(), [10, 9, 1, 100].sort((a, b) => a - b), [3, 1, 2].sort((a, b) => b - a), ['b', undefined, 'a'].sort(), [{ n: 2, k: 'a' }, { n: 1, k: 'b' }, { n: 2, k: 'c' }, { n: 1, k: 'd' }].sort((x, y) => x.n - y.n).map(x => x.k).join(''), ['a', 'B', 'c'].sort((x, y) => x.localeCompare(y)), [1, 2, 3].toSorted((a, b) => b - a), [1, 2, 3].reverse()]` },
  { name: 'mutation through references', src: r`const base = { list: [1], nested: { n: 1 } }; const alias = base; alias.list.push(2); alias.nested.n++; const copy = { ...base }; copy.list.push(3); copy.nested = { n: 100 }; const arr = [base, base]; arr[0].list.length = 1;
export default { base, same: arr[0] === arr[1], copyNested: copy.nested.n }` },
  { name: 'array length and holes', src: r`const a: any[] = [1, 2, 3]; a.length = 2; a[4] = 5; const b = [, 1, , 2]; const c = new Array(3); const d = Array(2).fill(0); const e = Array.from({ length: 3 }, (_, i) => i * 2);
export default [a, a.length, b.length, 1 in b, c.length, d, e]` },
  { name: 'json roundtrip', src: r`const v = { a: [1, 'two', null, true, { b: undefined, c: () => 1, d: NaN, e: Infinity, g: 'é\n"' }], u: undefined, n: -0, big: 1e21, small: 1e-7 };
export default [JSON.stringify(v), JSON.stringify(v, null, 2), JSON.stringify([undefined, function () {}]), JSON.stringify('s'), JSON.stringify(undefined), JSON.stringify({ toJSON() { return 'custom' } }), JSON.stringify({ a: 1, b: 2, c: 3 }, ['a', 'c']), JSON.stringify({ a: 1, b: 'x' }, (k, val) => typeof val === 'number' ? val + 1 : val), JSON.stringify({ a: [] }, null, '\t'), JSON.parse('{"x":[1,{"y":null}],"z":"\\u0041"}'), JSON.parse(' 12 '), JSON.stringify(new Map([[1, 2]])), JSON.stringify(/re/), JSON.stringify({ a: [{}], b: {} }, null, 1)]` },
  { name: 'explicit throw fails the load', src: r`const ok = 1; throw new Error('config is broken'); export default ok` },
  { name: 'throw of a non error value fails the load', src: r`if (!process.env.FKNIP_SURELY_UNSET) { throw new TypeError('need ' + ['a', 'b'].join('+')) } export default 1` },
  // Node fails these loads. fknip reports a load error only for what the program throws
  // itself; an error the engine raises may be the evaluator's own mistake, so the value is
  // unknown instead (`expect` replaces Node's answer).
  { name: 'reference error makes the value unknown', src: r`export default { v: defineSomethingUnknown({ a: 1 }) }`, expect: '{"$opaque":"threw: defineSomethingUnknown is not defined"}' },
  { name: 'type error on undefined makes the value unknown', src: r`const o: any = {}; export default o.missing.property`, expect: `{"$opaque":"threw: Cannot read properties of undefined (reading 'property')"}` },
  { name: 'calling a non function makes the value unknown', src: r`const o: any = { x: 1 }; export default o.x()`, expect: '{"$opaque":"threw: x is not a function"}' },
  { name: 'caught errors do not fail the load', src: r`let value = 'initial'; try { value = (undefined as any).x } catch { value = 'recovered' } try { nope() } catch (e: any) { value += ':' + e.name + ':' + e.message } declare const nope: any;
export default value` },
  { name: 'generator functions used for arrays', src: r`function* gen() { yield 1; yield* [2, 3]; return 4 } function* count(n: number) { for (let i = 0; i < n; i++) yield i }
export default [[...gen()], Array.from(gen(), x => x * 2), [...count(3)], Object.fromEntries((function* () { yield ['a', 1] })())]` },
];

const builtin = [
  { name: 'Object keys values entries', src: r`const o = { b: 1, a: [2], c: { d: 3 } }; export default [Object.keys(o), Object.values(o), Object.entries(o), Object.keys('ab'), Object.keys([7, 8]), Object.entries([7]), Object.keys(5 as any), Object.values('hi')]` },
  { name: 'Object assign fromEntries freeze', src: r`const t = { a: 1 }; const r = Object.assign(t, { b: 2 }, null, { a: 3 }, 'xy'); const f = Object.freeze({ x: [1] }); f.x.push(2);
export default [t, r === t, Object.fromEntries([['k', 1], ['j', 2]]), Object.fromEntries(new Map([['m', 1]])), Object.fromEntries(Object.entries({ a: 1, b: 2 }).map(([k, v]) => [k.toUpperCase(), v * 2])), f, Object.isFrozen(f), Object.entries({}).length]` },
  { name: 'Object defineProperty and descriptors', src: r`const o: any = {}; Object.defineProperty(o, 'hidden', { value: 1 }); Object.defineProperty(o, 'shown', { value: 2, enumerable: true }); Object.defineProperty(o, 'got', { get: () => 3, enumerable: true }); Object.defineProperties(o, { p: { value: 4, enumerable: true } });
export default [o, o.hidden, Object.keys(o), Object.getOwnPropertyNames(o).sort(), 'hidden' in o, Object.hasOwn(o, 'hidden'), o.hasOwnProperty('shown'), o.hasOwnProperty('nope'), Object.getOwnPropertyDescriptor(o, 'shown')?.value, JSON.stringify(o)]` },
  { name: 'a defined getter runs when the property is read', entry: 'config.mjs', src: r`let runs = 0;
const o = Object.create(null, { file: { get: () => { runs++; return '/a/b.js' }, enumerable: true }, dir: { get() { return o.file.slice(0, 2) } } });
const before = runs;
let kept = 1;
const p = Object.defineProperty({}, 'n', { get: () => kept, set: v => { kept = v * 2 }, enumerable: true, configurable: true });
p.n = 5;
const n = p.n;
Object.defineProperty(p, 'n', { value: 'plain', enumerable: true });
const q = Object.defineProperty({}, 'gone', { get: () => 'here', configurable: true });
const seen = q.gone;
delete q.gone;
export default [before, o.dir, runs, Object.keys(o), n, p.n, p, seen, q.gone]` },
  { name: 'Object create and prototypes', src: r`const proto = { inherited: 1, hi() { return 'hi ' + this.own } }; const o = Object.create(proto); o.own = 2; const bare = Object.create(null); bare.x = 1;
export default [o.inherited, o.hi(), Object.keys(o), bare, Object.getPrototypeOf(o) === proto, { __proto__: proto, mine: 1 }.inherited, Object.keys({ __proto__: proto, mine: 1 })]` },
  { name: 'Object groupBy and entries of map', src: r`export default [Object.groupBy([1, 2, 3, 4], n => n % 2 ? 'odd' : 'even'), Object.entries({ a: 1 }).flat(), Object.is('a', 'a'), Object.hasOwn([1], 0), Object.hasOwn('ab', 'length')]` },
  { name: 'Array map filter reduce', src: r`const a = [1, 2, 3, 4]; export default [a.map((x, i, all) => x * i + all.length), a.filter(x => x % 2), a.reduce((s, x) => s + x), a.reduce((s, x) => s + x, 10), a.reduceRight((s, x) => s + x, ''), a.flatMap(x => [x, [x]]), [[1, [2]], [3]].flat(), [[1, [2, [3]]]].flat(Infinity), a.find(x => x > 2), a.findIndex(x => x > 2), a.findLast(x => x < 3), a.findLastIndex(x => x > 9), a.some(x => x > 3), a.every(x => x > 3), a.filter(Boolean).length, ['a', '', null, 0, 'b'].filter(Boolean)]` },
  { name: 'Array search and slice', src: r`const a = ['a', 'b', 'c', 'b', NaN]; export default [a.includes('b'), a.includes(NaN), a.indexOf('b'), a.lastIndexOf('b'), a.indexOf(NaN), a.indexOf('z'), a.slice(1, 3), a.slice(-2), a.slice(), a.at(-1), a.at(0), a.at(9), a.concat('x', ['y', ['z']]), a.join('-'), [1, [2, [3]]].join(), [null, undefined, 1].join('+'), a.with(0, 'A')[0], a.includes('b', 4), a.indexOf('b', 2)]` },
  { name: 'Array mutation', src: r`const a = [3, 1, 2]; const pushed = a.push(4, 5); const popped = a.pop(); const shifted = a.shift(); const unshifted = a.unshift(9, 8); const spliced = a.splice(1, 2, 'x' as any); const b = [1, 2, 3, 4, 5]; const removed = b.splice(-2); const c = [1, 2, 3]; c.splice(1, 0, 10, 11); const d = [1, 2, 3].fill(0, 1); const e = [1, 2, 3]; e.reverse(); 
export default { a, pushed, popped, shifted, unshifted, spliced, b, removed, c, d, e, ts: [1, 2, 3].toSpliced(0, 1), tr: [1, 2].toReversed() }` },
  { name: 'Array static', src: r`export default [Array.isArray([]), Array.isArray({ length: 0 }), Array.from('abc'), Array.from(new Set([1, 1, 2])), Array.from(new Map([['a', 1]])), Array.from({ length: 2 }), Array.from([1, 2], x => x * 2), Array.of(1, 2), Array.from({ length: 2, 0: 'a', 1: 'b' }), Array.from([1, 2].keys()), Array.from(new Map([['a', 1]]).values()), [...Array(3).keys()], Array.from('ab', (c, i) => c + i)]` },
  { name: 'Array forEach entries keys', src: r`const out: any[] = []; [1, 2].forEach((v, i) => out.push([i, v])); export default [out, [...['a', 'b'].entries()], [...['a', 'b'].keys()], [...['a', 'b'].values()], [3, 4].toString(), String([1, [2, 3]]), [] + '', [1].length]` },
  { name: 'String search and slice', src: r`const s = 'Hello, World'; export default [s.length, s.charAt(1), s[1], s[99], s.at(-1), s.charCodeAt(0), s.indexOf('o'), s.indexOf('o', 5), s.lastIndexOf('o'), s.includes('World'), s.startsWith('Hell'), s.startsWith('World', 7), s.endsWith('World'), s.endsWith('Hello', 5), s.slice(7), s.slice(-5, -1), s.slice(3, 1), s.substring(3, 1), s.substring(-2, 2), s.substr(7, 3), s.substr(-5), s.search(/o/), s.indexOf(''), s.codePointAt(0)]` },
  { name: 'String transform', src: r`export default ['  pad '.trim(), ' a '.trimStart(), ' a '.trimEnd(), 'aBc'.toUpperCase(), 'aBc'.toLowerCase(), 'ß'.toUpperCase(), 'İ'.toLowerCase().length, 'ab'.repeat(3), ''.repeat(5), '5'.padStart(3, '0'), '5'.padEnd(3, 'ab'), 'abc'.padStart(2), 'a'.concat('b', 1 as any), 'a-b-c'.split('-'), 'a-b-c'.split('-', 2), 'abc'.split(''), 'abc'.split(), ''.split(','), ''.split(''), 'a,b;c'.split(/[,;]/), 'a1b22c'.split(/(\d+)/), 'x'.localeCompare('y'), 'a'.localeCompare('a'), 'abc'.at(1), String.fromCharCode(72, 105), String.fromCodePoint(128512).length]` },
  { name: 'String replace', src: r`export default ['a-b-c'.replace('-', '+'), 'a-b-c'.replaceAll('-', '+'), 'a-b-c'.replace(/-/g, '+'), 'abc'.replace(/(b)(c)/, '[$2$1$&$$]'), 'abc'.replace('b', '$&$&'), 'john smith'.replace(/(\w+)\s(\w+)/, '$2, $1'), 'aaa'.replace(/a/g, (m, i) => m.toUpperCase() + i), 'x1y22'.replace(/\d+/g, d => String(d.length)), 'abc'.replace(/(?<first>a)/, '$<first>$<first>'), 'a.b'.replaceAll('.', '/'), 'abc'.replace('z', 'y'), 'aXbXc'.replace(/x/gi, ''), 'abc'.replace(/b/, () => '$1'), 'path/to/file.ts'.replace(/\.[^.]+$/, ''), 'CamelCaseName'.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()]` },
  { name: 'RegExp test exec match', src: r`const re = /(\d+)-(?<word>[a-z]+)/; const m = re.exec('x 12-ab y')!; const g = /a(b)?/g; const all = [...'ab a ab'.matchAll(g)].map(x => [x[0], x[1], x.index]);
export default [re.test('1-a'), re.test('1-'), m[0], m[1], m.groups!.word, m.index, m.input, m.length, 'ab a ab'.match(g), 'none'.match(/x/), 'One Two'.match(/[A-Z]/g), 'abc'.match(/b/)!.index, all, re.source, re.flags, /a/gi.flags, String(/a\/b/g), new RegExp('a+', 'g').source, new RegExp('[/]').source, new RegExp('a/b').source, new RegExp(/x/i).flags, /a/.global, /^[\w.-]+@[\w-]+\.\w+$/.test('me@example.com')]` },
  { name: 'RegExp lastIndex and sticky', src: r`const g = /a/g; const first = g.test('aa'); const li1 = g.lastIndex; g.test('aa'); const third = g.test('aa'); const li3 = g.lastIndex; const y = /b/y; y.lastIndex = 1; const sticky = y.test('ab'); const loop: string[] = []; const re = /(\w)=(\d)/g; let m; while ((m = re.exec('a=1,b=2')) !== null) loop.push(m[1] + m[2]);
export default [first, li1, third, li3, sticky, loop, /\bfoo\b/i.test('a FOO b'), /^\s*$/.test('  '), /(?<=\$)\d+/.exec('cost $42')![0], /a.c/s.test('a\nc'), /^b/m.test('a\nb'), /\u{1F600}/u.test('😀'), /[à-ÿ]/.test('é')]` },
  { name: 'Math', src: r`export default [Math.max(1, 5, 3), Math.min(), Math.max(), Math.max(1, NaN), Math.abs(-2.5), Math.floor(-1.5), Math.ceil(-1.5), Math.round(2.5), Math.round(-2.5), Math.round(1.4), Math.trunc(-1.9), Math.sign(-3), Math.sqrt(16), Math.cbrt(27), Math.pow(2, 0.5), Math.hypot(3, 4), Math.PI, Math.E, Math.log(Math.E), Math.log2(8), Math.log10(1000), Math.exp(0), Math.min(...[4, 2, 8]), typeof Math.random(), Math.imul(3, 4), Math.clz32(1), Math.fround(5.5), Math.atan2(1, 1) > 0.78]` },
  { name: 'Number', src: r`export default [Number.isInteger(5), Number.isInteger(5.5), Number.isInteger('5' as any), Number.isSafeInteger(2 ** 53), Number.isNaN(NaN), Number.isNaN('x' as any), isNaN('x' as any), Number.isFinite(1 / 0), isFinite('5' as any), Number.MAX_SAFE_INTEGER, Number.EPSILON > 0, Number.parseInt('7.9'), Number.parseFloat('7.9'), Number('0b11'), (1e21).toFixed(2), (12.345).toFixed(1), (-1.5).toFixed(0), (0.5).toFixed(0), (25).toString(36), Number.MIN_SAFE_INTEGER, Number.POSITIVE_INFINITY, (5).toString(), 0.1 * 3, 9007199254740993, 5e-324, 1.7976931348623157e308]` },
  { name: 'Map', src: r`const m = new Map<any, any>([['a', 1], ['b', 2], ['a', 3]]); m.set('c', 4).set(NaN, 'nan'); const had = m.delete('b'); const o = {}; m.set(o, 'obj'); const each: any[] = []; m.forEach((v, k) => each.push(typeof k + ':' + v));
export default [m.size, m.get('a'), m.get('zz'), m.has('c'), m.has('b'), had, m.get(NaN), m.get(o), m.get({}), [...m.keys()].length, [...m.values()], [...m.entries()][0], each, new Map(Object.entries({ x: 1 })), Object.fromEntries(new Map([['k', 'v']])), new Map().size, m]` },
  { name: 'Set', src: r`const s = new Set([1, 2, 2, '2', NaN, NaN]); s.add(3).add(1); const had = s.delete(2); const each: any[] = []; s.forEach(v => each.push(v));
export default [s.size, s.has(1), s.has(2), s.has('2'), had, [...s], each, [...new Set('hello')].join(''), Array.from(new Set([3, 1, 3])), new Set().size, [...s.values()].length, [...s.entries()][0], s, [...new Set([1, 2]).keys()]]` },
  { name: 'structuredClone and Reflect', src: r`const src = { a: [1, { b: 2 }], m: 1 }; const copy = structuredClone(src); copy.a[1].b = 99; copy.a.push(3);
export default [src, copy, Reflect.ownKeys({ x: 1, y: 2 }), Reflect.has({ x: 1 }, 'x'), Reflect.get({ x: 5 }, 'x'), Reflect.apply((a: number, b: number) => a + b, null, [1, 2])]` },
  { name: 'URI encoding', src: r`export default [encodeURIComponent('a b&c/d?e=é'), encodeURI('http://x.y/a b?q=é#h'), decodeURIComponent('a%20b%26%C3%A9'), decodeURI('%41%20b'), encodeURIComponent("-_.!~*'()")]` },
  { name: 'URL', src: r`const u = new URL('https://user@example.com:8080/a/b.html?x=1&y=2#frag'); const rel = new URL('../c/d.js?q', 'https://example.com/a/b/index.html'); const file = new URL('file:///tmp/dir/file.txt');
export default [u.href, u.protocol, u.host, u.hostname, u.port, u.pathname, u.search, u.hash, u.origin, rel.href, rel.pathname, file.pathname, new URL('./x', 'file:///a/b/c').href, new URL('/abs', 'http://h/p/q').href, new URL('http://h').href, String(u) === u.href, JSON.stringify({ u: file }), new URL('x/../y/./z', 'http://h/a/').pathname, u]` },
  { name: 'globalThis and misc globals', src: r`export default [typeof globalThis, typeof globalThis.process, globalThis.undefinedThing, typeof structuredClone, typeof console.log, console.log('ignored'), typeof setTimeout, Boolean(0), Boolean('0'), String(null), String(undefined), String(Symbol('s')), String([1, 2]), String({}), String(() => 1).length > 0]` },
  { name: 'boolean and string wrappers', src: r`export default [Boolean([]), !!{}, String(123).length, Number('12') + 1, [1, 2, 3].map(String), ['1', '2'].map(Number), ['a', '', 'b'].map(Boolean), Object(1) + 1, new String('s') + '!', [0, 1].map(x => !x)]` },
  { name: 'dates are opaque but do not break', src: r`const year = new Date().getFullYear(); export default { banner: typeof year, fixed: 'ok', isNum: typeof Date.now() }` },
];

const modules = [
  { name: 'esm default export object', src: r`export default { a: 1 }`, entry: 'config.mjs' },
  { name: 'esm named exports only', src: r`export const b = 1; export const a = 2; export function fn() {} export class K {} const z = 9; export { z, z as y }`, entry: 'config.mjs' },
  { name: 'esm named exports through jiti', src: r`export const b = 1; export const a = 2; export function fn() {} const z = 9; export { z, z as y }` },
  { name: 'esm default and named exports', src: r`export const named = 1; const config = { x: 1 }; export default config; export const after = 2` },
  { name: 'esm default export function', src: r`export default function config(env: any) { return { env, fixed: 1 } }`, calls: [{ path: [], args: [{ mode: 'test' }] }] },
  { name: 'esm default export arrow returning promise', src: r`export default async ({ mode }: any) => ({ mode, list: [1, 2] })`, calls: [{ path: [], args: [{ mode: 'dev' }] }] },
  { name: 'esm default export class', src: r`export default class Reporter { static kind = 'r'; run() { return 1 } }` },
  { name: 'esm export default expression forms', files: { 'a.ts': r`export default [1, 2].map(x => x * 2)`, 'b.ts': r`export default 'str'`, 'c.ts': r`export default 0`, 'd.ts': r`const v = 5; export { v as default }` }, src: r`import a from './a'; import b from './b'; import * as c from './c'; import d from './d'; export default { a, b, c, d }` },
  { name: 'esm imports of local files', files: { 'lib/values.ts': r`export const one = 1; export let counter = 0; export const bump = () => ++counter; export default { kind: 'default' }`, 'lib/index.ts': r`export * from './values'; export { default as values } from './values'; export * as ns from './values'` }, src: r`import def, { one, bump, counter as c0 } from './lib/values'; import * as all from './lib'; import { values, ns } from './lib/index'; bump(); bump();
export default { def, one, c0, live: all.counter, keys: Object.keys(all), values, nsOne: ns.one, same: values === def }` },
  { name: 'esm live bindings and cycles', files: { 'a.ts': r`import { b } from './b'; export const a = 'a'; export const ab = () => a + b`, 'b.ts': r`import { a } from './a'; export const b = 'b'; export const ba = () => b + a` }, src: r`import { ab } from './a'; import { ba } from './b'; export default [ab(), ba()]` },
  { name: 'esm import extension resolution', files: { 'x.ts': r`export default 'x.ts'`, 'y/index.ts': r`export default 'y/index.ts'`, 'z.js': r`module.exports = 'z.js'`, 'w.mjs': r`export default 'w.mjs'`, 'v.cjs': r`module.exports = { v: 'v.cjs' }`, 'u.json': r`{ "u": [1, 2] }`, 't.mts': r`export default 't.mts'` }, src: r`import x from './x'; import x2 from './x.js'; import y from './y'; import z from './z'; import w from './w.mjs'; import v from './v.cjs'; import u from './u.json'; import t from './t.mjs';
export default { x, x2, y, z, w, v, u, t }` },
  { name: 'commonjs module.exports object', src: r`const base = { a: 1 }; module.exports = { ...base, b: [2] }`, entry: 'config.js' },
  { name: 'commonjs exports assignments', src: r`exports.b = 1; exports.a = 2; exports.fn = function () { return 3 }; module.exports.c = 4`, entry: 'config.cjs' },
  { name: 'commonjs module.exports function with properties', src: r`function plugin(opts) { return { opts } } plugin.meta = { name: 'p' }; plugin.default = plugin; module.exports = plugin`, entry: 'config.js', calls: [{ path: [], args: [{ o: 1 }] }, { path: ['default'], args: [2] }] },
  { name: 'commonjs default key is kept', src: r`module.exports = { default: { inner: true }, other: 1 }`, entry: 'config.cjs' },
  { name: 'commonjs with esModule marker and default function', src: r`Object.defineProperty(exports, '__esModule', { value: true }); exports.default = function main() { return 'called' }; exports.extra = 1`, entry: 'config.js', calls: [{ path: [], args: [] }] },
  { name: 'commonjs with esModule marker and default object', src: r`Object.defineProperty(exports, '__esModule', { value: true }); exports.default = { cfg: true }; exports.extra = 1`, entry: 'config.js' },
  { name: 'commonjs require of local files', files: { 'lib.js': r`exports.name = 'lib'; exports.dir = __dirname === process.cwd(); exports.file = require('path').basename(__filename)`, 'data.json': r`{"list":[1,2],"nested":{"k":"v"}}`, 'fn.js': r`module.exports = (x) => x * 2; module.exports.tag = 't'` }, src: r`const lib = require('./lib'); const data = require('./data.json'); const fn = require('./fn.js'); const again = require('./lib.js');
module.exports = { lib, data, doubled: fn(4), tag: fn.tag, same: lib === again, type: typeof module, id: typeof module.id, req: typeof require.resolve }`, entry: 'config.js' },
  { name: 'commonjs module wrapper values', src: r`module.exports = { dirname: __dirname, filename: __filename, self: this === module.exports, resolved: require.resolve('./config.js'), exportsIsModuleExports: exports === module.exports, cwd: process.cwd() }`, entry: 'config.js' },
  { name: 'commonjs in a typescript file', src: r`const path = require('node:path'); const cfg: { name: string } = { name: path.basename('/a/b.txt') }; module.exports = cfg` },
  { name: 'typescript export assignment and import require', files: { 'dep.ts': r`const dep = { n: 1 }; export = dep` }, src: r`import dep = require('./dep'); const out = { dep, kind: 'export=' }; export = out` },
  { name: 'esm file importing commonjs', files: { 'cjs.cjs': r`module.exports = { a: 1, b: 2 }; module.exports.fn = () => 'fn'`, 'fnmod.cjs': r`module.exports = function f() { return 'F' }` }, src: r`import cjs, { a } from './cjs.cjs'; import * as ns from './cjs.cjs'; import f from './fnmod.cjs'; export default { cjs, a, nsA: ns.a, f: f(), viaDefault: (ns as any).default.b }` },
  { name: 'native esm importing commonjs', files: { 'cjs.cjs': r`module.exports = { a: 1, default: 'd' }`, 'esm.mjs': r`export const e = 1; export default { fromEsm: true }` }, src: r`import cjs from './cjs.cjs'; import esm, { e } from './esm.mjs'; export default { cjs, esm, e }`, entry: 'config.mjs' },
  { name: 'commonjs requiring an es module', files: { 'esm.mjs': r`export const named = 1; export default { d: true }`, 'named.mjs': r`export const only = 1` }, src: r`const esm = require('./esm.mjs'); const named = require('./named.mjs'); module.exports = { esm, keys: Object.keys(esm), named }`, entry: 'config.cjs' },
  { name: 'type module package', files: { 'package.json': r`{"name":"case","type":"module"}`, 'util.js': r`export const u = 'util'; export default { def: 1 }` }, src: r`import d, { u } from './util.js'; export const named = u; export default { d }`, entry: 'config.js' },
  { name: 'type module package with commonjs config', files: { 'package.json': r`{"name":"case","type":"module"}` }, src: r`module.exports = { default: { picked: true }, other: 1 }`, entry: 'config.js' },
  { name: 'dynamic import', files: { 'esm.ts': r`export const named = 'n'; export default { d: 1 }`, 'cjs.cjs': r`module.exports = { c: 1 }`, 'data.json': r`{"j":1}` }, src: r`const esm = await import('./esm'); const { default: cjs } = await import('./cjs.cjs'); const json = (await import('./data.json')).default; const lazy = () => import('./esm').then(m => m.named);
export default { esmDefault: esm.default, named: esm.named, cjs, json, lazy: await lazy() }` },
  { name: 'import meta', src: r`import { fileURLToPath } from 'node:url'; import { dirname, basename } from 'node:path'; const here = dirname(fileURLToPath(import.meta.url));
export default { url: import.meta.url, here, base: basename(import.meta.filename), dir: import.meta.dirname, file: import.meta.filename, type: typeof import.meta.resolve }`, entry: 'config.mjs' },
  { name: 'import meta in typescript', src: r`import { fileURLToPath } from 'node:url'; import path from 'node:path'; const __dirname2 = path.dirname(fileURLToPath(import.meta.url)); export default { url: import.meta.url, dir: __dirname2, joined: path.join(__dirname2, 'src', '..', 'lib') }` },
  { name: 'createRequire', files: { 'data.json': r`{"v":1}`, 'sub/lib.cjs': r`module.exports = 'sub-lib'` }, src: r`import { createRequire } from 'node:module'; const require2 = createRequire(import.meta.url); const fromSub = createRequire(new URL('./sub/x.js', import.meta.url));
export default { data: require2('./data.json'), lib: fromSub('./lib.cjs'), resolved: require2.resolve('./data.json') }`, entry: 'config.mjs' },
  { name: 'packages in node_modules', files: { 'node_modules/plain/package.json': r`{"name":"plain","main":"lib/main.js"}`, 'node_modules/plain/lib/main.js': r`module.exports = { name: 'plain', helper: (x) => ['helped', x] }`, 'node_modules/@scope/dual/package.json': r`{"name":"@scope/dual","exports":{".":{"import":"./esm.mjs","require":"./cjs.cjs"},"./sub":"./sub.js","./feature/*":"./features/*.js"}}`, 'node_modules/@scope/dual/esm.mjs': r`export const kind = 'esm'; export default { kind: 'esm-default' }`, 'node_modules/@scope/dual/cjs.cjs': r`module.exports = { kind: 'cjs' }`, 'node_modules/@scope/dual/sub.js': r`module.exports = 'sub'`, 'node_modules/@scope/dual/features/one.js': r`module.exports = 'feature-one'`, 'node_modules/define/package.json': r`{"name":"define","type":"module","exports":"./index.js"}`, 'node_modules/define/index.js': r`export const defineConfig = (c) => ({ ...c, defined: true }); export default defineConfig` }, src: r`import plain from 'plain'; import dual, { kind } from '@scope/dual'; import sub from '@scope/dual/sub'; import one from '@scope/dual/feature/one'; import { defineConfig } from 'define'; const viaRequire = require('@scope/dual');
export default defineConfig({ plain: plain.name, helped: plain.helper(1), dual, kind, sub, one, viaRequire })` },
  { name: 'exports declared before they are defined, as bundlers write them', files: { 'node_modules/lib/package.json': r`{"name":"lib","main":"index.js"}`, 'node_modules/lib/index.js': r`var defProp = Object.defineProperty;
var src = {};
for (const [k, get] of Object.entries({ name: () => name, make: () => make, default: () => fallback })) defProp(src, k, { get, enumerable: true });
module.exports = defProp({}, '__esModule', { value: true });
for (const k of Object.getOwnPropertyNames(src)) defProp(module.exports, k, { get: () => src[k], enumerable: true });
var name = 'lib name';
const make = x => ({ x });
var fallback = { d: 1 };` }, src: r`import lib, { name, make } from 'lib'; import * as all from 'lib'; export default { lib, name, made: make(1), same: all.default === lib }` },
  { name: 'tsconfig paths', files: { 'tsconfig.json': r`{"compilerOptions":{"baseUrl":".","paths":{"@/*":["src/*"],"~lib":["src/lib/index.ts"]}}}`, 'src/shared.ts': r`export const shared = 'shared'`, 'src/lib/index.ts': r`export default 'lib-index'` }, src: r`import { shared } from '@/shared'; import lib from '~lib'; export default { shared, lib }` },
  { name: 'json import with attributes', files: { 'pkg.json': r`{"name":"pkg","version":"1.2.3"}` }, src: r`import pkg from './pkg.json' with { type: 'json' }; export default { version: pkg.version, keys: Object.keys(pkg) }`, entry: 'config.mjs' },
  { name: 'missing relative import fails the load', src: r`import helper from './does-not-exist'; export default { helper }` },
  { name: 'missing relative require fails the load', src: r`const helper = require('./does-not-exist.js'); module.exports = { helper }`, entry: 'config.js' },
  { name: 'missing require inside try is recovered', src: r`let dep; try { dep = require('./optional-thing') } catch (e) { dep = { fallback: e.code } } module.exports = dep`, entry: 'config.js' },
  { name: 'error thrown by an imported module fails the load', files: { 'broken.ts': r`throw new Error('broken dependency'); export const x = 1` }, src: r`import { x } from './broken'; export default { x }` },
  { name: 'unused type import of a missing file is dropped', src: r`import type { Config } from './types-not-on-disk'; import { type Other } from './also-missing'; const c: Config | Other = { ok: true } as any; export default c` },
  { name: 'unused value import of a missing file is dropped in typescript', src: r`import Unused from './never-used-and-missing'; export default { ok: true }` },
  { name: 'side effect import runs', files: { 'setup.ts': r`(globalThis as any).__caseFlag = 'set'` }, src: r`import './setup'; export default { flag: (globalThis as any).__caseFlag }` },
  { name: 'export star conflict and precedence', files: { 'a.ts': r`export const shared = 'a'; export const onlyA = 1; export default 'a-default'`, 'b.ts': r`export const onlyB = 2` }, src: r`export * from './a'; export * from './b'; export const shared = 'own'; export const mine = 0` },
  { name: 'reexports keep sorted own names first', files: { 'other.ts': r`export const zz = 1; export const aa = 2; export default 3` }, src: r`export const z = 1; export * from './other'; export const y = 2; export { aa as k } from './other'; export * as ns from './other'` },
  { name: 'mjs config with default export of imported value', files: { 'base.mjs': r`export const rules = { semi: 'error' }; export default [{ name: 'base', rules }]` }, src: r`import base, { rules } from './base.mjs'; export default [...base, { name: 'local', rules: { ...rules, quotes: 'off' } }]`, entry: 'config.mjs' },
  { name: 'function valued commonjs config called with arguments', src: r`module.exports = function (api, options = {}) { api.cache(true); const isTest = api.env('test'); return { presets: [['preset-a', { modules: isTest ? 'commonjs' : false }]], plugins: options.extra ? ['p1', options.extra] : ['p1'] } }`, entry: 'config.js' },
];

const typescript = [
  { name: 'type annotations are skipped', src: r`type Opts<T = string> = { a: T; b?: number }; interface Named { name: string } const o: Opts & Named = { a: 'x', name: 'n' }; function id<T>(v: T): T { return v } const n = id<number>(5) as number; const s = <string>'cast'; const nn = o.b!; let later!: string; declare const ambient: number; declare function df(): void; abstract class Abs { abstract m(): void; concrete() { return 1 } }
export default { o, n, s, nn: nn === undefined, later: typeof later, sat: { k: 1 } satisfies Record<string, number> }` },
  { name: 'enums', src: r`enum Color { Red, Green = 5, Blue } enum Str { A = 'a', B = 'b' } enum Mixed { X = 1 << 2, Y = X * 2, Z = 'z'.length, W } const enum CE { One = 1, Two } export enum Exported { E1 = 'e1' }
export default { Color, Str, Mixed, red: Color.Red, blue: Color.Blue, name: Color[5], s: Str.B, ce: CE.Two, keys: Object.keys(Color) }` },
  { name: 'namespaces', src: r`namespace NS { export const a = 1; const hidden = 2; export function f() { return hidden + a } export namespace Inner { export const deep = 'deep' } } namespace NS { export const merged = true }
export default { a: NS.a, f: NS.f(), deep: NS.Inner.deep, merged: NS.merged, keys: Object.keys(NS) }` },
  { name: 'parameter properties and access modifiers', src: r`class P { private secret = 's'; protected prot = 'p'; readonly ro = 'r'; constructor(public name: string, private age = 3, readonly tag?: string) {} describe() { return this.name + this.age + this.secret } } const p = new P('n');
export default { p, d: p.describe(), keys: Object.keys(p) }` },
  { name: 'generics overloads and declare', src: r`function over(a: string): string; function over(a: number): number; function over(a: any) { return a } class Box<T> { constructor(public v: T) {} map<U>(f: (v: T) => U): Box<U> { return new Box(f(this.v)) } } const arrow = <T,>(x: T): T[] => [x]; declare global { interface Window { x: number } } declare module 'not-installed' { export const v: number }
export default [over('s'), over(1), new Box(2).map(x => x * 2).v, arrow('a')]` },
  { name: 'type only exports and imports', files: { 'types.ts': r`export type T = { a: number }; export interface I { b: string } export const value = 'runtime'; export type { T as Alias }` }, src: r`import { value, type T, type I } from './types'; import type * as Types from './types'; export type { T }; export type Local = I; const v: Types.T = { a: 1 }; export default { value, v }` },
  { name: 'satisfies and as const config', src: r`const config = { entry: ['src/index.ts'], project: ['src/**/*.ts'], rules: { files: 'error' } } as const; type Config = typeof config; export default config satisfies Config` },
  { name: 'optional and definite members', src: r`class C { opt?: string; def!: number; static readonly K = 'k'; declare declared: string; x = this.opt ?? 'none' } const c = new C(); export default { keys: Object.keys(c), x: c.x, k: C.K }` },
  { name: 'enum used in config', src: r`enum Env { Dev = 'development', Prod = 'production' } const current: Env = Env.Prod; const table: Record<Env, number> = { [Env.Dev]: 1, [Env.Prod]: 2 };
export default { mode: current, level: table[current], all: Object.values(Env) }` },
  { name: 'mts and cts files', files: { 'helper.cts': r`const h: string = 'cts'; module.exports = { h }`, 'other.mts': r`export const m: string = 'mts'` }, src: r`import helper from './helper.cjs'; import { m } from './other.mjs'; export default { helper, m }`, entry: 'config.mts' },
  { name: 'tsx file with jsx is loadable', src: r`const label: string = 'x'; export const title = label + '!'; export default { title }`, entry: 'config.tsx' },
  { name: 'class implements and index signatures', src: r`interface Shape { area(): number } class Sq implements Shape { [key: string]: any; constructor(private side: number) {} area(): number { return this.side ** 2 } } const dict: { [k: string]: number } = {}; dict['a'] = new Sq(3).area(); export default dict` },
  { name: 'non null and optional chaining mix', src: r`const o: { a?: { b?: number[] } } = { a: { b: [1] } }; export default [o.a!.b![0], o.a?.b?.[0], (o as any).x?.y!, o!.a!.b!.length]` },
  { name: 'accessor keywords and override', src: r`class Base { greet() { return 'base' } } class Child extends Base { override greet() { return 'child+' + super.greet() } static #count = 1; static get count() { return Child.#count } } export default [new Child().greet(), Child.count]` },
];

const node = [
  { name: 'path join resolve normalize', src: r`import path from 'node:path'; export default [path.join('a', 'b', '../c'), path.join('/a/', '/b'), path.join(''), path.join('a', '', 'b'), path.join('..', 'x'), path.join('a/b', '../../..'), path.resolve('/a', 'b', '..', 'c'), path.resolve('/a', '/b', 'c'), path.resolve('rel'), path.resolve(), path.normalize('/a//b/./c/..'), path.normalize('a/../..'), path.normalize('./a/'), path.normalize(''), path.sep, path.delimiter, path.posix === path || typeof path.posix.join]` },
  { name: 'path dirname basename extname', src: r`import { dirname, basename, extname, isAbsolute, relative, parse, format } from 'path'; export default [dirname('/a/b/c.ts'), dirname('/a'), dirname('a'), dirname('/'), dirname('a/b/'), dirname(''), basename('/a/b/c.ts'), basename('/a/b/c.ts', '.ts'), basename('c.ts', 'c.ts'), basename('/a/b/'), basename(''), extname('a.b.c'), extname('.bashrc'), extname('a.'), extname('a'), extname('a/b.d/c'), extname('..'), isAbsolute('/a'), isAbsolute('a'), relative('/a/b', '/a/c/d'), relative('/a/b', '/a/b'), relative('/a/b/c', '/a'), relative('x', 'y/z'), parse('/home/u/file.test.ts'), parse('rel/name'), format({ dir: '/d', name: 'n', ext: '.e' }), format({ root: '/', base: 'b.txt' })]` },
  { name: 'path with cwd and dirname', src: r`const path = require('path'); module.exports = [path.resolve(__dirname, 'src'), path.join(__dirname, 'in', '..', 'sibling'), path.relative(process.cwd(), path.join(__dirname, 'a/b.js')), path.resolve('.'), path.basename(__filename), path.resolve(__dirname, './x/../y/')]`, entry: 'config.js' },
  { name: 'url module', src: r`import { fileURLToPath, pathToFileURL, URL as U } from 'node:url'; export default [fileURLToPath('file:///a/b%20c.txt'), fileURLToPath(new URL('file:///x/y')), pathToFileURL('/a/b c#d.txt').href, pathToFileURL('rel/file').href.endsWith('/rel/file'), new U('http://a/b').pathname, fileURLToPath(new URL('.', 'file:///a/b/c.js')), fileURLToPath(new URL('..', 'file:///a/b/c.js')), fileURLToPath(new URL('./x.js', import.meta.url)).endsWith('/x.js')]`, entry: 'config.mjs' },
  { name: 'fs reads', files: { 'data/a.txt': 'alpha\n', 'data/b.json': '{"b":2}', 'data/sub/c.txt': 'c' }, src: r`const fs = require('node:fs'); const path = require('node:path'); const dir = path.join(__dirname, 'data'); const safe = (f) => { try { return f() } catch (e) { return [e.code, e.message.split(',')[0]] } };
module.exports = { exists: [fs.existsSync(dir), fs.existsSync(path.join(dir, 'nope')), fs.existsSync(path.join(dir, 'a.txt'))], text: fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), viaOpts: fs.readFileSync(path.join(dir, 'a.txt'), { encoding: 'utf-8' }).trim(), json: JSON.parse(fs.readFileSync(path.join(dir, 'b.json'), 'utf8')), buf: fs.readFileSync(path.join(dir, 'a.txt')).toString(), list: fs.readdirSync(dir).sort(), isDir: fs.statSync(dir).isDirectory(), isFile: fs.statSync(path.join(dir, 'a.txt')).isFile(), missing: safe(() => fs.readFileSync(path.join(dir, 'zzz'), 'utf8')), missingDir: safe(() => fs.readdirSync(path.join(dir, 'zzz'))), missingStat: safe(() => fs.statSync(path.join(dir, 'zzz'))), relative: fs.existsSync('data/a.txt'), dirs: fs.readdirSync(dir).filter(n => fs.statSync(path.join(dir, n)).isDirectory()) }`, entry: 'config.js' },
  { name: 'fs promises and esm imports', files: { 'v.txt': '1.2.3' }, src: r`import { readFileSync, existsSync } from 'fs'; import fs from 'node:fs'; import { readFile } from 'node:fs/promises'; import * as fsp from 'fs/promises'; const here = new URL('.', import.meta.url);
export default { a: readFileSync(new URL('v.txt', here), 'utf8'), b: await readFile(new URL('./v.txt', import.meta.url), 'utf-8'), c: existsSync(new URL('nope', here)), d: (await fsp.readFile(new URL('v.txt', here))).toString(), e: typeof fs.promises.readFile, f: await fs.promises.readFile(new URL('v.txt', here), 'utf8') }`, entry: 'config.mjs' },
  { name: 'reading package json', files: { 'package.json': '{"name":"case","version":"9.9.9","dependencies":{"x":"1","y":"2"}}' }, src: r`import { readFileSync } from 'node:fs'; const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')); const required = require('./package.json');
export default { name: pkg.name, deps: Object.keys(pkg.dependencies), external: [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.peerDependencies ?? {})].map(d => new RegExp('^' + d + '($|/)').source), same: required.version === pkg.version }` },
  { name: 'process values', src: r`export default { cwd: process.cwd(), platformIsString: typeof process.platform, env: typeof process.env, unset: process.env.FKNIP_SURELY_UNSET, dflt: process.env.FKNIP_SURELY_UNSET ?? 'dflt', or: process.env.FKNIP_SURELY_UNSET || 'or', isUnset: process.env.FKNIP_SURELY_UNSET === undefined, has: 'FKNIP_SURELY_UNSET' in process.env, argv: Array.isArray(process.argv), versions: typeof process.versions.node, major: Number(process.versions.node.split('.')[0]) >= 18, on: typeof process.on('exit', () => {}), exitCode: process.exitCode }` },
  { name: 'os and module builtins', src: r`import os from 'node:os'; import { builtinModules } from 'node:module'; export default { eol: os.EOL, home: typeof os.homedir(), tmp: typeof os.tmpdir(), platform: os.platform() === process.platform, hasFs: builtinModules.includes('fs'), isBuiltin: builtinModules.includes('path') }` },
  { name: 'unknown node builtins stay unknown but usable', src: r`import { execSync } from 'node:child_process'; import crypto from 'node:crypto'; import util from 'util'; export default { fixed: 'value', n: [execSync, util.inspect].length, c: typeof crypto }` },
  { name: 'require of builtins', src: r`const { join } = require('path'); const fs = require('fs'); const { fileURLToPath } = require('url'); const os = require('os'); module.exports = { j: join('a', 'b'), e: fs.existsSync(__filename), u: fileURLToPath('file:///q'), eol: os.EOL, same: require('node:path') === require('path'), posix: require('path').posix.join('x', 'y') }`, entry: 'config.js' },
];

// Configuration files in the style of real projects whose packages are not installed, loaded
// with `missing_package_fails = false`. Node cannot load them, so each `expect` was read and
// checked by hand: what a perfect evaluator knows is there, the rest is `$opaque`.
const uninstalled = [
  { name: 'vite with react and vitest', entry: 'vite.config.ts', src: r`/// <reference types="vitest" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tsconfigPaths from 'vite-tsconfig-paths';
import { resolve } from 'node:path';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react({ babel: { plugins: ['babel-plugin-macros'] } }), tsconfigPaths()],
    resolve: { alias: { '@': resolve(__dirname, 'src') } },
    server: { port: Number(env.PORT) || 3000 },
    build: { rollupOptions: { input: { main: resolve(__dirname, 'index.html'), admin: resolve(__dirname, 'admin/index.html') } } },
    test: { environment: 'jsdom', setupFiles: ['./src/setupTests.ts'], coverage: { provider: 'v8', reporter: ['text', 'lcov'] } },
  };
});`, calls: [{ path: [], args: [{ mode: 'development', command: 'serve' }] }] ,
    expect: r`{"$function":""} CALLS {"plugins":[{"$opaque":"default of import:@vitejs/plugin-react"},{"$opaque":"default of import:vite-tsconfig-paths"}],"resolve":{"alias":{"@":"/p/src"}},"server":{"port":{"$opaque":"PORT of import:vite"}},"build":{"rollupOptions":{"input":{"main":"/p/index.html","admin":"/p/admin/index.html"}}},"test":{"environment":"jsdom","setupFiles":["./src/setupTests.ts"],"coverage":{"provider":"v8","reporter":["text","lcov"]}}}` },

  { name: 'vitest workspace projects', entry: 'vitest.config.mts', src: r`import { defineConfig, mergeConfig, configDefaults } from 'vitest/config';
import viteConfig from './vite.base';
export default mergeConfig(viteConfig, defineConfig({
  test: {
    globals: true,
    exclude: [...configDefaults.exclude, 'e2e/**'],
    projects: [
      { extends: true, test: { name: 'unit', include: ['src/**/*.test.ts'], environment: 'node' } },
      { extends: true, test: { name: 'browser', include: ['src/**/*.browser.test.ts'], browser: { enabled: true, provider: 'playwright', instances: [{ browser: 'chromium' }] } } },
    ],
  },
}));`, files: { 'vite.base.ts': r`import { defineConfig } from 'vite'; import vue from '@vitejs/plugin-vue'; export default defineConfig({ plugins: [vue()], test: { setupFiles: ['./setup.ts'] } })` } ,
    expect: r`{"plugins":[{"$opaque":"default of import:@vitejs/plugin-vue"}],"test":{"setupFiles":["./setup.ts"],"globals":true,"exclude":["e2e/**"],"projects":[{"extends":true,"test":{"name":"unit","include":["src/**/*.test.ts"],"environment":"node"}},{"extends":true,"test":{"name":"browser","include":["src/**/*.browser.test.ts"],"browser":{"enabled":true,"provider":"playwright","instances":[{"browser":"chromium"}]}}}]}}` },

  { name: 'eslint flat config', entry: 'eslint.config.mjs', src: r`import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import { FlatCompat } from '@eslint/eslintrc';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({ baseDirectory: __dirname });

export default tseslint.config(
  { ignores: ['dist', 'coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...compat.extends('plugin:import/recommended'),
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.browser, ...globals.node }, parserOptions: { project: ['./tsconfig.json'], tsconfigRootDir: __dirname } },
    plugins: { 'react-hooks': reactHooks },
    settings: { 'import/resolver': { typescript: { project: './tsconfig.json' }, node: true } },
    rules: { ...reactHooks.configs.recommended.rules, 'no-console': 'warn' },
  },
);` ,
    expect: r`{"$opaque":"config of import:typescript-eslint"}` },

  { name: 'next config with wrappers', entry: 'next.config.mjs', src: r`import bundleAnalyzer from '@next/bundle-analyzer';
import createMDX from '@next/mdx';
import remarkGfm from 'remark-gfm';
import { withSentryConfig } from '@sentry/nextjs';

const withBundleAnalyzer = bundleAnalyzer({ enabled: process.env.ANALYZE === 'true' });
const withMDX = createMDX({ options: { remarkPlugins: [remarkGfm], rehypePlugins: [['rehype-katex', { strict: true }]] } });

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  pageExtensions: ['js', 'jsx', 'md', 'mdx', 'ts', 'tsx'],
  images: { remotePatterns: [{ protocol: 'https', hostname: '**.example.com' }] },
  experimental: { optimizePackageImports: ['lodash-es'] },
  webpack(config, { isServer }) { if (!isServer) config.resolve.fallback = { fs: false }; return config; },
};

export default withSentryConfig(withBundleAnalyzer(withMDX(nextConfig)), { silent: true, org: 'acme' });` ,
    expect: r`{"$opaque":"withSentryConfig of import:@sentry/nextjs"}` },

  { name: 'tailwind config', entry: 'tailwind.config.ts', src: r`import type { Config } from 'tailwindcss';
import defaultTheme from 'tailwindcss/defaultTheme';
import plugin from 'tailwindcss/plugin';
import typography from '@tailwindcss/typography';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: { extend: { fontFamily: { sans: ['Inter', ...defaultTheme.fontFamily.sans] }, colors: { brand: { 500: '#1d4ed8', DEFAULT: '#1e40af' } } } },
  plugins: [typography, require('@tailwindcss/forms'), plugin(({ addUtilities }) => { addUtilities({ '.x': { color: 'red' } }) })],
  presets: [require('./tailwind.preset.cjs')],
} satisfies Config;`, files: { 'tailwind.preset.cjs': r`module.exports = { theme: { spacing: { 1: '4px' } } }` } ,
    expect: r`{"content":["./index.html","./src/**/*.{ts,tsx}"],"darkMode":"class","theme":{"extend":{"fontFamily":{"sans":["Inter"]},"colors":{"brand":{"500":"#1d4ed8","DEFAULT":"#1e40af"}}}},"plugins":[{"$opaque":"default of import:@tailwindcss/typography"},{"$opaque":"import:@tailwindcss/forms"},{"$opaque":"default of import:tailwindcss/plugin"}],"presets":[{"theme":{"spacing":{"1":"4px"}}}]}` },

  { name: 'webpack config function', entry: 'webpack.config.js', src: r`const path = require('path');
const webpack = require('webpack');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const { merge } = require('webpack-merge');
const TerserPlugin = require('terser-webpack-plugin');

const common = {
  entry: { app: './src/index.tsx', worker: ['./src/polyfill.js', './src/worker.ts'] },
  output: { path: path.resolve(__dirname, 'dist'), filename: '[name].[contenthash].js' },
  resolve: { extensions: ['.tsx', '.ts', '.js'], alias: { '~': path.resolve(__dirname, 'src') } },
  module: {
    rules: [
      { test: /\.tsx?$/, exclude: /node_modules/, use: [{ loader: 'babel-loader', options: { presets: ['@babel/preset-env', ['@babel/preset-react', { runtime: 'automatic' }]] } }, 'ts-loader'] },
      { test: /\.s?css$/, use: [MiniCssExtractPlugin.loader, 'css-loader', { loader: 'postcss-loader' }, 'sass-loader'] },
      { test: /\.svg$/, oneOf: [{ resourceQuery: /react/, loader: '@svgr/webpack' }, { type: 'asset/resource' }] },
    ],
  },
  plugins: [new HtmlWebpackPlugin({ template: './public/index.html' }), new MiniCssExtractPlugin(), new webpack.DefinePlugin({ VERSION: JSON.stringify(require('./package.json').version) })],
};

module.exports = (env, argv) => {
  const production = argv.mode === 'production';
  return merge(common, { mode: argv.mode, devtool: production ? false : 'eval-source-map', optimization: production ? { minimizer: [new TerserPlugin()] } : {} });
};`, files: { 'package.json': r`{"name":"app","version":"1.2.3"}` }, calls: [{ path: [], args: [{ production: true }, { mode: 'production' }] }] ,
    expect: r`{"$function":""} CALLS {"entry":{"app":"./src/index.tsx","worker":["./src/polyfill.js","./src/worker.ts"]},"output":{"path":"/p/dist","filename":"[name].[contenthash].js"},"resolve":{"extensions":[".tsx",".ts",".js"],"alias":{"~":"/p/src"}},"module":{"rules":[{"test":{"$regexp":"\\.tsx?$","flags":""},"exclude":{"$regexp":"node_modules","flags":""},"use":[{"loader":"babel-loader","options":{"presets":["@babel/preset-env",["@babel/preset-react",{"runtime":"automatic"}]]}},"ts-loader"]},{"test":{"$regexp":"\\.s?css$","flags":""},"use":[{"$opaque":"loader of import:mini-css-extract-plugin"},"css-loader",{"loader":"postcss-loader"},"sass-loader"]},{"test":{"$regexp":"\\.svg$","flags":""},"oneOf":[{"resourceQuery":{"$regexp":"react","flags":""},"loader":"@svgr/webpack"},{"type":"asset/resource"}]}]},"plugins":[{"$opaque":"import:html-webpack-plugin"},{"$opaque":"import:mini-css-extract-plugin"},{"$opaque":"DefinePlugin of import:webpack"}],"mode":"production","devtool":false,"optimization":{"minimizer":[{"$opaque":"import:terser-webpack-plugin"}]}}` },

  { name: 'rollup config array', entry: 'rollup.config.mjs', src: r`import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import typescript from '@rollup/plugin-typescript';
import terser from '@rollup/plugin-terser';
import dts from 'rollup-plugin-dts';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const external = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.peerDependencies ?? {}), /^node:/];

export default [
  { input: 'src/index.ts', external, output: [{ file: pkg.main, format: 'cjs', sourcemap: true }, { file: pkg.module, format: 'es', sourcemap: true }], plugins: [resolve(), commonjs(), typescript({ tsconfig: './tsconfig.build.json' }), process.env.NODE_ENV === 'production' && terser()].filter(Boolean) },
  { input: 'src/index.ts', output: { file: pkg.types, format: 'es' }, plugins: [dts()] },
];`, files: { 'package.json': r`{"name":"lib","main":"dist/index.cjs","module":"dist/index.mjs","types":"dist/index.d.ts","dependencies":{"lodash":"^4"},"peerDependencies":{"react":">=18"}}` } ,
    expect: r`[{"input":"src/index.ts","external":["lodash","react",{"$regexp":"^node:","flags":""}],"output":[{"file":"dist/index.cjs","format":"cjs","sourcemap":true},{"file":"dist/index.mjs","format":"es","sourcemap":true}],"plugins":[{"$opaque":"default of import:@rollup/plugin-node-resolve"},{"$opaque":"default of import:@rollup/plugin-commonjs"},{"$opaque":"default of import:@rollup/plugin-typescript"}]},{"input":"src/index.ts","output":{"file":"dist/index.d.ts","format":"es"},"plugins":[{"$opaque":"default of import:rollup-plugin-dts"}]}]` },

  { name: 'jest config with ts-jest helpers', entry: 'jest.config.ts', src: r`import type { Config } from 'jest';
import { pathsToModuleNameMapper } from 'ts-jest';
import { compilerOptions } from './tsconfig.json';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'jsdom',
  roots: ['<rootDir>/src'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: { '\\.(css|less)$': 'identity-obj-proxy', ...pathsToModuleNameMapper(compilerOptions.paths, { prefix: '<rootDir>/' }) },
  transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: 'tsconfig.test.json' }] },
  reporters: ['default', ['jest-junit', { outputDirectory: 'reports' }]],
  projects: undefined,
};
export default config;`, files: { 'tsconfig.json': r`{"compilerOptions":{"paths":{"@/*":["src/*"]}}}` } ,
    expect: r`{"preset":"ts-jest","testEnvironment":"jsdom","roots":["<rootDir>/src"],"setupFilesAfterEnv":["<rootDir>/jest.setup.ts"],"moduleNameMapper":{"\\.(css|less)$":"identity-obj-proxy"},"transform":{"^.+\\.tsx?$":["ts-jest",{"tsconfig":"tsconfig.test.json"}]},"reporters":["default",["jest-junit",{"outputDirectory":"reports"}]]}` },

  { name: 'playwright config', entry: 'playwright.config.ts', src: r`import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '.env') });

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.ts/,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['html'], ['junit', { outputFile: 'results.xml' }]],
  globalSetup: require.resolve('./e2e/global-setup'),
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:3000', trace: 'on-first-retry' },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
    { name: 'mobile', use: { ...devices['iPhone 13'] }, testDir: './e2e/mobile' },
  ],
  webServer: { command: 'npm run start', url: 'http://localhost:3000', reuseExistingServer: !process.env.CI },
});`, files: { 'e2e/global-setup.ts': r`export default async () => {}` } ,
    expect: r`{"testDir":"./e2e","testMatch":{"$regexp":".*\\.spec\\.ts","flags":""},"fullyParallel":true,"forbidOnly":false,"retries":0,"reporter":[["html"],["junit",{"outputFile":"results.xml"}]],"globalSetup":"/p/e2e/global-setup.ts","use":{"baseURL":"http://localhost:3000","trace":"on-first-retry"},"projects":[{"name":"setup","testMatch":{"$regexp":".*\\.setup\\.ts","flags":""}},{"name":"chromium","use":{},"dependencies":["setup"]},{"name":"mobile","use":{},"testDir":"./e2e/mobile"}],"webServer":{"command":"npm run start","url":"http://localhost:3000","reuseExistingServer":true}}` },

  { name: 'astro config', entry: 'astro.config.mjs', src: r`import { defineConfig, envField } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import react from '@astrojs/react';
import tailwind from '@tailwindcss/vite';
import vercel from '@astrojs/vercel/serverless';

export default defineConfig({
  site: 'https://example.com',
  output: 'server',
  adapter: vercel({ webAnalytics: { enabled: true } }),
  integrations: [mdx(), sitemap(), react({ include: ['**/react/*'] })],
  markdown: { shikiConfig: { theme: 'github-dark' } },
  vite: { plugins: [tailwind()], ssr: { noExternal: ['some-package'] } },
  env: { schema: { API_URL: envField.string({ context: 'client', access: 'public' }) } },
});` ,
    expect: r`{"site":"https://example.com","output":"server","adapter":{"$opaque":"default of import:@astrojs/vercel/serverless"},"integrations":[{"$opaque":"default of import:@astrojs/mdx"},{"$opaque":"default of import:@astrojs/sitemap"},{"$opaque":"default of import:@astrojs/react"}],"markdown":{"shikiConfig":{"theme":"github-dark"}},"vite":{"plugins":[{"$opaque":"default of import:@tailwindcss/vite"}],"ssr":{"noExternal":["some-package"]}},"env":{"schema":{"API_URL":{"$opaque":"string of import:astro/config"}}}}` },

  { name: 'nuxt config', entry: 'nuxt.config.ts', src: r`export default defineNuxtConfig({
  compatibilityDate: '2024-11-01',
  modules: ['@nuxt/eslint', '@pinia/nuxt', ['@nuxtjs/i18n', { locales: ['en', 'fr'] }], '~/modules/local'],
  css: ['~/assets/main.css'],
  runtimeConfig: { apiSecret: process.env.API_SECRET, public: { apiBase: process.env.API_BASE || '/api' } },
  nitro: { preset: 'node-server', plugins: ['~/server/plugins/db.ts'] },
  vite: { css: { preprocessorOptions: { scss: { additionalData: '@use "~/assets/vars" as *;' } } } },
  $production: { routeRules: { '/**': { isr: true } } },
});` ,
    expect: r`{"compatibilityDate":"2024-11-01","modules":["@nuxt/eslint","@pinia/nuxt",["@nuxtjs/i18n",{"locales":["en","fr"]}],"~/modules/local"],"css":["~/assets/main.css"],"runtimeConfig":{"public":{"apiBase":"/api"}},"nitro":{"preset":"node-server","plugins":["~/server/plugins/db.ts"]},"vite":{"css":{"preprocessorOptions":{"scss":{"additionalData":"@use \"~/assets/vars\" as *;"}}}},"$production":{"routeRules":{"/**":{"isr":true}}}}` },

  { name: 'svelte config', entry: 'svelte.config.js', src: r`import adapter from '@sveltejs/adapter-auto';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { mdsvex } from 'mdsvex';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  extensions: ['.svelte', '.svx'],
  preprocess: [vitePreprocess(), mdsvex({ extensions: ['.svx'] })],
  kit: { adapter: adapter(), alias: { $components: 'src/components', '$lib/*': 'src/lib/*' }, files: { routes: 'src/pages' } },
};
export default config;`, files: { 'package.json': r`{"name":"kit","type":"module"}` } ,
    expect: r`{"extensions":[".svelte",".svx"],"preprocess":[{"$opaque":"vitePreprocess of import:@sveltejs/vite-plugin-svelte"},{"$opaque":"mdsvex of import:mdsvex"}],"kit":{"adapter":{"$opaque":"default of import:@sveltejs/adapter-auto"},"alias":{"$components":"src/components","$lib/*":"src/lib/*"},"files":{"routes":"src/pages"}}}` },

  { name: 'storybook main', entry: '.storybook/main.ts', src: r`import type { StorybookConfig } from '@storybook/react-vite';
import { mergeConfig } from 'vite';
import { dirname, join } from 'path';

const getAbsolutePath = (value: string): any => dirname(require.resolve(join(value, 'package.json')));

const config: StorybookConfig = {
  stories: ['../src/**/*.mdx', '../src/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
  addons: [getAbsolutePath('@storybook/addon-links'), '@storybook/addon-essentials', { name: '@storybook/addon-styling-webpack', options: {} }],
  framework: { name: getAbsolutePath('@storybook/react-vite'), options: {} },
  staticDirs: ['../public'],
  async viteFinal(config) { return mergeConfig(config, { resolve: { alias: { '@': '/src' } } }); },
};
export default config;` ,
    expect: r`{"stories":["../src/**/*.mdx","../src/**/*.stories.@(js|jsx|mjs|ts|tsx)"],"addons":[{"$opaque":"path of import:@storybook/addon-links/package.json"},"@storybook/addon-essentials",{"name":"@storybook/addon-styling-webpack","options":{}}],"framework":{"name":{"$opaque":"path of import:@storybook/react-vite/package.json"},"options":{}},"staticDirs":["../public"],"viteFinal":{"$function":""}}` },

  { name: 'babel config function', entry: 'babel.config.js', src: r`module.exports = function (api) {
  api.cache.using(() => process.env.NODE_ENV);
  const isTest = api.env('test');
  const presets = [['@babel/preset-env', { targets: isTest ? { node: 'current' } : '> 0.5%', modules: false }], '@babel/preset-typescript', ['@babel/preset-react', { runtime: 'automatic' }]];
  const plugins = ['@babel/plugin-transform-runtime', isTest && 'babel-plugin-dynamic-import-node', ['module-resolver', { root: ['./src'], alias: { '@': './src' } }]].filter(Boolean);
  return { presets, plugins, env: { production: { plugins: ['transform-remove-console'] } }, overrides: [{ test: /\.mjs$/, sourceType: 'module' }] };
};` ,
    expect: r`{"$function":""}` },

  { name: 'postcss config', entry: 'postcss.config.cjs', src: r`const purgecss = require('@fullhuman/postcss-purgecss');
const production = process.env.NODE_ENV === 'production';
module.exports = {
  parser: 'postcss-scss',
  plugins: [
    require('postcss-import'),
    require('tailwindcss/nesting')(require('postcss-nesting')),
    require('tailwindcss'),
    require('autoprefixer')({ overrideBrowserslist: ['last 2 versions'] }),
    ...(production ? [purgecss({ content: ['./src/**/*.html'] }), require('cssnano')({ preset: 'default' })] : []),
  ],
};` ,
    expect: r`{"parser":"postcss-scss","plugins":[{"$opaque":"import:postcss-import"},{"$opaque":"import:tailwindcss/nesting"},{"$opaque":"import:tailwindcss"},{"$opaque":"import:autoprefixer"}]}` },

  { name: 'tsup config array with define', entry: 'tsup.config.ts', src: r`import { defineConfig, type Options } from 'tsup';
import { sassPlugin } from 'esbuild-sass-plugin';
import pkg from './package.json';

const shared: Options = { sourcemap: true, clean: true, external: Object.keys(pkg.peerDependencies), esbuildPlugins: [sassPlugin()] };
export default defineConfig((options) => [
  { ...shared, entry: ['src/index.ts', 'src/cli.ts'], format: ['esm', 'cjs'], dts: true, minify: !options.watch },
  { ...shared, entry: { browser: 'src/browser.ts' }, format: 'iife', globalName: 'Lib', platform: 'browser' },
]);`, files: { 'package.json': r`{"name":"lib","peerDependencies":{"react":"*","react-dom":"*"}}` }, calls: [{ path: [], args: [{ watch: false }] }] ,
    expect: r`{"$function":""} CALLS [{"sourcemap":true,"clean":true,"external":["react","react-dom"],"esbuildPlugins":[{"$opaque":"sassPlugin of import:esbuild-sass-plugin"}],"entry":["src/index.ts","src/cli.ts"],"format":["esm","cjs"],"dts":true,"minify":true},{"sourcemap":true,"clean":true,"external":["react","react-dom"],"esbuildPlugins":[{"$opaque":"sassPlugin of import:esbuild-sass-plugin"}],"entry":{"browser":"src/browser.ts"},"format":"iife","globalName":"Lib","platform":"browser"}]` },

  { name: 'commitlint and lint-staged style objects', entry: 'commitlint.config.ts', src: r`import type { UserConfig } from '@commitlint/types';
import { RuleConfigSeverity } from '@commitlint/types';
import scopes from '@commitlint/config-nx-scopes';

const config: UserConfig = {
  extends: ['@commitlint/config-conventional', '@commitlint/config-nx-scopes'],
  parserPreset: 'conventional-changelog-atom',
  formatter: '@commitlint/format',
  rules: { 'scope-enum': async (ctx) => [RuleConfigSeverity.Error, 'always', [...(await scopes.utils.getProjects(ctx)), 'release']], 'subject-case': [2, 'never', ['start-case']] },
  plugins: ['commitlint-plugin-function-rules'],
};
export default config;` ,
    expect: r`{"extends":["@commitlint/config-conventional","@commitlint/config-nx-scopes"],"parserPreset":"conventional-changelog-atom","formatter":"@commitlint/format","rules":{"scope-enum":{"$function":""},"subject-case":[2,"never",["start-case"]]},"plugins":["commitlint-plugin-function-rules"]}` },

  { name: 'cypress config', entry: 'cypress.config.ts', src: r`import { defineConfig } from 'cypress';
import createBundler from '@bahmutov/cypress-esbuild-preprocessor';
import { addCucumberPreprocessorPlugin } from '@badeball/cypress-cucumber-preprocessor';

export default defineConfig({
  e2e: {
    baseUrl: 'http://localhost:4200',
    specPattern: 'cypress/e2e/**/*.cy.{js,ts}',
    supportFile: 'cypress/support/e2e.ts',
    async setupNodeEvents(on, config) { await addCucumberPreprocessorPlugin(on, config); on('file:preprocessor', createBundler({ plugins: [] })); return config; },
  },
  component: { devServer: { framework: 'react', bundler: 'vite' }, specPattern: ['src/**/*.cy.tsx'] },
  reporter: 'cypress-multi-reporters',
  reporterOptions: { reporterEnabled: 'spec, mocha-junit-reporter' },
});` ,
    expect: r`{"e2e":{"baseUrl":"http://localhost:4200","specPattern":"cypress/e2e/**/*.cy.{js,ts}","supportFile":"cypress/support/e2e.ts","setupNodeEvents":{"$function":""}},"component":{"devServer":{"framework":"react","bundler":"vite"},"specPattern":["src/**/*.cy.tsx"]},"reporter":"cypress-multi-reporters","reporterOptions":{"reporterEnabled":"spec, mocha-junit-reporter"}}` },

  { name: 'docusaurus config', entry: 'docusaurus.config.ts', src: r`import { themes as prismThemes } from 'prism-react-renderer';
import type { Config } from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';
import remarkMath from 'remark-math';

const config: Config = {
  title: 'Site',
  url: 'https://example.com',
  baseUrl: '/',
  presets: [['classic', { docs: { sidebarPath: './sidebars.ts', remarkPlugins: [remarkMath] }, blog: false, theme: { customCss: './src/css/custom.css' } } satisfies Preset.Options]],
  plugins: ['@docusaurus/plugin-ideal-image', ['@docusaurus/plugin-pwa', { debug: true }], require.resolve('./plugins/local')],
  themes: ['@docusaurus/theme-mermaid'],
  themeConfig: { prism: { theme: prismThemes.github, darkTheme: prismThemes.dracula }, navbar: { items: [{ to: '/docs', label: 'Docs' }] } } satisfies Preset.ThemeConfig,
};
export default config;`, files: { 'plugins/local.js': r`module.exports = () => ({ name: 'local' })` } ,
    expect: r`{"title":"Site","url":"https://example.com","baseUrl":"/","presets":[["classic",{"docs":{"sidebarPath":"./sidebars.ts","remarkPlugins":[{"$opaque":"default of import:remark-math"}]},"blog":false,"theme":{"customCss":"./src/css/custom.css"}}]],"plugins":["@docusaurus/plugin-ideal-image",["@docusaurus/plugin-pwa",{"debug":true}],"/p/plugins/local.js"],"themes":["@docusaurus/theme-mermaid"],"themeConfig":{"prism":{"theme":{"$opaque":"github of import:prism-react-renderer"},"darkTheme":{"$opaque":"dracula of import:prism-react-renderer"}},"navbar":{"items":[{"to":"/docs","label":"Docs"}]}}}` },

  { name: 'drizzle and release-it style', entry: 'drizzle.config.ts', src: r`import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';
import { z } from 'zod';

const env = z.object({ DATABASE_URL: z.string().url() }).parse(process.env);
export default defineConfig({ schema: ['./src/db/schema.ts', './src/db/auth.ts'], out: './drizzle', dialect: 'postgresql', dbCredentials: { url: env.DATABASE_URL }, strict: true });` ,
    expect: r`{"schema":["./src/db/schema.ts","./src/db/auth.ts"],"out":"./drizzle","dialect":"postgresql","dbCredentials":{"url":{"$opaque":"DATABASE_URL of import:zod"}},"strict":true}` },

  { name: 'vue cli and stylelint style commonjs', entry: 'stylelint.config.js', src: r`const { propertyOrdering } = require('stylelint-semantic-groups');
const base = require('./stylelint.base');
module.exports = {
  ...base,
  extends: [...base.extends, 'stylelint-config-recess-order'],
  plugins: ['stylelint-order', 'stylelint-scss'].concat(process.env.A11Y ? ['stylelint-a11y'] : []),
  customSyntax: 'postcss-scss',
  rules: { 'order/properties-order': propertyOrdering, 'selector-class-pattern': null },
  overrides: [{ files: ['**/*.vue'], customSyntax: 'postcss-html', extends: ['stylelint-config-recommended-vue'] }],
};`, files: { 'stylelint.base.js': r`module.exports = { extends: ['stylelint-config-standard-scss'], ignoreFiles: ['dist/**'] }` } ,
    expect: r`{"extends":["stylelint-config-standard-scss","stylelint-config-recess-order"],"ignoreFiles":["dist/**"],"plugins":["stylelint-order","stylelint-scss"],"customSyntax":"postcss-scss","rules":{"order/properties-order":{"$opaque":"propertyOrdering of import:stylelint-semantic-groups"},"selector-class-pattern":null},"overrides":[{"files":["**/*.vue"],"customSyntax":"postcss-html","extends":["stylelint-config-recommended-vue"]}]}` },

  { name: 'react router config with presets', entry: 'react-router.config.ts', src: r`import type { Config } from '@react-router/dev/config';
import { vercelPreset } from '@vercel/react-router/vite';
export default { appDirectory: 'app', ssr: true, presets: [vercelPreset()], future: { unstable_optimizeDeps: true }, async prerender() { return ['/', '/about'] } } satisfies Config;`, calls: [{ path: ['prerender'], args: [] }] ,
    expect: r`{"appDirectory":"app","ssr":true,"presets":[{"$opaque":"vercelPreset of import:@vercel/react-router/vite"}],"future":{"unstable_optimizeDeps":true},"prerender":{"$function":""}} CALLS ["/","/about"]` },
].map(c => ({ ...c, tolerant: true }));

module.exports = { language, builtin, module: modules, typescript, node, uninstalled };
