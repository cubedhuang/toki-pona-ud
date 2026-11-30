import type { Lexer } from "nearley";

import type { Fold } from "./types.js";
import { lexicon, NUMBER_VALUES, withClass } from "./wordClasses.js";

export const tokenTypes = [
	"word_particle",
	"word_content",
	"word_preposition",
	"word_preverb",
	"word_number",
	"word_modifier_only", // names
	"word_unmarked_subject", // mi, sina
] as const;

export type TokenType = (typeof tokenTypes)[number];

export interface Token {
	type: TokenType;
	/** The form the grammar matches, which is lowercased where capitals are only spelling. */
	value: string;
	/**
	 * The word as written. Not called `text`, which nearley would match
	 * literals against instead of `value`.
	 */
	written: string;
	/** Index of the token in the input. */
	position: number;
	/** Character offset of the token in the input text, if the text was given. */
	offset?: number;
	/** Set for a particle in quotation marks, as in nimi „pi“: a word mentioned. */
	quoted?: true;
	/** The other words this token stands for, if it stands for several. */
	fold?: Fold;
	/**
	 * Set when no word follows directly, or only "a": the token is followed by
	 * punctuation or ends the sentence, as the greeting in "toki, ale o!".
	 */
	pause?: true;
	/**
	 * Set when sentence punctuation (, . : ! and the like) follows, as after
	 * mi sona in "mi sona, ilo nanpa o". Brackets and quotes don't count.
	 */
	punctuated?: true;
}

/**
 * What the parser reads: text, which is split into tokens, or tokens, of
 * which only words are parsed. Skipped tokens, like punctuation, still count
 * toward `position`. Each bracket and quotation mark should be a token of its
 * own, as `tokenize` makes them: `).` is `)` and `.`.
 */
export type Input = string | readonly string[];

/** What the lexer is fed. */
export interface LexInput {
	tokens: readonly string[];
	/** The text the tokens come from, which tells where the spaces are. */
	text?: string | undefined;
	/** Positions of words to leave out of the parse, like those in brackets. */
	skip?: ReadonlySet<number> | undefined;
}

export const particles = new Set([
	"li",
	"e",
	"pi",
	"la",
	"en",
	"o",
	"anu",
	"a",
]);
export const prepositions = withClass("PREPOSITION");
export const preverbs = withClass("PRE-VERB");
export const numbers = new Set(Object.keys(NUMBER_VALUES));
export const unmarkedSubjects = new Set(["mi", "sina"]);

/** Brackets, whose contents can be parsed apart from the sentence. */
export const BRACKETS: Record<string, string> = { "(": ")", "[": "]" };

/** Opening quotation marks and their closing ones. */
export const QUOTE_PAIRS: Record<string, string> = {
	"“": "”",
	"‘": "’",
	"„": "“",
	"‚": "‘",
	"«": "»",
	"‹": "›",
	"「": "」",
	"『": "』",
	"｢": "｣",
	'"': '"',
	"'": "'",
};

/** Opening punctuation and the closing punctuation it pairs with. */
export const PAIRS: Record<string, string> = {
	...BRACKETS,
	"{": "}",
	...QUOTE_PAIRS,
};

const QUOTE_MARKS = new Set([
	...Object.keys(QUOTE_PAIRS),
	...Object.values(QUOTE_PAIRS),
]);

const tokenTypeSet = new Set<string>(tokenTypes);

function classify(word: string): TokenType {
	if (particles.has(word)) return "word_particle";
	if (prepositions.has(word)) return "word_preposition";
	if (preverbs.has(word)) return "word_preverb";
	if (numbers.has(word) || IS_NUMBER.test(word)) return "word_number";
	if (word[0] !== word[0]!.toLowerCase()) return "word_modifier_only";
	if (unmarkedSubjects.has(word)) return "word_unmarked_subject";
	return "word_content";
}

// Latin letters, possibly joined by hyphens or apostrophes (toki-pona, Pije's).
const WORD = String.raw`\p{Script=Latin}+(?:['’-]\p{Script=Latin}+)*`;
// Digits, possibly with a decimal point or separators (7.7, 2,3,4).
const NUMBER = String.raw`\p{N}+(?:[.,]\p{N}+)*`;
const IS_WORD = new RegExp(`^${WORD}$`, "u");
const IS_NUMBER = new RegExp(`^${NUMBER}$`, "u");
// Each bracket and quotation mark.
const ENCLOSING = [...new Set([...Object.keys(PAIRS), ...Object.values(PAIRS)])]
	.map((mark) => mark.replace(/[\]\[(){}]/, "\\$&"))
	.join("");
// Words, numbers, other letters (other scripts), brackets and quotes, then runs
// of anything else (... ?!).
const TOKENS = new RegExp(
	`${WORD}|${NUMBER}|\\p{L}+|[${ENCLOSING}]|[^\\s\\p{L}\\p{N}${ENCLOSING}]+`,
	"gu",
);

export function tokenize(text: string): string[] {
	return text.match(TOKENS) ?? [];
}

export function isWord(token: string): boolean {
	return IS_WORD.test(token);
}

/** Whether `word` starts with a digit. */
export function isDigits(word: string): boolean {
	return /^\p{N}/u.test(word);
}

/** Whether `word` is a number word or digits. */
export function isNumber(word: string): boolean {
	const lower = word.toLowerCase();
	return numbers.has(lower) || IS_NUMBER.test(lower);
}

/**
 * Whether the parser reads this token: a word, or digits, which stand where a
 * number word could (e 1 e 2, nanpa 9, li 4509462252).
 */
export function isParsed(token: string): boolean {
	return IS_WORD.test(token) || IS_NUMBER.test(token);
}

/** Where each token starts in `text`, or -1 if it can't be found. */
function offsetsIn(tokens: readonly string[], text: string): number[] {
	let cursor = 0;
	return tokens.map((token) => {
		const offset = token ? text.indexOf(token, cursor) : -1;
		if (offset !== -1) cursor = offset + token.length;
		return offset;
	});
}

/**
 * Whether `word` is a Toki Pona word written in capitals for emphasis (ona li
 * LILI!, JAN KUNTULI), not a name or acronym (CERN). After nanpa or #,
 * capitals made of A, M, L, T and W are a numeral in nasin nanpa pona, even
 * where they spell a word: nanpa LA "105". A single letter is a letter's name
 * (kalama A, sitelen O), except emphasis after a shouted word: mi tawa WAWA A!
 */
function shouted(word: string, numeral: boolean, after: boolean): boolean {
	return (
		(word.length > 1 || (word === "A" && after)) &&
		word === word.toUpperCase() &&
		word !== word.toLowerCase() &&
		word.toLowerCase() in lexicon &&
		!(numeral && /^[AMLTW]+$/.test(word))
	);
}

/**
 * Capitals mark names, except on the first word of a sentence and in
 * sentences written in all caps, where they are only spelling.
 */
function lex({ tokens, text, skip = new Set() }: LexInput): Token[] {
	const offsets = text === undefined ? undefined : offsetsIn(tokens, text);
	const written = tokens.flatMap((word, position) =>
		isParsed(word) && !skip.has(position)
			? [
					{
						written: word,
						position,
						...(offsets &&
							offsets[position] !== -1 && {
								offset: offsets[position]!,
							}),
					},
				]
			: [],
	);
	const allCaps =
		written.length > 1 &&
		written.every((word) => word.written === word.written.toUpperCase());
	const tokensOut = written.map((word, i): Token => {
		const before = word.position - 1;
		const value =
			i === 0 ||
			allCaps ||
			shouted(
				word.written,
				written[i - 1]?.written.toLowerCase() === "nanpa" ||
					(!skip.has(before) && tokens[before] === "#") ||
					(text !== undefined &&
						word.offset !== undefined &&
						text[word.offset - 1] === "#"),
				i > 0 &&
					written[i - 1]!.written.length > 1 &&
					shouted(written[i - 1]!.written, false, false),
			)
				? word.written.toLowerCase()
				: word.written;
		const next = written[i + 1];
		const pause =
			!next ||
			next.position !== word.position + 1 ||
			next.written.toLowerCase() === "a";
		let punctuated = false;
		for (
			let p = word.position + 1;
			p < (next?.position ?? tokens.length);
			p++
		) {
			if (!skip.has(p) && /[,;:.!?…–—]/u.test(tokens[p]!))
				punctuated = true;
		}
		// A particle alone in quotation marks (nimi „pi“) is a word being
		// mentioned, not grammar. Its value no longer matches the particle.
		// The marks must touch the word: 'sitelen' anu 'kalama' has no quoted anu.
		const quoted =
			text !== undefined &&
			word.offset !== undefined &&
			particles.has(value.toLowerCase()) &&
			QUOTE_MARKS.has(text[word.offset - 1] ?? "") &&
			QUOTE_MARKS.has(text[word.offset + word.written.length] ?? "");
		return {
			...word,
			type: quoted ? "word_content" : classify(value),
			value: quoted ? `“${value}”` : value,
			...(quoted && { quoted: true as const }),
			...(pause && { pause: true as const }),
			...(punctuated && { punctuated: true as const }),
		};
	});
	// Each fold turns several words into one token that stands for them.
	const folds = [
		(t: Token[]) => foldAlternatives(t, text),
		foldQuestions,
		foldRepeats,
		foldNames,
	];
	return folds.reduce((t, fold) => fold(t), tokensOut);
}

/**
 * `first` standing for `rest` too, with what follows it taken from the last
 * of them. Unlike X alone, mi/sina and mi ala mi are ordinary subjects that
 * need li.
 */
function fold(kind: Fold["kind"], first: Token, rest: Token[]): Token {
	const { pause: _, punctuated: __, ...token } = first;
	const last = rest.at(-1)!;
	return {
		...token,
		type:
			first.type === "word_unmarked_subject"
				? "word_content"
				: first.type,
		fold: {
			kind,
			words: [
				...(first.fold?.words ?? []),
				...rest.map((t) => ({ text: t.written, position: t.position })),
			],
		},
		...(last.pause && { pause: true as const }),
		...(last.punctuated && { punctuated: true as const }),
	};
}

/** Folds runs of adjacent tokens that `joins` joins into one for the first. */
function foldRuns(
	tokens: Token[],
	kind: Fold["kind"],
	joins: (a: Token, b: Token) => boolean,
): Token[] {
	const folded: Token[] = [];
	for (let i = 0; i < tokens.length; i++) {
		let j = i;
		while (j + 1 < tokens.length && joins(tokens[j]!, tokens[j + 1]!)) j++;
		folded.push(
			j === i
				? tokens[i]!
				: fold(kind, tokens[i]!, tokens.slice(i + 1, j + 1)),
		);
		i = j;
	}
	return folded;
}

/**
 * Folds a run of "a" (a a a) into one token for the first, since together
 * they are one interjection, like laughter. A comma between them (a, a)
 * keeps them apart.
 */
function foldRepeats(tokens: Token[]): Token[] {
	return foldRuns(
		tokens,
		"repeats",
		(a, b) =>
			a.value === "a" && b.value === "a" && b.position === a.position + 1,
	);
}

/** Folds the words of a name (jan Ke Tami) into one token for the first. */
function foldNames(tokens: Token[]): Token[] {
	const name = (t: Token) => t.type === "word_modifier_only" && !t.fold;
	return foldRuns(
		tokens,
		"name",
		(a, b) => name(a) && name(b) && b.position === a.position + 1,
	);
}

/**
 * Folds "X/Y/Z" alternatives (wile/alasa/awen, Anku/Soson) into one token for
 * X, which behaves like X alone.
 *
 * Words only count as alternatives if a lone slash separates them and they are all names or all not.
 */
function foldAlternatives(tokens: Token[], text: string | undefined): Token[] {
	// Tokens alone don't tell whether the slash had spaces around it.
	if (text === undefined) return tokens;

	// What directly follows a word, up to the next word.
	const after = (a: Token, b: Token | undefined) =>
		a.offset === undefined
			? ""
			: text.slice(a.offset + a.written.length, b?.offset);

	const joinable = (a: Token, b: Token) =>
		![a, b].some(
			(t) => t.type === "word_particle" || IS_NUMBER.test(t.value),
		) &&
		(a.type === "word_modifier_only") ===
			(b.type === "word_modifier_only") &&
		after(a, b) === "/";

	const folded: Token[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const x = tokens[i]!;
		let j = i;
		while (j + 1 < tokens.length && joinable(tokens[j]!, tokens[j + 1]!)) {
			j++;
		}
		// Not slashes around a sound, as in kalama /ti/.
		if (j === i || after(tokens[j]!, tokens[j + 1]).startsWith("/")) {
			folded.push(x);
			continue;
		}
		folded.push(fold("alternatives", x, tokens.slice(i + 1, j + 1)));
		i = j;
	}
	return folded;
}

/**
 * Folds each "X ala X" question into one token for X.
 */
function foldQuestions(tokens: Token[]): Token[] {
	const folded: Token[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const [x, ala, repeat] = [tokens[i]!, tokens[i + 1], tokens[i + 2]];
		if (
			x.type !== "word_particle" &&
			x.value !== "ala" &&
			ala?.value === "ala" &&
			ala.position === x.position + 1 &&
			repeat?.value.toLowerCase() === x.value.toLowerCase() &&
			repeat.position === x.position + 2
		) {
			folded.push(fold("question", x, [ala, repeat]));
			i += 2;
		} else {
			folded.push(x);
		}
	}
	return folded;
}

export class TokiPonaLexer implements Lexer {
	private tokens: Token[] = [];
	private index = 0;

	// nearley passes along whatever is fed to the parser, which can be tokens.
	reset(input: string | LexInput) {
		this.tokens = lex(
			typeof input === "string"
				? { tokens: tokenize(input), text: input }
				: input,
		);
		this.index = 0;
	}

	next(): Token | undefined {
		return this.tokens[this.index++];
	}

	save() {
		return {};
	}

	formatError(token: Token) {
		const where =
			token.offset === undefined
				? `token ${token.position}`
				: `index ${token.offset}`;
		return `'${token.written}' at ${where}`;
	}

	has(tokenType: string) {
		return tokenTypeSet.has(tokenType);
	}
}
