// Oracle for pkg/shell: runs the real `unbash` (the bash parser knip uses) and prints the
// tree in the canonical text form that `build/fknip-sh` prints too.
//
// One node per line: `<depth spaces><Type> <pos> <end> key=value ...`, children after
// their parent in unbash's own `forEachChild` order. Positions are UTF-8 byte offsets
// into the source the node belongs to (unbash counts UTF-16 units; converted here).
// Strings are JSON-encoded. A script's errors follow its line as `!error <pos> <message>`.
//
// Usage: node tools/layers/shell/oracle.mjs FILE.json   (a JSON array of scripts; prints every dump)
//        import { dump, normalize } from "./oracle.mjs"
import reference from "../../reference.cjs";
import { readFileSync } from "node:fs";

const UNBASH = process.env.UNBASH_DIR || `${reference.MODULES}/unbash/dist`;
const { parse, forEachChild } = await import(`${UNBASH}/parser.js`);

/** The string as it reaches the Blood binary: lone surrogates become U+FFFD. */
export const normalize = script => Buffer.from(script, "utf8").toString("utf8");

const str = value => JSON.stringify(typeof value === "string" ? value.toWellFormed() : value);

/** UTF-16 offset to UTF-8 byte offset, for one source string. */
const converter = source => {
  let ascii = true;
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) > 127) {
      ascii = false;
      break;
    }
  }
  if (ascii) return pos => pos;
  const table = new Uint32Array(source.length + 1);
  let bytes = 0;
  for (let i = 0; i < source.length; i++) {
    table[i] = bytes;
    const code = source.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < source.length) {
      const low = source.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        bytes += 4;
        table[++i] = bytes - 2; // inside the pair: never a node boundary in practice
      } else bytes += 3;
    } else bytes += 3;
  }
  table[source.length] = bytes;
  return pos => (pos <= source.length ? table[pos] : bytes + (pos - source.length));
};

const span = (range, at) => (range ? `${at(range.pos)}-${at(range.end)}` : "none");
const count = list => (list ? String(list.length) : "none");
const flag = value => (value ? "1" : "0");

/** The scalar fields of one node, as ` key=value` pairs. */
const fields = (node, at) => {
  switch (node.type) {
    case "Statement":
      return ` background=${flag(node.background)}`;
    case "Command":
      return ` prefix=${node.prefix.length} name=${flag(node.name)} suffix=${node.suffix.length}`;
    case "Pipeline":
      return ` prefixes=${node.prefixes.length} commands=${node.commands.length} operators=${str(node.operators)}`;
    case "Time":
      return ` keywordEnd=${at(node.keywordEnd)} posix=${span(node.posix, at)} endOfOptions=${span(node.endOfOptions, at)}`;
    case "AndOr":
      return ` commands=${node.commands.length} operators=${str(node.operators)}`;
    case "If":
      return ` elif=${node.elif.length} else=${flag(node.else)}`;
    case "For":
    case "Select":
      return ` wordlist=${count(node.wordlist)}`;
    case "While":
      return ` kind=${str(node.kind)}`;
    case "Coproc":
      return ` name=${flag(node.name)}`;
    case "CompoundList":
      return ` commands=${node.commands.length}`;
    case "Case":
      return ` items=${node.items.length}`;
    case "CaseItem":
      return ` pattern=${node.pattern.length} terminator=${node.terminator ? str(node.terminator) : "none"}`;
    case "ArithmeticFor":
      return ` initialize=${flag(node.initialize)} test=${flag(node.test)} update=${flag(node.update)}`;
    case "TestUnary":
    case "TestBinary":
      return ` operator=${str(node.operator)}`;
    case "TestLogical":
      return ` operator=${str(node.operator)} operands=${node.operands.length}`;
    case "TestNot":
      return ` negations=${node.negations.length}`;
    case "ArithmeticCommand":
      return ` body=${str(node.body)} expression=${flag(node.expression)}`;
    case "Redirected":
      return ` redirects=${node.redirects.length}`;
    case "Redirect":
    case "HereString":
      return ` operator=${str(node.operator)} descriptor=${flag(node.descriptor)} target=${flag(node.target)}`;
    case "HereDoc":
      return ` operator=${str(node.operator)} descriptor=${flag(node.descriptor)} delimiter=${flag(node.delimiter)} closing=${span(node.closing, at)}`;
    case "FileDescriptor":
      return ` value=${node.value}`;
    case "FileDescriptorVariable":
      return ` name=${str(node.name)}`;
    case "HereDocDelimiter":
      return ` text=${str(node.text)} value=${str(node.value)} quoted=${flag(node.quoted)}`;
    case "HereDocBody":
      return ` text=${str(node.text)} parts=${count(node.parts)}`;
    case "Word": {
      const text = node.text;
      const value = node.value;
      return ` text=${str(text)} value=${str(value)} parts=${count(node.parts)}`;
    }
    case "Literal":
    case "SingleQuoted":
    case "AnsiCQuoted":
      return ` text=${str(node.text)} value=${str(node.value)}`;
    case "Glob":
      return ` kind=${str(node.kind)} text=${str(node.text)} value=${str(node.value)} parts=${count(node.parts)}`;
    case "DoubleQuoted":
    case "LocaleString":
      return ` text=${str(node.text)} parts=${node.parts.length}`;
    case "SimpleExpansion":
      return ` text=${str(node.text)}`;
    case "ParameterExpansion":
      return (
        ` text=${str(node.text)} parameter=${str(node.parameter)} parameterPos=${at(node.parameterPos)}` +
        ` parameterEnd=${at(node.parameterEnd)} prefix=${node.prefix ? str(node.prefix) : "none"}` +
        ` index=${flag(node.index)} operation=${flag(node.operation)}`
      );
    case "Default":
    case "Remove":
    case "Replace":
    case "Transform":
    case "Names":
    case "Unknown":
      return ` operatorEnd=${at(node.operatorEnd)} operator=${str(node.operator)}`;
    case "Slice":
      return ` operatorEnd=${at(node.operatorEnd)} operator=${str(node.operator)} length=${flag(node.length)}`;
    case "CaseModification":
      return ` operatorEnd=${at(node.operatorEnd)} operator=${str(node.operator)} operand=${flag(node.operand)}`;
    case "CommandExpansion":
    case "ArithmeticCommandExpansion":
      return ` text=${str(node.text)} script=${flag(node.script)}`;
    case "ProcessSubstitution":
      return ` text=${str(node.text)} operator=${str(node.operator)} script=${flag(node.script)}`;
    case "ArithmeticExpansion":
      return ` text=${str(node.text)} expression=${flag(node.expression)}`;
    case "ExtendedGlob":
      return ` text=${str(node.text)} operator=${str(node.operator)} pattern=${str(node.pattern)} parts=${count(node.parts)}`;
    case "BraceExpansion":
      return ` text=${str(node.text)} parts=${count(node.parts)}`;
    case "ArithmeticBinary":
      return ` operator=${str(node.operator)}`;
    case "ArithmeticUnary":
      return ` operator=${str(node.operator)} prefix=${flag(node.prefix)}`;
    case "ArithmeticWord":
      return ` value=${str(node.value)} parts=${count(node.parts)}`;
    case "Assignment": {
      const text = node.text;
      return ` text=${str(text)} name=${str(node.name)} append=${flag(node.append)} index=${flag(node.index)}`;
    }
    case "ArrayValue":
      return ` elements=${node.elements.length}`;
    default:
      return "";
  }
};

const MAX_LINES = 200000;

/** The canonical dump of `script`, or `ERROR <message>` when unbash throws. */
export const dump = script => {
  const lines = [];
  try {
    const root = parse(script);
    const visit = (node, depth, source, at) => {
      if (lines.length > MAX_LINES) throw new Error("dump too large");
      const indent = " ".repeat(depth);
      if (node.type === "Script") {
        if (node.source !== undefined) {
          source = node.source;
          at = converter(source);
        }
        const errors = node.errors ?? [];
        lines.push(
          `${indent}Script ${at(node.pos)} ${at(node.end)} commands=${node.commands.length}` +
            ` shebang=${node.shebang === undefined ? "none" : str(node.shebang)}` +
            ` source=${node.source === undefined ? "none" : str(node.source)} errors=${errors.length}`
        );
        for (const error of errors) lines.push(`${indent} !error ${at(error.pos)} ${str(error.message)}`);
      } else {
        lines.push(`${indent}${node.type} ${at(node.pos)} ${at(node.end)}${fields(node, at)}`);
        if (typeof node.text === "string" && node.text !== source.slice(node.pos, node.end)) {
          lines.push(`${indent} !text-is-not-the-source-span`);
        }
      }
      forEachChild(node, child => visit(child, depth + 1, source, at));
    };
    visit(root, 0, script, converter(script));
  } catch (error) {
    return `ERROR ${error instanceof Error ? error.message : String(error)}\n`;
  }
  return `${lines.join("\n")}\n`;
};

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: node tools/layers/shell/oracle.mjs FILE.json");
    process.exit(2);
  }
  const scripts = JSON.parse(readFileSync(file, "utf8"));
  let out = "";
  scripts.forEach((script, index) => {
    out += `=== ${index}\n${dump(normalize(script))}`;
  });
  process.stdout.write(out);
}
