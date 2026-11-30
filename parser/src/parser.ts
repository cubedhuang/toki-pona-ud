import nearley from "nearley";

import grammar from "./grammar.js";
import { tokenize, type Input, TokiPonaLexer } from "./lex.js";
import {
	parentheticals,
	segmentsOf,
	standsAlone,
	wordsInside,
	type Parenthetical,
} from "./parenthetical.js";
import { scoreTree } from "./score.js";
import type { Tree } from "./types.js";

export type { Parenthetical, Segment } from "./parenthetical.js";

export interface Result {
	tree: Tree;
	/** The parse's score; higher is likelier. */
	score: number;
	/**
	 * The parentheticals the tree leaves out, with their own parses, which
	 * `toUD` attaches.
	 */
	parentheticals: Parenthetical[];
}

/**
 * Parses a sentence, given as text or tokens, into every possible tree, most
 * likely first. Word positions are token indices, as from `tokenize`. Throws
 * on a syntax error; returns `[]` if the sentence ends early.
 *
 * Words in brackets are left out of the tree and parsed separately, unless
 * the sentence only parses with them, as in "kama jo (e) moku". With tokens,
 * `text`, if given, tells where the spaces are, which decides whether a slash
 * joins alternatives (wile/alasa).
 */
export function parse(input: Input, text?: string): Result[] {
	// Text is split into tokens first, so it's parsed the same way.
	if (typeof input === "string") return parse(tokenize(input), input);
	return parseWithout(input, text, new Set());
}

/** `parse`, leaving out the tokens at the positions in `skip`. */
function parseWithout(
	tokens: readonly string[],
	text: string | undefined,
	skip: ReadonlySet<number>,
): Result[] {
	const spans = parentheticals(tokens, skip);
	const inside = wordsInside(tokens, spans);
	const analyze = (spans: [number, number][]) =>
		spans.map(([open, close]) => ({
			open,
			close,
			segments: segmentsOf(tokens, open, close, (positions) => {
				const keep = new Set(positions);
				const others = new Set(
					tokens.flatMap((_, p) => (keep.has(p) ? [] : [p])),
				);
				try {
					return parseWithout(tokens, text, others)[0];
				} catch {
					return undefined;
				}
			}),
		}));
	// Parentheticals with no words in them are left out of any parse.
	const wordless = () =>
		analyze(spans.filter(([a, b]) => !wordsInside(tokens, [[a, b]]).size));
	const leaving = (
		results: Omit<Result, "parentheticals">[],
		p: Parenthetical[],
	) => results.map((r) => ({ ...r, parentheticals: p }));

	const all = () => parseAll(tokens, text, skip);
	if (inside.size === 0) return leaving(all(), wordless());
	const masked = tryParse(tokens, text, new Set([...skip, ...inside]));
	if (masked.length === 0) return leaving(all(), wordless());
	const analyzed = analyze(spans);
	if (analyzed.every((p) => p.segments.every(standsAlone))) {
		return leaving(masked, analyzed);
	}
	const whole = tryParse(tokens, text, skip);
	return whole.length
		? leaving(whole, wordless())
		: leaving(masked, analyzed);
}

function tryParse(
	tokens: readonly string[],
	text?: string,
	skip?: ReadonlySet<number>,
): Omit<Result, "parentheticals">[] {
	try {
		return parseAll(tokens, text, skip);
	} catch {
		return [];
	}
}

const compiled = nearley.Grammar.fromCompiled(grammar);

function parseAll(
	tokens: readonly string[],
	text?: string,
	skip?: ReadonlySet<number>,
): Omit<Result, "parentheticals">[] {
	const lexer = new BudgetedLexer();
	const parser = new nearley.Parser(compiled, { lexer });
	lexer.parser = parser;
	try {
		// The lexer takes tokens, though nearley's types only allow strings.
		parser.feed({ tokens, text, skip } as unknown as string);
	} catch (e) {
		if (lexer.exceeded) throw new AmbiguityError();
		throw e;
	}
	return (parser.results as Tree[])
		.map((tree) => ({ tree, score: scoreTree(tree) }))
		.sort((a, b) => b.score - a.score);
}

export class AmbiguityError extends Error {
	constructor() {
		super("Too many possible parses");
		this.name = "AmbiguityError";
	}
}

// nearley keeps every reading apart, so a sentence whose readings multiply
// with each phrase fills the chart exponentially. In poki Lapo, no sentence of up
// to 30 words needs more than about 3,700 states in a column.
const MAX_STATES = 50_000;

class BudgetedLexer extends TokiPonaLexer {
	parser?: nearley.Parser;
	exceeded = false;

	override next() {
		// nearley asks for the next token once the current column is done.
		const parser = this.parser as
			(nearley.Parser & { table: { states: unknown[] }[] }) | undefined;
		if (
			parser &&
			parser.table[parser.current]!.states.length > MAX_STATES
		) {
			this.exceeded = true;
			throw new AmbiguityError();
		}
		return super.next();
	}
}
