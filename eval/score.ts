/**
 * Score versions of the parser against the development gold items or against
 * the reviewed uniform sample.
 *
 * Usage: node eval/score.ts [--on dev|sample] [--round N] [--parser DIST_INDEX]...
 *        [--verbose]
 *
 * Parses each sentence from its corpus tokens with the parser at DIST_INDEX
 * (default: this checkout's parser/dist/index.js, so build it first), and
 * prints UPOS accuracy, UAS and LAS over all tokens and over words
 * (punctuation left out), and how many sentences match exactly. A sentence
 * that doesn't parse counts every token as wrong. With --verbose, it lists the
 * tokens each wrong sentence gets wrong.
 *
 * --on dev (the default) scores against eval/gold/dev.conllu. These items were
 * checked during development, so the scores show which decisions a version
 * implements, not how accurate it is.
 *
 * --on sample scores against the trees approved in the reviews of the uniform
 * sample (eval/sample.json, `rounds`), with 95% intervals from resampling
 * whole sentences. Sentences reviewed as "should parse" have no tree, so they
 * only count towards how many sentences each version parses; "ill-formed"
 * ones are left out. Given two parsers, it also prints the difference between
 * them, second minus first, with its interval: the two are scored on the same
 * sentences, so the difference is narrower than either score's interval.
 * It scores every round together, or only round N with --round N. A round is
 * held out only from the parser as it was when the round was drawn.
 *
 * To score an older version, build it in a worktree and point --parser there:
 *
 *     git worktree add ../old c9736e3 && (cd ../old && pnpm install && cd parser && pnpm build)
 *     node eval/score.ts --on sample --parser ../old/parser/dist/index.js --parser parser/dist/index.js
 */

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import {
	GOLD,
	loadCorpus,
	loadSample,
	readCoNLLU,
	REVIEWS,
	ROOT,
	type CorpusSentence,
} from "./corpus.ts";

interface Parser {
	parse(tokens: string[], text: string): { tree: unknown }[];
	/** Takes the parse, or its tree in versions before parentheticals were parsed with it. */
	toUD(parsed: unknown, tokens: string[], text: string): unknown[];
	formatCoNLLU(tokens: unknown[], comments: Record<string, string>): string;
}

interface Review {
	verdict?: string;
	tree?: string;
}

type Row = string[];

const { values } = parseArgs({
	options: {
		on: { type: "string", default: "dev" },
		parser: { type: "string", multiple: true },
		verbose: { type: "boolean", default: false },
		round: { type: "string" },
	},
});
if (values.on !== "dev" && values.on !== "sample") {
	console.error("--on is dev or sample");
	process.exit(1);
}
const parserPaths = values.parser?.length
	? values.parser
	: [path.join(ROOT, "parser/dist/index.js")];

const rows = (block: string): Row[] =>
	block
		.split("\n")
		.filter((l) => /^\d+\t/.test(l))
		.map((l) => l.split("\t"));

function parseRows(
	parser: Parser,
	{ tokens, text }: CorpusSentence,
): Row[] | undefined {
	try {
		const [best] = parser.parse(tokens, text);
		if (!best) return undefined;
		const parsed = "parentheticals" in best ? best : best.tree;
		const ud = parser.toUD(parsed, tokens, text);
		return rows(parser.formatCoNLLU(ud, {}));
	} catch {
		return undefined;
	}
}

/** What's wrong with a tree's shape: its root, or a cycle. */
function treeProblems(tree: Row[]): string[] {
	const problems: string[] = [];
	const head = new Map(tree.map((r) => [Number(r[0]), Number(r[6])]));
	const roots = tree.filter((r) => r[6] === "0");
	if (roots.length !== 1) problems.push(`${roots.length} roots`);
	for (const r of tree) {
		if (r[6] === "0" && r[7] !== "root") {
			problems.push(`${r[1]} (${r[0]}) has head 0 but is ${r[7]}`);
		}
		if (r[6] !== "0" && r[7] === "root") {
			problems.push(`${r[1]} (${r[0]}) is root but has head ${r[6]}`);
		}
	}
	for (const start of head.keys()) {
		const seen = new Set<number>();
		let at: number | undefined = start;
		while (at && !seen.has(at)) {
			seen.add(at);
			at = head.get(at);
		}
		if (at) {
			problems.push(`a cycle through ${tree[at - 1]![1]} (${at})`);
			break;
		}
	}
	return problems;
}

// What there is to score against.
const corpus = new Map(loadCorpus().map((s) => [s.id, s]));
/** The gold tree of each sentence scored, by sent_id. */
const gold = new Map<string, Row[]>();
/** Sentences that should parse but have no tree. */
const shouldParse: string[] = [];

if (values.on === "dev") {
	for (const [id, block] of readCoNLLU(GOLD)) gold.set(id, rows(block));
	console.log(`${gold.size} development gold items\n`);
} else {
	const rounds = loadSample()?.rounds ?? [];
	if (rounds.length === 0) {
		console.error("No uniform sample; draw one with eval/sample.ts.");
		process.exit(1);
	}
	const which = values.round === undefined ? undefined : Number(values.round);
	if (which !== undefined && !rounds[which - 1]) {
		console.error(`--round is 1 to ${rounds.length}`);
		process.exit(1);
	}
	const drawn = which ? rounds[which - 1]!.ids : rounds.flatMap((r) => r.ids);
	console.log(
		which || rounds.length === 1
			? `Round ${which ?? 1}`
			: `Rounds 1 to ${rounds.length}`,
	);
	const counts = { unreviewed: 0, illFormed: 0, noTree: [] as string[] };
	const problems: string[] = [];
	for (const id of drawn) {
		const file = path.join(REVIEWS, `${id}.json`);
		const review: Review = fs.existsSync(file)
			? JSON.parse(fs.readFileSync(file, "utf8"))
			: {};
		if (!review.verdict) counts.unreviewed++;
		else if (review.verdict === "should-parse") shouldParse.push(id);
		else if (review.verdict === "correct" || review.verdict === "errors") {
			if (review.tree) {
				gold.set(id, rows(review.tree));
				for (const p of treeProblems(rows(review.tree))) {
					problems.push(`  ${id}: ${p}`);
				}
			} else counts.noTree.push(id);
		} else counts.illFormed++;
	}
	console.log(
		`${drawn.length} sentences drawn: ${gold.size} with a reviewed tree, ` +
			`${shouldParse.length} should parse, ${counts.illFormed} left out, ` +
			`${counts.unreviewed} not reviewed`,
	);
	if (counts.noTree.length) {
		console.log(
			`${counts.noTree.length} reviewed before trees were saved; ` +
				`open and save them again: ${counts.noTree.join(", ")}`,
		);
	}
	if (problems.length) {
		console.log(
			`Reviewed trees that aren't well-formed:\n${problems.join("\n")}`,
		);
	}
	console.log();
}
if (gold.size === 0) {
	console.log("Nothing to score yet.");
	process.exit(0);
}

// Per-sentence counts, so that intervals can resample sentences.
interface Counts {
	tokens: number;
	words: number;
	upos: number;
	uas: number;
	las: number;
	wordUas: number;
	wordLas: number;
}
const zero = (): Counts => ({
	tokens: 0,
	words: 0,
	upos: 0,
	uas: 0,
	las: 0,
	wordUas: 0,
	wordLas: 0,
});

interface Scored {
	name: string;
	/** In the order of `gold`. */
	sentences: Counts[];
	exact: number;
	unparsed: number;
	/** Of the well-formed sentences, how many parse. */
	parses: number;
	wrong: string[];
}

async function score(parserPath: string): Promise<Scored> {
	const parser = (await import(path.resolve(parserPath))) as Parser;
	const result: Scored = {
		name: path.relative(process.cwd(), parserPath) || parserPath,
		sentences: [],
		exact: 0,
		unparsed: 0,
		parses: 0,
		wrong: [],
	};
	for (const [id, expected] of gold) {
		const counts = zero();
		result.sentences.push(counts);
		counts.tokens = expected.length;
		counts.words = expected.filter((r) => r[3] !== "PUNCT").length;
		const sentence = corpus.get(id);
		const got = sentence && parseRows(parser, sentence);
		if (got) result.parses++;
		if (
			!got ||
			got.map((r) => r[1]).join(" ") !==
				expected.map((r) => r[1]).join(" ")
		) {
			result.unparsed++;
			result.wrong.push(`${id}: doesn't parse`);
			continue;
		}
		const errors: string[] = [];
		expected.forEach((e, i) => {
			const g = got[i]!;
			const head = e[6] === g[6];
			const las = head && e[7] === g[7];
			const word = e[3] !== "PUNCT";
			if (e[3] === g[3]) counts.upos++;
			if (head) counts.uas++;
			if (las) counts.las++;
			if (word && head) counts.wordUas++;
			if (word && las) counts.wordLas++;
			if (e[3] !== g[3] || !las) {
				errors.push(
					`  ${e[1]}: ${g[3]} ${g[7]} -> ${g[6]}, gold ${e[3]} ${e[7]} -> ${e[6]}`,
				);
			}
		});
		if (errors.length === 0) result.exact++;
		else result.wrong.push(`${id}\n${errors.join("\n")}`);
	}
	for (const id of shouldParse) {
		const sentence = corpus.get(id);
		if (sentence && parseRows(parser, sentence)) result.parses++;
	}
	return result;
}

type Measure = { name: string; of: (c: Counts) => [number, number] };
const measures: Measure[] = [
	{ name: "UPOS", of: (c) => [c.upos, c.tokens] },
	{ name: "UAS", of: (c) => [c.uas, c.tokens] },
	{ name: "LAS", of: (c) => [c.las, c.tokens] },
	{ name: "word UAS", of: (c) => [c.wordUas, c.words] },
	{ name: "word LAS", of: (c) => [c.wordLas, c.words] },
];

function rate(sentences: Counts[], m: Measure, picks?: number[]) {
	let right = 0;
	let of = 0;
	for (const i of picks ?? sentences.keys()) {
		const [r, n] = m.of(sentences[i]!);
		right += r;
		of += n;
	}
	return of ? right / of : NaN;
}

// mulberry32, seeded, so the intervals are the same each run.
function random(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Resamplings of the sentences, the same for every parser. */
const resamples: number[][] = [];
if (values.on === "sample") {
	const next = random(1);
	for (let b = 0; b < 2000; b++) {
		resamples.push(
			Array.from({ length: gold.size }, () =>
				Math.floor(next() * gold.size),
			),
		);
	}
}

/** The 2.5th and 97.5th percentiles of `f` over the resamplings. */
function interval(f: (picks: number[]) => number): [number, number] {
	const sorted = resamples.map(f).sort((a, b) => a - b);
	return [
		sorted[Math.floor(0.025 * sorted.length)]!,
		sorted[Math.ceil(0.975 * sorted.length) - 1]!,
	];
}

const percent = (x: number) => `${(100 * x).toFixed(1)}%`;
const points = (x: number) =>
	`${x >= 0 ? "+" : "−"}${Math.abs(100 * x).toFixed(1)}`;

const scored: Scored[] = [];
for (const p of parserPaths) scored.push(await score(p));
const wellFormed = gold.size + shouldParse.length;

for (const s of scored) {
	console.log(s.name);
	console.log(
		`  ${gold.size} sentences: ${s.exact} exact, ${s.unparsed} not parsed`,
	);
	if (values.on === "sample") {
		console.log(
			`  Parses ${s.parses} of ${wellFormed} well-formed sentences`,
		);
	}
	for (const m of measures) {
		const value = percent(rate(s.sentences, m));
		if (!resamples.length) {
			console.log(`  ${m.name.padEnd(9)} ${value}`);
			continue;
		}
		const [lo, hi] = interval((picks) => rate(s.sentences, m, picks));
		console.log(
			`  ${m.name.padEnd(9)} ${value.padStart(6)}  (${percent(lo)}–${percent(hi)})`,
		);
	}
	if (values.verbose && s.wrong.length) {
		console.log("\n" + s.wrong.join("\n"));
	}
	console.log();
}

if (scored.length === 2 && resamples.length) {
	const [a, b] = scored as [Scored, Scored];
	console.log(`${b.name} minus ${a.name}`);
	for (const m of measures) {
		const diff = (picks?: number[]) =>
			rate(b.sentences, m, picks) - rate(a.sentences, m, picks);
		const [lo, hi] = interval(diff);
		console.log(
			`  ${m.name.padEnd(9)} ${points(diff()).padStart(6)}  (${points(lo)} to ${points(hi)}) points`,
		);
	}
}
