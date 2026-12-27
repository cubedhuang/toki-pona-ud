/**
 * Draw the evaluation sample: a few attested sentences of each construction,
 * at random, and a uniform random sample of the corpus, both leaving out the
 * development gold set.
 *
 * Usage: node eval/sample.ts --seed N [--per 3] [--random 100]
 *        node eval/sample.ts --round --seed N [--random 100]
 *
 * The construction sample shows which constructions the parser handles; it
 * can't give accuracy over the corpus, since rare constructions get as many
 * sentences as common ones. The uniform sample does (`eval/score.ts --on
 * sample`). The two can share sentences, which are then reviewed once.
 *
 * Writes eval/sample.json. Draw it once the parser and converter are frozen,
 * and keep the seed, so the evaluation is held out and can be redrawn.
 * Sentences that don't parse are drawn too: they count as failures.
 *
 * With --round, adds another uniform draw to an existing sample and leaves
 * the construction sample as it is. A round leaves out every earlier round
 * and their repeated texts, so all the rounds together are one uniform
 * sample. Each round is held out from the parser as it was when the round was
 * drawn, so score it before changing the parser for it.
 */

import fs from "node:fs";
import { parseArgs } from "node:util";

import { classify, constructions } from "./constructions.ts";
import {
	distinctTexts,
	GOLD,
	loadCorpus,
	loadSample,
	readCoNLLU,
	repeatsWord,
	SAMPLE,
	type Sample,
	uniformIds,
} from "./corpus.ts";

const { values } = parseArgs({
	options: {
		seed: { type: "string" },
		per: { type: "string", default: "3" },
		random: { type: "string", default: "100" },
		force: { type: "boolean", default: false },
		round: { type: "boolean", default: false },
	},
});
if (values.seed === undefined) {
	console.error(
		"Usage: node eval/sample.ts [--round] --seed N [--per 3] [--random 100] [--force]",
	);
	process.exit(1);
}
const earlier = values.round ? loadSample() : undefined;
if (values.round && !earlier) {
	console.error(
		`${SAMPLE} doesn't exist; draw the first sample without --round.`,
	);
	process.exit(1);
}
if (earlier?.rounds.some((r) => r.seed === Number(values.seed))) {
	console.error(`A round with seed ${values.seed} was drawn already.`);
	process.exit(1);
}
if (!values.round && fs.existsSync(SAMPLE) && !values.force) {
	console.error(`${SAMPLE} exists; pass --force to draw a new sample.`);
	process.exit(1);
}
const seed = Number(values.seed);
const per = Number(values.per);
const size = Number(values.random);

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

/** A few sentences of each construction. */
function drawPicks(): Record<string, string[]> {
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
	return picks;
}

/**
 * A uniform draw of `size` sentences, leaving out the gold items, the
 * sentences in `drawn`, any sentence with the same text as one of them, and
 * sentences that repeat a word five or more times in a row.
 */
function drawUniform(drawn: string[]): string[] {
	// Its own stream, so it doesn't change with --per.
	const next = random(seed ^ 0x5bd1e995);
	const taken = new Set(drawn.map((id) => texts.get(id)));
	const pool = distinctTexts(
		corpus
			.filter(
				(s) => !gold.has(s.id) && !taken.has(s.text) && !repeatsWord(s),
			)
			.map((s) => s.id),
		(id) => texts.get(id)!,
	);
	for (let i = 0; i < Math.min(size, pool.length); i++) {
		const j = i + Math.floor(next() * (pool.length - i));
		[pool[i], pool[j]] = [pool[j]!, pool[i]!];
	}
	return pool.slice(0, size);
}

const created = new Date().toISOString();
if (earlier) {
	const ids = drawUniform(uniformIds(earlier));
	earlier.rounds.push({ seed, created, ids });
	fs.writeFileSync(SAMPLE, JSON.stringify(earlier, null, "\t") + "\n");
	console.log(
		`Wrote round ${earlier.rounds.length}, ${ids.length} sentences at random, to ${SAMPLE}`,
	);
} else {
	const picks = drawPicks();
	const picked = new Set(Object.values(picks).flat());
	const ids = drawUniform([]);
	const sample: Sample = {
		seed,
		per,
		created,
		picks,
		rounds: [{ seed, created, ids }],
	};
	fs.writeFileSync(SAMPLE, JSON.stringify(sample, null, "\t") + "\n");
	const all = new Set([...picked, ...ids]);
	console.log(
		`Wrote ${picked.size} sentences by construction and ${ids.length} ` +
			`at random (${all.size} in all) to ${SAMPLE}`,
	);
}
