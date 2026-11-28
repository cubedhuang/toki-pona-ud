/**
 * Draw the evaluation sample: a few attested sentences of each construction,
 * at random, leaving out those in the development gold set.
 *
 * Usage: node eval/sample.ts --seed N [--per 3]
 *
 * Writes eval/sample.json. Draw it once the parser and converter are frozen,
 * and keep the seed, so the evaluation is held out and can be redrawn.
 * Sentences that don't parse are drawn too: they count as failures.
 */

import fs from "node:fs";
import { parseArgs } from "node:util";

import { classify, constructions } from "./constructions.ts";
import {
	distinctTexts,
	GOLD,
	loadCorpus,
	readCoNLLU,
	SAMPLE,
	type Sample,
} from "./corpus.ts";

const { values } = parseArgs({
	options: {
		seed: { type: "string" },
		per: { type: "string", default: "3" },
		force: { type: "boolean", default: false },
	},
});
if (values.seed === undefined) {
	console.error("Usage: node eval/sample.ts --seed N [--per 3] [--force]");
	process.exit(1);
}
if (fs.existsSync(SAMPLE) && !values.force) {
	console.error(`${SAMPLE} exists; pass --force to draw a new sample.`);
	process.exit(1);
}
const seed = Number(values.seed);
const per = Number(values.per);

// mulberry32: small, seeded and the same everywhere.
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

const gold = new Set(readCoNLLU(GOLD).keys());
const corpus = loadCorpus();
const texts = new Map(corpus.map((s) => [s.id, s.text]));
const candidates = new Map<string, string[]>();
for (const sentence of corpus) {
	if (gold.has(sentence.id)) continue;
	for (const id of classify(sentence)) {
		candidates.set(id, [...(candidates.get(id) ?? []), sentence.id]);
	}
}

const next = random(seed);
const picked = new Set<string>();
const picks: Record<string, string[]> = {};
for (const c of constructions) {
	// A sentence repeated in the corpus (a refrain) is one candidate.
	const pool = distinctTexts(candidates.get(c.id) ?? [], (id) =>
		texts.get(id)!,
	);
	// Fisher–Yates, then prefer sentences no other construction took.
	for (let i = pool.length - 1; i > 0; i--) {
		const j = Math.floor(next() * (i + 1));
		[pool[i], pool[j]] = [pool[j]!, pool[i]!];
	}
	const fresh = pool.filter((id) => !picked.has(id));
	const chosen = [...fresh, ...pool.filter((id) => picked.has(id))].slice(
		0,
		per,
	);
	chosen.forEach((id) => picked.add(id));
	picks[c.id] = chosen;
}

const sample: Sample = { seed, per, created: new Date().toISOString(), picks };
fs.writeFileSync(SAMPLE, JSON.stringify(sample, null, "\t") + "\n");
console.log(`Wrote ${picked.size} sentences to ${SAMPLE}`);
