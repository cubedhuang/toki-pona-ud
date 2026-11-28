/** What a reviewer recorded about one parse. */
export interface Review {
	sent_id: string;
	/** The construction it was reviewed as a case of. */
	construction?: string;
	verdict?: Verdict;
	/**
	 * When the top parse is wrong but a lower one is right, its rank (2 is the
	 * second parse).
	 */
	correctParse?: number;
	/** Corrections to the top parse, by token id. */
	tokens: Record<number, TokenCorrection>;
	note: string;
	reviewed?: string;
}

export interface TokenCorrection {
	head?: number;
	deprel?: string;
	upos?: string;
	note?: string;
}

export type Verdict =
	"correct" | "errors" | "should-parse" | "ill-formed" | "not-construction";

export function emptyReview(sent_id: string): Review {
	return { sent_id, tokens: {}, note: "" };
}
