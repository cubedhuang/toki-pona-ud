import type { UDToken } from "ilo-nasin";

export interface Block {
	comments: Record<string, string>;
	tokens: UDToken[];
}

function fields(value: string): Record<string, string> {
	if (value === "_") return {};
	return Object.fromEntries(
		value.split("|").map((pair) => {
			const i = pair.indexOf("=");
			return [pair.slice(0, i), pair.slice(i + 1)];
		}),
	);
}

/** One sentence of CoNLL-U, without multiword tokens or empty nodes. */
export function parseBlock(block: string): Block {
	const comments: Record<string, string> = {};
	const tokens: UDToken[] = [];
	for (const line of block.split("\n")) {
		const comment = /^# (\S+) = (.*)$/.exec(line);
		if (comment) {
			comments[comment[1]!] = comment[2]!;
			continue;
		}
		const cols = line.split("\t");
		if (cols.length !== 10 || !/^\d+$/.test(cols[0]!)) continue;
		tokens.push({
			id: Number(cols[0]),
			form: cols[1]!,
			lemma: cols[2]!,
			upos: cols[3]!,
			xpos: cols[4]!,
			feats: fields(cols[5]!),
			head: Number(cols[6]),
			deprel: cols[7]!,
			misc: fields(cols[9]!),
		});
	}
	return { comments, tokens };
}

/** Tokens whose head, relation or UPOS differ, by id. */
export function differences(gold: UDToken[], parsed: UDToken[]): number[] {
	return gold.flatMap((g, i) => {
		const p = parsed[i];
		return !p ||
			p.head !== g.head ||
			p.deprel !== g.deprel ||
			p.upos !== g.upos
			? [g.id]
			: [];
	});
}
