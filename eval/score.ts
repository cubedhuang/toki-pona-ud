/**
 * Score a version of the parser against the development gold items.
 *
 * Usage: node eval/score.ts [--parser DIST_INDEX] [--verbose]
 *
 * Parses each gold sentence from its corpus tokens with the parser at
 * DIST_INDEX (default: this checkout's parser/dist/index.js, so build it
 * first), and prints UPOS accuracy, UAS and LAS over all tokens and over words
 * (punctuation left out), and how many sentences match exactly. A sentence
 * that doesn't parse counts every token as wrong. With --verbose, it lists the
 * tokens each wrong sentence gets wrong.
 *
 * To score an older version, build it in a worktree and point --parser there:
 *
 *     git worktree add ../old c9736e3 && (cd ../old && pnpm install && cd parser && pnpm build)
 *     node eval/score.ts --parser ../old/parser/dist/index.js
 */

import path from "node:path";
import { parseArgs } from "node:util";

import { GOLD, loadCorpus, readCoNLLU, ROOT } from "./corpus.ts";

interface Parser {
	parse(tokens: string[], text: string): { tree: unknown }[];
	toUD(tree: unknown, tokens: string[], text: string): unknown[];
	formatCoNLLU(tokens: unknown[], comments: Record<string, string>): string;
}

type Row = string[];

const { values } = parseArgs({
	options: {
		parser: {
			type: "string",
			default: path.join(ROOT, "parser/dist/index.js"),
		},
		verbose: { type: "boolean", default: false },
	},
});
const parser = (await import(path.resolve(values.parser))) as Parser;

const rows = (block: string): Row[] =>
	block
		.split("\n")
		.filter((l) => /^\d+\t/.test(l))
		.map((l) => l.split("\t"));

function parseRows(tokens: string[], text: string): Row[] | undefined {
	try {
		const [best] = parser.parse(tokens, text);
		if (!best) return undefined;
		const ud = parser.toUD(best.tree, tokens, text);
		return rows(parser.formatCoNLLU(ud, {}));
	} catch {
		return undefined;
	}
}

const corpus = new Map(loadCorpus().map((s) => [s.id, s]));
const total = { tokens: 0, words: 0 };
const right = { upos: 0, uas: 0, las: 0, wordUas: 0, wordLas: 0 };
let exact = 0;
let unparsed = 0;
const gold = readCoNLLU(GOLD);
const wrong: string[] = [];

for (const [id, block] of gold) {
	const expected = rows(block);
	const sentence = corpus.get(id);
	const got = sentence && parseRows(sentence.tokens, sentence.text);
	total.tokens += expected.length;
	total.words += expected.filter((r) => r[3] !== "PUNCT").length;
	if (
		!got ||
		got.map((r) => r[1]).join(" ") !== expected.map((r) => r[1]).join(" ")
	) {
		unparsed++;
		wrong.push(`${id}: doesn't parse`);
		continue;
	}
	const errors: string[] = [];
	expected.forEach((e, i) => {
		const g = got[i]!;
		const head = e[6] === g[6];
		const las = head && e[7] === g[7];
		const word = e[3] !== "PUNCT";
		if (e[3] === g[3]) right.upos++;
		if (head) right.uas++;
		if (las) right.las++;
		if (word && head) right.wordUas++;
		if (word && las) right.wordLas++;
		if (e[3] !== g[3] || !las) {
			errors.push(
				`  ${e[1]}: ${g[3]} ${g[7]} -> ${g[6]}, gold ${e[3]} ${e[7]} -> ${e[6]}`,
			);
		}
	});
	if (errors.length === 0) exact++;
	else wrong.push(`${id}\n${errors.join("\n")}`);
}

const percent = (n: number, of: number) => `${((100 * n) / of).toFixed(1)}%`;
console.log(
	`${gold.size} sentences: ${exact} exact, ${unparsed} not parsed\n` +
		`All tokens: UPOS ${percent(right.upos, total.tokens)}, ` +
		`UAS ${percent(right.uas, total.tokens)}, LAS ${percent(right.las, total.tokens)}\n` +
		`Words: UAS ${percent(right.wordUas, total.words)}, LAS ${percent(right.wordLas, total.words)}`,
);
if (values.verbose && wrong.length) console.log("\n" + wrong.join("\n"));
