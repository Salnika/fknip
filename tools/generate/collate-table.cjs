#!/usr/bin/env node
// Writes pkg/text/collate_table.blood: the tables `fknip.text.compare` needs to order text
// the way `new Intl.Collator('en-US').compare` does.
//
//   node tools/generate/collate-table.cjs            # rewrite the table
//   node tools/generate/collate-table.cjs --check    # exit 1 when the file is out of date
//
// Nothing here is copied from ICU or the Unicode collation tables. Every number is worked
// out from what Node answers when asked to compare short strings:
//
//   - which characters are ignored (they compare equal to the empty string);
//   - the first-level ("primary") order of the characters U+0000..U+017F, by sorting them
//     with a collator of sensitivity `base`;
//   - the second-level order of the combining marks U+0300..U+036F after a letter, by
//     sorting `a` + mark with a collator of sensitivity `accent`;
//   - letters with a canonical decomposition (`é` is `e` + U+0301) are that decomposition;
//   - which marks change places when a text is normalized (`'a\u0301\u0327'.normalize('NFD')`
//     puts the cedilla first): Node compares canonically equivalent texts as equal, so
//     the marks after a letter have to be read in that order;
//   - the handful of characters that are neither, listed below with what they were seen to
//     be equivalent to. Each of those claims is checked here before the table is written,
//     and the whole table is checked again by `tools/layers/text/diff.cjs collate`, which compares
//     the Blood implementation with Node on hundreds of thousands of random strings.
//
// The model: a character is one to three "elements", each with a primary, a secondary and
// a tertiary weight. Two texts are compared by their primaries first, then their
// secondaries, then their tertiaries, each time skipping the zero weights.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const out = path.join(__dirname, '../..', 'pkg', 'text', 'collate_table.blood');

const C3 = new Intl.Collator('en-US');
const C2 = new Intl.Collator('en-US', { sensitivity: 'accent' });
const C1 = new Intl.Collator('en-US', { sensitivity: 'base' });

const ch = cp => String.fromCodePoint(cp);
const cpOf = s => s.codePointAt(0);
const name = s => [...s].map(c => `U+${cpOf(c).toString(16).toUpperCase().padStart(4, '0')}`).join(' ');
const fail = message => {
  console.error(`text-collate-table: ${message}`);
  process.exit(2);
};
const check = (condition, message) => {
  if (!condition) fail(`a claim about the collator does not hold: ${message}`);
};

// --- weights ---

// Tertiary weights, in the order observed: `a` < `µ`-like compatibility forms < `A` <
// `Æ`-like capital compatibility forms < superscripts < no-break space < fractions.
const T = { common: 1, compat: 2, upper: 3, compatUpper: 4, superscript: 5, noBreak: 6, fraction: 7 };
// Secondary weights: 1 for a plain letter, 2.. for the combining marks in their observed
// order, then two weights above every mark.
const S_COMMON = 1;
const S_LIGATURE = 0xf0; // the element between the two letters of æ, œ, ß
const S_VARIANT = 0xf8; // the element after d, l, s that makes ð, ŀ, ſ

// Primary weights. Ranks come from sorting; they are spread over four bands so that
// characters without an entry can be put, by code point, after the symbols of the table
// and after its letters.
const SYMBOL_OTHER = 0x400; // + code point: a symbol or punctuation mark without an entry
const LETTER_TABLE = 0x200000; // + rank: a digit or letter of the table
const LETTER_OTHER = 0x300000; // + code point: a letter or digit without an entry

// --- characters that are neither plain nor a canonical decomposition ---

// Two or three letters at the first level. `mid` puts the ligature element between them.
const EXPANSIONS = {
  'æ': { parts: ['a', 'e'], mid: true, t: 'compat' },
  'Æ': { parts: ['A', 'E'], mid: true, t: 'compat' },
  'œ': { parts: ['o', 'e'], mid: true, t: 'compat' },
  'Œ': { parts: ['O', 'E'], mid: true, t: 'compat' },
  'ß': { parts: ['s', 's'], mid: true, t: 'compat' },
  'ĳ': { parts: ['i', 'j'], t: 'compat' },
  'Ĳ': { parts: ['I', 'J'], t: 'compat' },
  'ŉ': { parts: ['\u02bc', 'n'], t: 'compat' },
  '½': { parts: ['1', '\u2044', '2'], t: 'fraction' },
  '¼': { parts: ['1', '\u2044', '4'], t: 'fraction' },
  '¾': { parts: ['3', '\u2044', '4'], t: 'fraction' },
};
// The same as a letter followed by a combining overlay, at all three levels.
const OVERLAYS = {
  'đ': 'd\u0335', 'Đ': 'D\u0335', 'ħ': 'h\u0335', 'Ħ': 'H\u0335', 'ł': 'l\u0335', 'Ł': 'L\u0335', 'ø': 'o\u0338', 'Ø': 'O\u0338',
};
// A letter followed by an element that only has a secondary weight, higher than every mark.
const VARIANTS = { 'ð': 'd', 'Ð': 'D', 'ŀ': 'l', 'Ŀ': 'L', 'ſ': 's' };
// The same as another character but for the third level.
const TERTIARY = {
  'ª': ['a', 'superscript'], 'º': ['o', 'superscript'], '¹': ['1', 'superscript'], '²': ['2', 'superscript'],
  '³': ['3', 'superscript'], 'µ': ['\u03bc', 'compat'], '\u00a0': [' ', 'noBreak'],
};
// Characters outside U+0000..U+017F that the entries above refer to. U+2044 gets a rank
// among the symbols of the table; the two letters are ordered by code point like every
// other letter without an entry.
const FRACTION_SLASH = '\u2044';
const OUTSIDE_LETTERS = ['\u02bc', '\u03bc'];

// --- what Node says ---

const ZONE_END = 0x180;
const MARK_START = 0x300;
const MARK_END = 0x370;

const isIgnorable = s => C3.compare(s, '') === 0;
const zone = [];
for (let cp = 0; cp < ZONE_END; cp++) zone.push(ch(cp));

// The marks: after a letter they change the second level only.
const marks = new Map(); // mark -> { weight } | { parts } | { ignorable } | { letter }
{
  const plain = [];
  for (let cp = MARK_START; cp < MARK_END; cp++) {
    const m = ch(cp);
    const nfd = m.normalize('NFD');
    if (C3.compare(`a${m}`, 'a') === 0) marks.set(m, { ignorable: true });
    else if (nfd !== m) marks.set(m, { parts: [...nfd] });
    else if (C1.compare(`a${m}`, 'a') !== 0) marks.set(m, { letter: true });
    else plain.push(m);
  }
  plain.sort((x, y) => C2.compare(`a${x}`, `a${y}`) || cpOf(x) - cpOf(y));
  let weight = S_COMMON;
  let previous = null;
  for (const m of plain) {
    if (previous === null || C2.compare(`a${previous}`, `a${m}`) !== 0) weight++;
    else check(C3.compare(`a${previous}`, `a${m}`) === 0, `${name(previous)} and ${name(m)} differ at the third level only`);
    marks.set(m, { weight });
    previous = m;
  }
  check(weight < S_LIGATURE, 'too many mark weights');
  // Reorder classes: normalization sorts the marks after a letter by their combining
  // class and keeps the order of marks of one class. Number the classes 1.. in that order.
  const swaps = (x, y) => x !== y && `a${x}${y}`.normalize('NFD') === `a${y}${x}`;
  const byClass = [...plain].sort((x, y) => (swaps(y, x) ? -1 : swaps(x, y) ? 1 : cpOf(x) - cpOf(y)));
  let cls = 0;
  byClass.forEach((m, i) => {
    // `swaps(x, y)`: normalization puts y before x, so x has the higher class.
    if (i > 0 && swaps(byClass[i - 1], m)) fail(`marks are not ordered by class at ${name(m)}`);
    if (i === 0 || swaps(m, byClass[i - 1])) cls++;
    marks.get(m).cls = cls;
  });
  check(cls < 16, 'reorder classes fit in four bits');
  for (const x of plain) {
    for (const y of plain) {
      const want = marks.get(x).cls > marks.get(y).cls;
      check(swaps(x, y) === want, `${name(x)} and ${name(y)} swap exactly when the first has the higher class`);
    }
  }
  for (const [m, info] of marks) {
    if (info.parts) for (const part of info.parts) check(marks.get(part)?.weight, `${name(m)} decomposes into the plain mark ${name(part)}`);
  }
  // The order does not depend on the letter before the mark.
  for (const base of ['e', 'Z', 'ø', '1']) {
    for (let i = 1; i < plain.length; i++) {
      const want = Math.sign(marks.get(plain[i - 1]).weight - marks.get(plain[i]).weight);
      check(Math.sign(C2.compare(base + plain[i - 1], base + plain[i])) === want, `marks keep their order after ${base}`);
    }
  }
}

// Classify the characters of the zone.
const kinds = new Map(); // char -> { kind, ... }
for (const c of zone) {
  const nfd = c.normalize('NFD');
  if (isIgnorable(c)) kinds.set(c, { kind: 'ignorable' });
  else if (nfd !== c) kinds.set(c, { kind: 'decomposed', parts: [...nfd] });
  else if (EXPANSIONS[c]) kinds.set(c, { kind: 'expansion', ...EXPANSIONS[c] });
  else if (OVERLAYS[c]) kinds.set(c, { kind: 'decomposed', parts: [...OVERLAYS[c]] });
  else if (VARIANTS[c]) kinds.set(c, { kind: 'variant', of: VARIANTS[c] });
  else if (TERTIARY[c]) kinds.set(c, { kind: 'tertiary', of: TERTIARY[c][0], t: TERTIARY[c][1] });
  else {
    const lower = c.toLowerCase();
    if (lower !== c && lower.length === 1 && C2.compare(c, lower) === 0) kinds.set(c, { kind: 'upper', of: lower });
    else kinds.set(c, { kind: 'atom' });
  }
}

// Check the claims.
for (const [c, e] of Object.entries(EXPANSIONS)) {
  check(C1.compare(c, e.parts.join('')) === 0, `${c} has the letters ${e.parts.join(' ')}`);
  if (e.mid) check(C2.compare(c, e.parts.join('')) > 0, `${c} sorts after ${e.parts.join('')}`);
  else check(C2.compare(c, e.parts.join('')) === 0 && C3.compare(c, e.parts.join('')) !== 0, `${c} differs from ${e.parts.join('')} at the third level only`);
}
for (const [c, to] of Object.entries(OVERLAYS)) check(C3.compare(c, to) === 0, `${c} is ${name(to)}`);
for (const [c, of] of Object.entries(VARIANTS)) {
  check(C1.compare(c, of) === 0 && C2.compare(c, of) > 0, `${c} is a variant of ${of}`);
  for (const [m, info] of marks) if (info.weight) check(C2.compare(c, of + m) > 0, `${c} sorts after ${of} + ${name(m)}`);
}
for (const [c, [of]] of Object.entries(TERTIARY)) check(C2.compare(c, of) === 0 && C3.compare(c, of) > 0, `${c} is a third-level variant of ${name(of)}`);
check(C2.compare('sſ', 'ß') < 0 && C2.compare('ß', 'ſs') < 0, 'the element of ß is below the one of ſ');
check(C3.compare('l\u00b7', 'ŀ') === 0 && C3.compare('L\u00b7', 'Ŀ') === 0, 'l + middle dot is ŀ');
check(C3.compare('l\u0387', 'ŀ') === 0, 'l + Greek ano teleia is ŀ');
check(C3.compare('l\u0301\u00b7', 'ĺ\u00b7') === 0 && C2.compare('l\u0301\u00b7', 'ŀ\u0301') !== 0, 'the middle dot only joins an l right before it');

// First-level ranks: every character with one primary of its own, sorted.
const atoms = zone.filter(c => kinds.get(c).kind === 'atom');
atoms.push(FRACTION_SLASH);
atoms.sort((x, y) => C1.compare(x, y) || cpOf(x) - cpOf(y));
const rank = new Map();
{
  let r = 0;
  for (let i = 0; i < atoms.length; i++) {
    if (i > 0) check(C1.compare(atoms[i - 1], atoms[i]) < 0, `${name(atoms[i - 1])} and ${name(atoms[i])} have primaries of their own`);
    rank.set(atoms[i], ++r);
  }
}
const digitRank = rank.get('0');
for (const c of atoms) {
  const isWord = /[\p{L}\p{N}]/u.test(c);
  check(isWord === rank.get(c) >= digitRank, `${name(c)} is on the right side of the digit 0`);
}
for (const c of OUTSIDE_LETTERS) check(C1.compare(c, atoms[atoms.length - 1]) > 0, `${name(c)} sorts after the letters of the table`);
check(rank.size < 256 && digitRank < SYMBOL_OTHER, 'ranks fit');

// --- elements ---

const element = (primary, secondary, tertiary, cls = 0) =>
  (BigInt(primary) << 16n) | (BigInt(secondary) << 8n) | (BigInt(cls) << 4n) | BigInt(tertiary);
const tertiaryOf = e => e & 0xfn;
const withTertiary = (e, tertiary) => (e & ~0xfn) | BigInt(tertiary);
const primaryOfRank = r => (r < digitRank ? r : LETTER_TABLE + r);

/// The elements of one character of the zone, of a mark, or of an outside character the
/// entries refer to.
const elementsOf = c => {
  if (c === FRACTION_SLASH) return [element(primaryOfRank(rank.get(c)), S_COMMON, T.common)];
  if (OUTSIDE_LETTERS.includes(c)) return [element(LETTER_OTHER + cpOf(c), S_COMMON, T.common)];
  if (marks.has(c)) {
    const info = marks.get(c);
    if (info.ignorable) return [];
    if (info.parts) return info.parts.flatMap(elementsOf);
    if (info.weight) return [element(0, info.weight, T.common, info.cls)];
    fail(`${name(c)} has no entry`);
  }
  const k = kinds.get(c);
  if (!k) fail(`${name(c)} has no entry`);
  switch (k.kind) {
    case 'ignorable':
      return [];
    case 'atom':
      return [element(primaryOfRank(rank.get(c)), S_COMMON, T.common)];
    case 'upper':
      return elementsOf(k.of).map(e => withTertiary(e, T.upper));
    case 'decomposed':
      return k.parts.flatMap(elementsOf);
    case 'variant':
      return [...elementsOf(k.of), element(0, S_VARIANT, T.common)];
    case 'tertiary': {
      const [base] = elementsOf(k.of);
      return [withTertiary(base, T[k.t])];
    }
    case 'expansion': {
      const list = [];
      k.parts.forEach((part, i) => {
        const [base] = elementsOf(part);
        const upper = tertiaryOf(base) === BigInt(T.upper);
        const tertiary = k.t === 'compat' ? (upper ? T.compatUpper : T.compat) : T[k.t];
        if (k.mid && i === 1) list.push(element(0, S_LIGATURE, T.common));
        list.push(withTertiary(base, tertiary));
      });
      return list;
    }
    default:
      return fail(`unknown kind ${k.kind}`);
  }
};

// Characters outside the zone that are canonically the same as characters of the zone
// with marks of the table (Node compares canonically equivalent texts as equal).
const extras = [];
for (let cp = ZONE_END; cp < 0x10000; cp++) {
  if (cp >= MARK_START && cp < MARK_END) continue;
  if (cp >= 0xd800 && cp <= 0xdfff) continue;
  const c = ch(cp);
  const parts = [...c.normalize('NFD')];
  if (parts.length === 1 && parts[0] === c) continue;
  const known = p => (cpOf(p) < ZONE_END && !isIgnorable(p)) || (marks.has(p) && !marks.get(p).letter);
  if (!parts.every(known)) continue;
  if (marks.has(parts[0])) continue;
  check(C3.compare(c, parts.join('')) === 0, `${name(c)} is ${name(parts.join(''))}`);
  extras.push({ c, elements: parts.flatMap(elementsOf) });
}
extras.push({ c: FRACTION_SLASH, elements: elementsOf(FRACTION_SLASH) });
extras.sort((x, y) => cpOf(x.c) - cpOf(y.c));

// --- the pool ---

const pool = [];
const poolIndex = new Map();
const COUNT_BITS = 3;
/// Puts a list of elements in the pool and returns `start << COUNT_BITS | count`.
const entryOf = elements => {
  if (elements.length === 0) return 0;
  check(elements.length < 1 << COUNT_BITS, 'an entry has few elements');
  // The reader of `collate.blood` relies on this: marks come last in an entry.
  const classes = elements.map(e => Number((e >> 4n) & 0xfn));
  check(classes.every((k, i) => i === 0 || k >= classes[i - 1]), 'an entry has its letters first and its marks in canonical order');
  const key = elements.join(',');
  if (!poolIndex.has(key)) {
    poolIndex.set(key, pool.length);
    pool.push(...elements);
  }
  const entry = (poolIndex.get(key) << COUNT_BITS) | elements.length;
  check(entry < 0xffff, 'entries fit in 16 bits');
  return entry;
};

const asciiRank = [];
const asciiElement = [];
for (let cp = 0; cp < 0x80; cp++) {
  const elements = elementsOf(ch(cp));
  check(elements.length <= 1, 'an ASCII character is one element');
  const k = kinds.get(ch(cp));
  asciiRank.push(elements.length === 0 ? 0 : rank.get(k.kind === 'upper' ? k.of : ch(cp)));
  asciiElement.push(elements.length === 0 ? 0n : elements[0]);
}
// The fast path of `compare` takes two different ASCII bytes of one rank for a letter in
// its two cases.
for (let x = 0; x < 0x80; x++) {
  for (let y = 0; y < x; y++) {
    if (asciiRank[x] !== 0 && asciiRank[x] === asciiRank[y]) check((x ^ y) === 0x20 && /[a-z]/.test(ch(x | 0x20)), 'equal ranks in ASCII are case pairs');
  }
}
const latin = [];
for (let cp = 0x80; cp < ZONE_END; cp++) latin.push(entryOf(elementsOf(ch(cp))));
const NO_ENTRY = 0xffff;
const markEntries = [];
for (let cp = MARK_START; cp < MARK_END; cp++) markEntries.push(marks.get(ch(cp)).letter ? NO_ENTRY : entryOf(elementsOf(ch(cp))));
const extraEntries = extras.map(x => (BigInt(cpOf(x.c)) << 16n) | BigInt(entryOf(x.elements)));
const lDotLower = entryOf(elementsOf('ŀ'));
const lDotUpper = entryOf(elementsOf('Ŀ'));

// --- output ---

const hex = (n, width) => `0x${n.toString(16).toUpperCase().padStart(width, '0')}`;
const rows = (values, perRow, format) => {
  const lines = [];
  for (let i = 0; i < values.length; i += perRow) lines.push(`    ${values.slice(i, i + perRow).map(format).join(', ')},`);
  return lines.join('\n');
};

const text = `namespace fknip.text

// Generated by tools/generate/collate-table.cjs from the order Node's \`Intl.Collator\` gives
// (Node ${process.version}, ICU ${process.versions.icu}, Unicode ${process.versions.unicode}).
// Do not edit: change the script and run it again.
//
// An element is \`primary << 16 | secondary << 8 | class << 4 | tertiary\`. \`class\` is 0
// for a letter and 1.. for a combining mark: the marks after a letter are read in the
// order of their classes, which is the order normalization gives them. An entry is
// \`start << ${COUNT_BITS} | count\`: \`count\` elements of \`COLLATE_POOL\` from \`start\`; 0 is a
// character that is ignored.

/// The secondary weight of a letter without a mark.
priv const COLLATE_SECONDARY_COMMON: u64 = ${S_COMMON}

/// The tertiary weight of a lowercase letter and of everything that has no case.
priv const COLLATE_TERTIARY_COMMON: u64 = ${T.common}

/// The tertiary weight of an uppercase letter.
priv const COLLATE_TERTIARY_UPPER: u64 = ${T.upper}

/// Added to a code point: the primary weight of a symbol that has no entry. It lies after
/// the symbols of the table and before the digit 0.
priv const COLLATE_SYMBOL_OTHER: u64 = ${hex(SYMBOL_OTHER, 1)}

/// Added to a code point: the primary weight of a letter or digit that has no entry. It
/// lies after the letters of the table.
priv const COLLATE_LETTER_OTHER: u64 = ${hex(LETTER_OTHER, 1)}

/// How many bits of an entry hold the number of elements.
priv const COLLATE_COUNT_BITS: u64 = ${COUNT_BITS}

/// The entry of a combining mark that is handled like a letter without an entry.
priv const COLLATE_NO_ENTRY: u16 = ${hex(NO_ENTRY, 4)}

/// The entry of \`l\` followed by a middle dot (U+00B7 or U+0387), which is \`ŀ\`.
priv const COLLATE_L_DOT_LOWER: u16 = ${hex(lDotLower, 4)}

/// The entry of \`L\` followed by a middle dot, which is \`Ŀ\`.
priv const COLLATE_L_DOT_UPPER: u16 = ${hex(lDotUpper, 4)}

/// The first-level rank of each ASCII character, 0 for the ignored control characters.
/// The two cases of a letter share a rank; no other two characters do.
priv const COLLATE_ASCII_RANK: [u8; 128] = [
${rows(asciiRank, 16, n => String(n).padStart(3))}
]

/// The element of each ASCII character, 0 for the ignored control characters.
priv const COLLATE_ASCII_ELEMENT: [u64; 128] = [
${rows(asciiElement, 8, n => hex(n, 10))}
]

/// The entries of U+0080..U+017F.
priv const COLLATE_LATIN: [u16; ${latin.length}] = [
${rows(latin, 16, n => hex(n, 4))}
]

/// The entries of the combining marks U+0300..U+036F.
priv const COLLATE_MARK: [u16; ${markEntries.length}] = [
${rows(markEntries, 16, n => hex(n, 4))}
]

/// Characters outside those two ranges that are, to the collator, the same as characters
/// of the table: \`code point << 16 | entry\`, sorted. They are the precomposed Latin
/// letters whose canonical decomposition is a letter and marks of the table (\`ǎ\`, \`ế\`),
/// a few signs with a canonical twin (Kelvin sign, Greek question mark) and the fraction
/// slash U+2044 that \`½\` contains.
priv const COLLATE_EXTRA: [u32; ${extraEntries.length}] = [
${rows(extraEntries, 8, n => hex(n, 8))}
]

/// The elements the entries point into.
priv const COLLATE_POOL: [u64; ${pool.length}] = [
${rows(pool, 8, n => hex(n, 10))}
]
`;

if (process.argv.includes('--check')) {
  const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (current !== text) fail('pkg/text/collate_table.blood is out of date');
  console.log('pkg/text/collate_table.blood is up to date');
} else {
  fs.writeFileSync(out, text);
  console.log(
    `wrote pkg/text/collate_table.blood: ${rank.size} ranks (digit 0 is ${digitRank}), ${new Set([...marks.values()].map(m => m.weight).filter(Boolean)).size} mark weights, ` +
      `${extras.length} extra characters, ${pool.length} elements`
  );
}
