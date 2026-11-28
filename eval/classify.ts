/**
 * Count the sentences of each construction and how many of them parse.
 *
 * Usage: node eval/classify.ts
 *
 * Needs data/poki/parsed from pipeline/2_parse.ts.
 */

import { classify, constructions } from "./constructions.ts";
import { loadCorpus, loadParsed } from "./corpus.ts";

const parsed = loadParsed();
const counts = new Map<string, { total: number; parsed: number }>();
for (const sentence of loadCorpus()) {
	for (const id of classify(sentence)) {
		const c = counts.get(id) ?? { total: 0, parsed: 0 };
		c.total++;
		if (parsed.has(sentence.id)) c.parsed++;
		counts.set(id, c);
	}
}

console.log("| Construction | Sentences | Parsed |");
console.log("|---|---:|---:|");
for (const c of constructions) {
	const { total, parsed } = counts.get(c.id) ?? { total: 0, parsed: 0 };
	const share = total ? ((100 * parsed) / total).toFixed(1) : "–";
	console.log(`| ${c.id} | ${total} | ${share}% |`);
}
