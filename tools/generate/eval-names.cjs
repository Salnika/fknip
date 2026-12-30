// Dev tool: writes pkg/eval/names.blood, the table of the names the evaluator knows by
// number (property names of built-ins, globals, module wrapper variables).
//   node tools/generate/eval-names.cjs
// Add a name to the list below, run the tool, then use `S_NAME` in a `match`.
const fs = require('node:fs');
const path = require('node:path');

const NAMES = `
this arguments %home import * new.target default exports module require __dirname __filename __esModule
undefined NaN Infinity globalThis global window self document navigator
Object Array String Number Boolean Symbol JSON Math Promise Map Set WeakMap WeakSet RegExp Error TypeError
RangeError SyntaxError ReferenceError EvalError URIError AggregateError Date URL URLSearchParams console process
Buffer parseInt parseFloat isNaN isFinite structuredClone encodeURIComponent decodeURIComponent encodeURI decodeURI
setTimeout setInterval setImmediate clearTimeout clearInterval queueMicrotask defineNuxtConfig defineNitroConfig
fetch Function Reflect Proxy Intl
BigInt TextEncoder TextDecoder AbortController performance
length name message stack cause prototype constructor __proto__ source flags global lastIndex index input groups
size href pathname search hash origin protocol host hostname port searchParams username password
keys values entries fromEntries assign freeze isFrozen seal hasOwn hasOwnProperty defineProperty defineProperties
getOwnPropertyNames getOwnPropertyDescriptor getOwnPropertyDescriptors getPrototypeOf setPrototypeOf create is getOwnPropertySymbols preventExtensions isExtensible isSealed groupBy
ownKeys deleteProperty construct asin acos
isArray from of map filter flatMap flat reduce reduceRight forEach find findIndex findLast findLastIndex some every
includes indexOf lastIndexOf concat slice splice push pop shift unshift join sort reverse fill at toSorted toReversed
toSpliced with copyWithin
charAt charCodeAt codePointAt startsWith endsWith split trim trimStart trimEnd trimLeft trimRight toLowerCase
toUpperCase toLocaleLowerCase toLocaleUpperCase replace replaceAll match matchAll padStart padEnd repeat substring
substr localeCompare normalize toString toLocaleString valueOf toJSON propertyIsEnumerable isPrototypeOf raw fromCharCode fromCodePoint
test exec
parse stringify
abs floor ceil round trunc sign sqrt cbrt pow min max random log log2 log10 exp sin cos tan atan atan2 hypot PI E
LN2 LN10 SQRT2 imul clz32 fround
isInteger isSafeInteger MAX_SAFE_INTEGER MIN_SAFE_INTEGER MAX_VALUE MIN_VALUE EPSILON POSITIVE_INFINITY
NEGATIVE_INFINITY toFixed toPrecision
resolve reject all allSettled race any then catch finally
get set has delete add clear
for iterator asyncIterator description
env cwd platform argv version versions arch pid exit on once off emit exitCode stdout stderr stdin nextTick
execPath execArgv title release uptime hrtime memoryUsage emitWarning browser
warn error info debug trace dir table group groupEnd time timeEnd assert
dirname basename extname relative isAbsolute sep delimiter format posix win32 toNamespacedPath root base ext
fileURLToPath pathToFileURL
existsSync readFileSync readdirSync statSync lstatSync realpathSync accessSync writeFileSync mkdirSync rmSync
unlinkSync isDirectory isFile isSymbolicLink mtimeMs mtime promises readFile readdir stat access constants
createRequire builtinModules
homedir tmpdir EOL cpus type hostname arch totalmem freemem userInfo endianness availableParallelism
apply call bind
url filename meta main paths cache id loaded children parent
command mode value writable enumerable configurable done next return throw
getTime getFullYear toISOString now
async sync
node development production test
write dirxml groupCollapsed count countReset timeLog inspect formatWithOptions stripVTControlCharacters styleText
promisify deprecate isDeepStrictEqual custom isatty createHash update digest
writeFile appendFile appendFileSync mkdir rm unlink copyFile copyFileSync rename renameSync realpath lstat
createWriteStream getColorDepth hasColors isTTY columns rows fd writable _handle UTC toLocaleDateString
union intersection difference symmetricDifference isSubsetOf isSupersetOf isDisjointFrom toArray take drop
end bigint performance timeOrigin
LOG10E LOG2E SQRT1_2 dotAll ignoreCase multiline sticky unicode hasIndices unicodeSets isWellFormed toWellFormed toExponential
minimumFractionDigits maximumFractionDigits Segmenter segment isBuffer types isSet isMap isRegExp isDate isPromise isTypedArray isArrayBuffer isNativeError isAnyArrayBuffer isWeakMap isWeakSet Collator NumberFormat compare numeric sensitivity \x01@Symbol.iterator
`;

const seen = new Set();
const names = [''];
for (const n of NAMES.split(/\s+/)) {
  if (!n || seen.has(n)) continue;
  seen.add(n);
  names.push(n);
}
const ident = n =>
  'S_' +
  n
    .replace(/^\x01@/, 'KEY_')
    .replace(/^__/, 'UU_')
    .replace(/\./g, '_')
    .replace('*', 'STAR')
    .replace('%', '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toUpperCase();
// Two names that differ only in case (`Map` and `map`): the capitalised one is `S_MAP_CLASS`.
const counts = new Map();
for (const n of names) counts.set(ident(n), (counts.get(ident(n)) || 0) + 1);
const used = new Map();
let out = '// GENERATED by tools/generate/eval-names.cjs. Do not edit by hand.\nnamespace fknip.eval\n\n';
out += '/// The names the evaluator knows by number: `NAMES[i]` is the name of symbol `i`. Symbol 0 is\n/// the empty name. Every other name gets its number when it is first met.\n';
out += `priv const NAMES: [str; ${names.length}] = [\n`;
for (let i = 0; i < names.length; i += 8) out += '    ' + names.slice(i, i + 8).map(n => JSON.stringify(n).replace('\\u0001', '\\x01')).join(', ') + ',\n';
out += ']\n\n';
names.forEach((n, i) => {
  if (i === 0) return;
  let id = ident(n);
  if (counts.get(id) > 1 && /^[A-Z]/.test(n)) id += '_CLASS';
  while (used.has(id)) id += '_';
  used.set(id, n);
  out += `priv const ${id}: u32 = ${i}\n`;
});
fs.writeFileSync(path.join(__dirname, '../../pkg/eval/names.blood'), out);
console.log(`${names.length} names`);
