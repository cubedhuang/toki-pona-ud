// The evaluation data, loaded once per server and kept up to date with the
// files on disk where they change while reviewing.

import fs from "node:fs";
import path from "node:path";

import {
	classify,
	constructions,
	type Construction,
} from "../../../../eval/constructions.ts";
import {
	GOLD,
	loadCorpus,
	loadSample,
	readCoNLLU,
	uniformIds,
	REVIEWS,
	type CorpusSentence,
} from "../../../../eval/corpus.ts";
import type { Review } from "../review.ts";

interface Index {
	sentences: Map<string, CorpusSentence>;
	byConstruction: Map<string, string[]>;
	constructionsOf: Map<string, string[]>;
}

let index: Index | undefined;

export function corpusIndex(): Index {
	if (index) return index;
	const sentences = new Map<string, CorpusSentence>();
	const byConstruction = new Map<string, string[]>();
	const constructionsOf = new Map<string, string[]>();
	for (const sentence of loadCorpus()) {
		sentences.set(sentence.id, sentence);
		const ids = classify(sentence);
		constructionsOf.set(sentence.id, ids);
		for (const id of ids) {
			byConstruction.set(id, [
				...(byConstruction.get(id) ?? []),
				sentence.id,
			]);
		}
	}
	index = { sentences, byConstruction, constructionsOf };
	return index;
}

export function construction(id: string): Construction | undefined {
	return constructions.find((c) => c.id === id);
}

export { constructions };

/** Development gold items, as CoNLL-U blocks by sent_id. */
export function goldBlocks(): Map<string, string> {
	return readCoNLLU(GOLD);
}

export function sample() {
	return loadSample();
}

export { uniformIds };

/** Whether the sentence is in the evaluation sample, by construction or at random. */
export function inSample(sentId: string): boolean {
	const s = loadSample();
	if (!s) return false;
	return (
		uniformIds(s).includes(sentId) ||
		Object.values(s.picks).some((ids) => ids.includes(sentId))
	);
}

function reviewFile(sentId: string) {
	// Ids come from file names, so they can have any letter (żurek) or
	// brackets (laso-(laos)), but not a path.
	if (!sentId || /[/\\\0]/.test(sentId) || sentId.startsWith(".")) {
		throw new Error(`Bad sent_id: ${sentId}`);
	}
	return path.join(REVIEWS, `${sentId}.json`);
}

export function readReview(sentId: string): Review | undefined {
	const file = reviewFile(sentId);
	if (!fs.existsSync(file)) return undefined;
	return JSON.parse(fs.readFileSync(file, "utf8")) as Review;
}

export function writeReview(review: Review) {
	fs.mkdirSync(REVIEWS, { recursive: true });
	fs.writeFileSync(
		reviewFile(review.sent_id),
		JSON.stringify(review, null, "\t") + "\n",
	);
}

export function allReviews(): Map<string, Review> {
	const reviews = new Map<string, Review>();
	if (!fs.existsSync(REVIEWS)) return reviews;
	for (const name of fs.readdirSync(REVIEWS)) {
		if (!name.endsWith(".json")) continue;
		const review = JSON.parse(
			fs.readFileSync(path.join(REVIEWS, name), "utf8"),
		) as Review;
		reviews.set(review.sent_id, review);
	}
	return reviews;
}

/** Adds or replaces a development gold item. */
export function writeGold(sentId: string, block: string) {
	const blocks = goldBlocks();
	blocks.set(sentId, block.trim() + "\n");
	fs.mkdirSync(path.dirname(GOLD), { recursive: true });
	writeBlocks(blocks);
}

function writeBlocks(blocks: Map<string, string>) {
	fs.writeFileSync(
		GOLD,
		[...blocks.values()].map((block) => block + "\n").join(""),
	);
}

export function removeGold(sentId: string) {
	const blocks = goldBlocks();
	if (!blocks.delete(sentId)) return;
	writeBlocks(blocks);
}
