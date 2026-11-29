import type { UDToken } from "ilo-nasin";

import { parseBlock } from "./conllu.ts";

/** What a reviewer recorded about one parse. */
export interface Review {
	sent_id: string;
	/** The construction it was reviewed as a case of. */
	construction?: string;
	verdict?: Verdict;
	/**
	 * Before corrections could start from a lower parse: the rank of the parse
	 * the review approved as it was (2 is the second). Now replaced by
	 * corrections when the review is opened.
	 */
	correctParse?: number;
	/** Corrections to the top parse, by token id. */
	tokens: Record<number, TokenCorrection>;
	note: string;
	reviewed?: string;
	/**
	 * The tree the verdict approves, as CoNLL-U: the top parse with the
	 * corrections. Saved with each review so
	 * that any parser version can be scored against it.
	 */
	tree?: string;
}

export interface TokenCorrection {
	head?: number;
	deprel?: string;
	upos?: string;
	note?: string;
}

export type Verdict =
	"correct" | "errors" | "should-parse" | "ill-formed" | "not-construction";

/** The `c` parameter of a review opened from the uniform sample. */
export const RANDOM = "random";

export function emptyReview(sent_id: string): Review {
	return { sent_id, tokens: {}, note: "" };
}

/**
 * The review with its corrections worked out again against `top`, the
 * parser's current top parse, from the tree the review approved. So a change
 * to the parser doesn't change that tree, even when the review is saved again.
 * Token notes are kept.
 */
export function rebase(review: Review, top: UDToken[]): Review {
	if (!review.tree) return review;
	const tree = parseBlock(review.tree).tokens;
	if (top.length === 0 || tree.length !== top.length) return review;
	return { ...correctionsTo(tree, top, review), correctParse: undefined };
}

/**
 * The review with corrections that turn `top` into `tree`, keeping its token
 * notes; unchanged if the two don't line up.
 */
export function correctionsTo(
	tree: UDToken[],
	top: UDToken[],
	review: Review,
): Review {
	if (top.length === 0 || tree.length !== top.length) return review;
	const tokens: Record<number, TokenCorrection> = {};
	for (const t of top) {
		const approved = tree[t.id - 1]!;
		const c: TokenCorrection = {};
		if (approved.head !== t.head) c.head = approved.head;
		if (approved.deprel !== t.deprel) c.deprel = approved.deprel;
		if (approved.upos !== t.upos) c.upos = approved.upos;
		const note = review.tokens[t.id]?.note;
		if (note) c.note = note;
		if (Object.keys(c).length) tokens[t.id] = c;
	}
	return { ...review, tokens };
}
