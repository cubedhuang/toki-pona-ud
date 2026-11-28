/**
 * Parse segmented sentences and write them as CoNLL-U.
 *
 * Usage: node pipeline/2_parse.ts IN_FILE OUT_DIR
 *
 * Reads a JSONL file from 1_segment.py and writes, in OUT_DIR:
 * - <name>.conllu: the top parse of every sentence that parses, with comments
 *   sent_id, text, source, license and parse_margin (the score of the top parse
 *   minus the next one's; absent when there's only one parse).
 * - <name>.unparsed.jsonl: the sentences that don't, with the reason: "syntax",
 *   "incomplete" (the sentence ends early) or "ambiguous" (too many readings).
 *
 * Needs the parser built (pnpm build).
 */

import fs from "node:fs";
import path from "node:path";

import {
	AmbiguityError,
	formatCoNLLU,
	parse,
	toUD,
} from "../parser/dist/index.js";
import { sentId } from "../eval/corpus.ts";

interface Message {
	id: string;
	license?: string;
	sentences: { text: string; tokens: string[] }[];
}

function main() {
	const [input, outDir] = process.argv.slice(2);
	if (!input || !outDir) {
		console.error("Usage: node pipeline/2_parse.ts IN_FILE OUT_DIR");
		process.exit(1);
	}
	fs.mkdirSync(outDir, { recursive: true });
	const name = path.basename(input, ".jsonl");
	const conllu = fs.openSync(path.join(outDir, `${name}.conllu`), "w");
	const unparsed = fs.openSync(
		path.join(outDir, `${name}.unparsed.jsonl`),
		"w",
	);

	const counts = { parsed: 0, syntax: 0, incomplete: 0, ambiguous: 0 };
	for (const line of fs.readFileSync(input, "utf8").split("\n")) {
		if (!line) continue;
		const message = JSON.parse(line) as Message;
		message.sentences.forEach((sentence, index) => {
			const id = sentId(message.id, index);
			let reason: keyof typeof counts | undefined;
			let results: ReturnType<typeof parse> = [];
			try {
				results = parse(sentence.tokens, sentence.text);
				if (results.length === 0) reason = "incomplete";
			} catch (e) {
				reason = e instanceof AmbiguityError ? "ambiguous" : "syntax";
			}
			if (reason) {
				counts[reason]++;
				fs.writeSync(
					unparsed,
					JSON.stringify({ sent_id: id, reason, ...sentence }) + "\n",
				);
				return;
			}

			counts.parsed++;
			const [best, next] = results;
			const comments: Record<string, string> = {
				sent_id: id,
				text: sentence.text,
				source: `poki:${message.id}`,
			};
			if (message.license) comments.license = message.license;
			if (next) {
				comments.parse_margin = (best!.score - next.score).toFixed(2);
			}
			const tokens = toUD(best!.tree, sentence.tokens, sentence.text);
			fs.writeSync(conllu, formatCoNLLU(tokens, comments));
		});
	}
	console.log(counts);
}

main();
