/**
 * The corpus as the evaluation sees it: segmented sentences with their ids,
 * the parser's output for them, and the gold and sampled sets.
 */

import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
const SEGMENTED = path.join(ROOT, "data/poki/segmented/poki.jsonl");
const PARSED = path.join(ROOT, "data/poki/parsed/poki.conllu");
const UNPARSED = path.join(ROOT, "data/poki/parsed/poki.unparsed.jsonl");
export const GOLD = path.join(ROOT, "eval/gold/dev.conllu");
export const SAMPLE = path.join(ROOT, "eval/sample.json");
export const REVIEWS = path.join(ROOT, "eval/reviews");

export interface CorpusSentence {
	id: string;
	/** The poki Lapo paragraph, like 2021/02/sowejoki.md#1. */
	source: string;
	text: string;
	tokens: string[];
}

/** 2021/02/sowejoki.md#1, sentence 3 -> 2021-02-sowejoki-p1-s3 */
export function sentId(source: string, index: number): string {
	const [file, paragraph] = source.split("#");
	const name = file!.replace(/\.md$/, "").replaceAll("/", "-");
	return `${name}-p${paragraph}-s${index + 1}`;
}

export function loadCorpus(): CorpusSentence[] {
	const sentences: CorpusSentence[] = [];
	for (const line of fs.readFileSync(SEGMENTED, "utf8").split("\n")) {
		if (!line) continue;
		const message = JSON.parse(line) as {
			id: string;
			sentences: { text: string; tokens: string[] }[];
		};
		message.sentences.forEach((s, i) => {
			sentences.push({
				id: sentId(message.id, i),
				source: message.id,
				text: s.text,
				tokens: s.tokens,
			});
		});
	}
	return sentences;
}

/** CoNLL-U blocks by sent_id. */
export function readCoNLLU(file: string): Map<string, string> {
	const blocks = new Map<string, string>();
	if (!fs.existsSync(file)) return blocks;
	for (const block of fs.readFileSync(file, "utf8").split(/\n\s*\n/)) {
		const id = /^# sent_id = (.+)$/m.exec(block)?.[1];
		if (id) blocks.set(id, block.trim() + "\n");
	}
	return blocks;
}

export function loadParsed(): Map<string, string> {
	return readCoNLLU(PARSED);
}

/** Why each sentence that doesn't parse fails, by sent_id. */
export function loadUnparsed(): Map<string, string> {
	const reasons = new Map<string, string>();
	if (!fs.existsSync(UNPARSED)) return reasons;
	for (const line of fs.readFileSync(UNPARSED, "utf8").split("\n")) {
		if (!line) continue;
		const { sent_id, reason } = JSON.parse(line) as {
			sent_id: string;
			reason: string;
		};
		reasons.set(sent_id, reason);
	}
	return reasons;
}

/** The ids of sentences whose text hasn't come up before, in order. */
export function distinctTexts(
	ids: string[],
	textOf: (id: string) => string,
): string[] {
	const seen = new Set<string>();
	return ids.filter((id) => {
		const key = textOf(id).toLowerCase().replace(/\s+/g, " ");
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/**
 * Whether a word occurs five or more times in a row (ike ike ike ike ike),
 * whatever the case or the punctuation between. The uniform sample leaves
 * these sentences out: scores are per token, so one long run can outweigh all
 * the other sentences of a round.
 */
export function repeatsWord({ tokens }: CorpusSentence): boolean {
	let last = "";
	let run = 0;
	for (const token of tokens) {
		if (!/[\p{L}\p{N}]/u.test(token)) continue;
		const word = token.toLowerCase();
		run = word === last ? run + 1 : 1;
		last = word;
		if (run >= 5) return true;
	}
	return false;
}

/** A uniform random draw from the corpus, for per-token accuracy. */
export interface Round {
	seed: number;
	created: string;
	/** sent_ids, leaving out the gold items and every earlier round. */
	ids: string[];
}

export interface Sample {
	seed: number;
	per: number;
	created: string;
	/** sent_ids by construction. */
	picks: Record<string, string[]>;
	/** Uniform draws, in the order drawn. */
	rounds: Round[];
}

export function loadSample(): Sample | undefined {
	if (!fs.existsSync(SAMPLE)) return undefined;
	const { random, ...sample } = JSON.parse(fs.readFileSync(SAMPLE, "utf8"));
	// The first sample had one uniform draw, as `random`.
	sample.rounds ??= random
		? [{ seed: sample.seed, created: sample.created, ids: random }]
		: [];
	return sample as Sample;
}

/** The sent_ids of every round of the uniform sample. */
export function uniformIds(sample: Sample | undefined): string[] {
	return sample?.rounds.flatMap((r) => r.ids) ?? [];
}
