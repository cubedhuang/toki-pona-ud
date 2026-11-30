// Parentheticals: bracketed spans that are parsed apart from the sentence.

import { BRACKETS, isParsed, isWord, prepositions } from "./lex.js";
import type { Result } from "./parser.js";
import { lexicon } from "./wordClasses.js";

/** One alternative of a parenthetical, between slashes. */
export interface Segment {
	/** Its positions, punctuation included. */
	positions: number[];
	/** The positions holding words, digits or other letters. */
	content: number[];
	/** Whether it is a name or foreign text rather than Toki Pona. */
	foreign: boolean;
	/** The best parse of it as a sentence of its own, if it has one. */
	parse?: Result;
	/**
	 * If it starts with a preposition, the best parse of what follows it,
	 * which is the preposition's object: (lon tenpo pini).
	 */
	object?: { preposition: number; parse?: Result };
}

export interface Parenthetical {
	/** Positions of the brackets. */
	open: number;
	close: number;
	segments: Segment[];
}

/**
 * The outermost bracketed spans of `tokens`, leaving out the positions in
 * `skip`, as the indices of their opening and closing tokens. Only balanced
 * pairs count, and only when words are left outside them: a sentence wholly
 * in brackets has no parenthetical.
 */
export function parentheticals(
	tokens: readonly string[],
	skip: ReadonlySet<number>,
): [number, number][] {
	const spans: [number, number][] = [];
	const open: { closer: string; at: number }[] = [];
	tokens.forEach((token, i) => {
		if (isWord(token) || skip.has(i)) return;
		// A token can hold several marks, like ")." or ".)".
		for (const char of token) {
			if (char in BRACKETS) {
				open.push({ closer: BRACKETS[char]!, at: i });
			} else if (char === open.at(-1)?.closer) {
				const { at } = open.pop()!;
				if (open.length === 0 && at < i) spans.push([at, i]);
			}
		}
	});
	// In "(ilo li pakala) a!", a is emphasis on the bracketed sentence, which
	// is the sentence itself.
	const outside = tokens.some(
		(token, i) =>
			isWord(token) &&
			!skip.has(i) &&
			!spans.some(([a, b]) => a < i && i < b) &&
			token.toLowerCase() !== "a",
	);
	return outside ? spans : [];
}

/** The positions of words the parser reads inside `spans`. */
export function wordsInside(
	tokens: readonly string[],
	spans: [number, number][],
): Set<number> {
	const inside = new Set<number>();
	for (const [open, close] of spans) {
		for (let p = open + 1; p < close; p++) {
			if (isParsed(tokens[p]!)) inside.add(p);
		}
	}
	return inside;
}

/**
 * The segments between `open` and `close`, split at slashes: alternatives
 * like (wile/alasa/awen) are analyzed one by one. `parse` gives the best
 * parse of the words at some positions, if they parse.
 */
export function segmentsOf(
	tokens: readonly string[],
	open: number,
	close: number,
	parse: (positions: number[]) => Result | undefined,
): Segment[] {
	const split: number[][] = [[]];
	for (let p = open + 1; p < close; p++) {
		if (/^\/+$/.test(tokens[p]!)) split.push([]);
		else split.at(-1)!.push(p);
	}
	return split.map((positions) => {
		const content = positions.filter((p) =>
			/^[\p{L}\p{N}]/u.test(tokens[p]!),
		);
		const foreign = content.length > 0 && isForeign(tokens[content[0]!]!);
		const segment: Segment = { positions, content, foreign };
		if (content.length === 0 || foreign) return segment;
		const whole = parse(positions);
		if (whole) segment.parse = whole;
		const [preposition, ...rest] = content;
		if (
			rest.length > 0 &&
			prepositions.has(tokens[preposition!]!.toLowerCase())
		) {
			const object = parse(positions.filter((p) => p > preposition!));
			segment.object = {
				preposition: preposition!,
				...(object && { parse: object }),
			};
		}
		return segment;
	});
}

/** Whether a segment can stand in the parse of the sentence without it. */
export function standsAlone(segment: Segment): boolean {
	return segment.content.length === 0 || segment.foreign || !!segment.parse;
}

/**
 * Whether text starting with `first` is a name or foreign text in its own
 * spelling, like (Ganges) or (Alan Turing), rather than Toki Pona: it starts
 * with another script or a capitalized word that isn't Toki Pona.
 */
function isForeign(first: string): boolean {
	return (
		!isParsed(first) ||
		(first !== first.toLowerCase() && !(first.toLowerCase() in lexicon))
	);
}
