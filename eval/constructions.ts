/**
 * The constructions the test suite covers, each with a test that finds
 * sentences containing it from their tokens alone. The tests never look at a
 * parse, so that a sentence the parser gets wrong still lands in the right
 * group and the error shows up when the group is reviewed.
 *
 * The tests are deliberately simple patterns over words: they find candidates
 * for review, and a candidate that turns out not to contain the construction
 * is noted as such when reviewed.
 */

import { lexicon } from "../parser/dist/wordClasses.js";

export interface Sentence {
	text: string;
	tokens: string[];
}

interface Word {
	/** Lowercased. */
	text: string;
	/** As written. */
	raw: string;
	/** Index in the sentence's tokens. */
	index: number;
}

export interface Construction {
	id: string;
	group: string;
	label: string;
	/** Example, constructed. */
	example: string;
	/** The section of docs/decisions.md that decides how it's annotated. */
	decision?: string;
	test: (s: Analysis) => boolean;
}

const PARTICLES = new Set(["li", "e", "pi", "la", "en", "anu", "o"]);
const PREPOSITIONS = new Set(["lon", "tawa", "tan", "kepeken", "sama"]);
const PREVERBS = new Set(
	Object.keys(lexicon).filter((w) => lexicon[w]!.includes("PRE-VERB")),
);
const NUMBERS = new Set(["wan", "tu", "luka", "mute", "ale", "ali"]);
const PRONOUNS = new Set(["mi", "sina", "ona"]);
const STARTERS = new Set(["taso", "kin", "n"]);
const WORD =
	/^(?:\p{Script=Latin}+(?:['’-]\p{Script=Latin}+)*|\p{N}+(?:[.,]\p{N}+)*)$/u;

const isContent = (w: string | undefined) =>
	w !== undefined && !PARTICLES.has(w);
const firstClass = (w: string) => lexicon[w]?.[0];
const hasVerbSense = (w: string) => lexicon[w]?.includes("VERB") ?? false;
const capitalized = (w: Word) => /^\p{Lu}/u.test(w.raw);

/** A sentence's words, with helpers for the tests. */
export class Analysis {
	readonly sentence: Sentence;
	readonly words: Word[];
	readonly w: string[];

	constructor(sentence: Sentence) {
		this.sentence = sentence;
		this.words = sentence.tokens.flatMap((raw, index) =>
			WORD.test(raw) ? [{ text: raw.toLowerCase(), raw, index }] : [],
		);
		this.w = this.words.map((w) => w.text);
	}

	has(word: string) {
		return this.w.includes(word);
	}

	count(word: string) {
		return this.w.filter((w) => w === word).length;
	}

	/** Whether punctuation or the end of the sentence follows word `k`. */
	pauseAfter(k: number) {
		const word = this.words[k]!;
		const next = this.words[k + 1];
		return !next || next.index !== word.index + 1;
	}

	/** The words before the first la, past sentence starters. */
	laPhrase(): string[] | undefined {
		const k = this.w.indexOf("la");
		if (k <= 0) return undefined;
		let start = 0;
		while (start < k && STARTERS.has(this.w[start]!)) start++;
		return this.w.slice(start, k);
	}

	/** Whether the sentence is only a, like a a a! */
	get onlyA() {
		return this.w.length > 0 && this.w.every((w) => w === "a");
	}

	/** Whether the sentence is in all caps, so capitals don't mark names. */
	get allCaps() {
		return (
			this.words.length > 1 &&
			this.words.every((w) => w.raw === w.raw.toUpperCase())
		);
	}

	/** The token ranges of bracketed parentheticals, with words outside them. */
	parentheticals(): Word[][] {
		const spans: Word[][] = [];
		let depth = 0;
		let current: Word[] = [];
		let outside = false;
		const tokens = this.sentence.tokens;
		tokens.forEach((token, index) => {
			if (WORD.test(token)) {
				if (depth > 0)
					current.push(this.words.find((w) => w.index === index)!);
				else outside = true;
				return;
			}
			for (const char of token) {
				if (char === "(" || char === "[") depth++;
				if ((char === ")" || char === "]") && depth > 0) {
					depth--;
					if (depth === 0) {
						spans.push(current);
						current = [];
					}
				}
			}
		});
		return outside ? spans.filter((s) => s.length > 0) : [];
	}
}

function laKind(
	s: Analysis,
): "noun" | "adjective" | "preposition" | "clause" | undefined {
	const phrase = s.laPhrase();
	if (!phrase || phrase.length === 0) return undefined;
	if (
		phrase.some((w) => w === "li" || w === "e" || w === "o") ||
		(PRONOUNS.has(phrase[0]!) && phrase[0] !== "ona" && phrase.length > 1)
	) {
		return "clause";
	}
	if (PREPOSITIONS.has(phrase[0]!) && phrase.length > 1) return "preposition";
	if (
		!PRONOUNS.has(phrase[0]!) &&
		phrase[0] !== "ni" &&
		firstClass(phrase[0]!) === "ADJECTIVE"
	) {
		return "adjective";
	}
	return "noun";
}

/** Positions of o that aren't sentence-initial. */
function oPositions(s: Analysis) {
	return s.w.flatMap((w, k) => (w === "o" && k > 0 ? [k] : []));
}

export const constructions: Construction[] = [
	// Phrases
	{
		id: "pi-single",
		group: "Phrases",
		label: "One pi group",
		example: "tomo pi telo nasa",
		decision: "pi is PART mark",
		test: (s) => s.count("pi") === 1,
	},
	{
		id: "pi-multiple",
		group: "Phrases",
		label: "Two or more pi in one phrase",
		example: "nimi pi poka pi nimi pali",
		decision: "Repeated pi: nested by default",
		test: (s) => {
			let last = -1;
			for (const [k, w] of s.w.entries()) {
				if (w === "pi") {
					if (
						last >= 0 &&
						!s.w.slice(last + 1, k).some((x) => PARTICLES.has(x))
					) {
						return true;
					}
					last = k;
				} else if (PARTICLES.has(w)) last = -1;
			}
			return false;
		},
	},
	{
		id: "possessor",
		group: "Phrases",
		label: "Pronoun possessor",
		example: "tomo mi li suli",
		decision: "Possessors are nmod",
		test: (s) =>
			s.w.some(
				(w, k) =>
					PRONOUNS.has(w) &&
					k > 0 &&
					isContent(s.w[k - 1]) &&
					!PREPOSITIONS.has(s.w[k - 1]!) &&
					(k === s.w.length - 1 ||
						PARTICLES.has(s.w[k + 1]!) ||
						s.pauseAfter(k)),
			),
	},
	{
		id: "name",
		group: "Phrases",
		label: "Name after a noun",
		example: "ilo Tani li pona",
		decision: "Names: the name is compound on the word before it",
		test: (s) =>
			!s.allCaps && s.words.some((w, k) => k > 0 && capitalized(w)),
	},
	{
		id: "name-multiword",
		group: "Phrases",
		label: "Name of several words",
		example: "jan Ke Tami li lon",
		decision: "Names: the name is compound on the word before it",
		test: (s) =>
			!s.allCaps &&
			s.words.some(
				(w, k) =>
					k > 1 && capitalized(w) && capitalized(s.words[k - 1]!),
			),
	},
	{
		id: "name-predicate",
		group: "Phrases",
		label: "Name after a predicate",
		example: "mi toki Inli",
		decision: "Names: the name is compound on the word before it",
		test: (s) =>
			!s.allCaps &&
			s.words.some(
				(w, k) =>
					k > 1 &&
					capitalized(w) &&
					!capitalized(s.words[k - 1]!) &&
					["li", "mi", "sina"].includes(s.w[k - 2]!) &&
					isContent(s.w[k - 1]),
			),
	},
	{
		id: "numeral",
		group: "Phrases",
		label: "Numeral of several words",
		example: "jan tu wan",
		decision: "Additive numerals: compound, first word as head",
		test: (s) =>
			s.w.some(
				(w, k) =>
					k > 0 &&
					NUMBERS.has(w) &&
					NUMBERS.has(s.w[k + 1] ?? "") &&
					[w, s.w[k + 1]!].some((x) =>
						["wan", "tu", "luka"].includes(x),
					),
			),
	},
	{
		id: "ordinal",
		group: "Phrases",
		label: "Ordinal with nanpa",
		example: "jan nanpa tu",
		decision: "Ordinals: nanpa is a NOUN head",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "nanpa" &&
					(NUMBERS.has(s.w[k + 1] ?? "") ||
						/^\p{N}/u.test(s.w[k + 1] ?? "")),
			),
	},
	{
		id: "digits",
		group: "Phrases",
		label: "Digits",
		example: "mi jo e kili 25",
		decision: "Numbers and quantifiers",
		test: (s) => s.w.some((w) => /^\p{N}/u.test(w)),
	},
	{
		id: "quantifier",
		group: "Phrases",
		label: "ale or mute as a modifier",
		example: "jan ale li lape",
		decision: "Numbers and quantifiers",
		test: (s) =>
			s.w.some(
				(w, k) =>
					["ale", "ali", "mute"].includes(w) &&
					k > 0 &&
					isContent(s.w[k - 1]) &&
					!NUMBERS.has(s.w[k - 1]!),
			),
	},
	{
		id: "pi-ale",
		group: "Phrases",
		label: "pi ale",
		example: "jan pi ale mute",
		decision: "Numbers and quantifiers",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "pi" && ["ale", "ali"].includes(s.w[k + 1] ?? ""),
			),
	},

	// Clauses
	{
		id: "subject-mi-sina",
		group: "Clauses",
		label: "mi or sina without li",
		example: "mi moku",
		decision: "Predicate markers",
		test: (s) =>
			["mi", "sina"].includes(s.w[0] ?? "") &&
			isContent(s.w[1]) &&
			s.w[1] !== "en",
	},
	{
		id: "li-predicate",
		group: "Clauses",
		label: "One li and no object",
		example: "ona li pona",
		decision: "Intransitive predicates: events are VERB, states are ADJ",
		test: (s) => s.count("li") === 1 && !s.has("e"),
	},
	{
		id: "object",
		group: "Clauses",
		label: "One object",
		example: "mi moku e kili",
		decision: "e, prepositions and vocative o are ADP case",
		test: (s) => s.count("e") === 1,
	},
	{
		id: "preposition-predicate",
		group: "Clauses",
		label: "Preposition as the predicate",
		example: "mi lon tomo",
		decision: "e, prepositions and vocative o are ADP case",
		test: (s) =>
			s.w.some(
				(w, k) =>
					PREPOSITIONS.has(w) &&
					(["li", "o"].includes(s.w[k - 1] ?? "") ||
						(k === 1 && ["mi", "sina"].includes(s.w[0]!))) &&
					isContent(s.w[k + 1]),
			),
	},
	{
		id: "modifier-predicate",
		group: "Clauses",
		label: "Modifier of a verb or adjective predicate",
		example: "mi pali pona",
		decision: "Modifiers",
		test: (s) =>
			s.w.some(
				(w, k) =>
					(s.w[k - 1] === "li" ||
						(k === 1 && ["mi", "sina"].includes(s.w[0]!))) &&
					!PREVERBS.has(w) &&
					!PREPOSITIONS.has(w) &&
					["VERB", "ADJECTIVE"].includes(firstClass(w) ?? "") &&
					!s.pauseAfter(k) &&
					isContent(s.w[k + 1]) &&
					!["ala", "a"].includes(s.w[k + 1]!) &&
					!PREPOSITIONS.has(s.w[k + 1]!) &&
					!PRONOUNS.has(s.w[k + 1]!),
			),
	},
	{
		id: "li-repeated",
		group: "Clauses",
		label: "Repeated li",
		example: "ona li moku li lape",
		decision: "Coordination",
		test: (s) => s.count("li") >= 2,
	},
	{
		id: "e-repeated",
		group: "Clauses",
		label: "Repeated e",
		example: "mi moku e kili e telo",
		decision: "Coordination",
		test: (s) => s.count("e") >= 2,
	},
	{
		id: "gapping",
		group: "Clauses",
		label: "Objects with their own preposition phrases",
		example: "mi pana e ni tawa sina e ijo tawa ona",
		decision: "Coordination",
		test: (s) => {
			const es = s.w.flatMap((w, k) => (w === "e" ? [k] : []));
			return es.some((a, i) => {
				const b = es[i + 1];
				return (
					b !== undefined &&
					s.w.slice(a + 2, b).some((w) => PREPOSITIONS.has(w)) &&
					s.w.slice(b + 2).some((w) => PREPOSITIONS.has(w))
				);
			});
		},
	},
	{
		id: "preposition",
		group: "Clauses",
		label: "Preposition phrase after the predicate",
		example: "mi lape lon tomo",
		decision: "Core arguments",
		test: (s) =>
			s.w.some(
				(w, k) =>
					PREPOSITIONS.has(w) &&
					k > 1 &&
					isContent(s.w[k - 1]) &&
					isContent(s.w[k + 1]) &&
					s.w
						.slice(0, k)
						.some(
							(x) =>
								x === "li" ||
								x === "e" ||
								x === "o" ||
								x === "mi" ||
								x === "sina",
						),
			),
	},
	{
		id: "preverb",
		group: "Clauses",
		label: "Preverb",
		example: "mi wile moku e kili",
		decision: "Preverbs are VERB with an xcomp",
		test: (s) =>
			s.w.some(
				(w, k) =>
					PREVERBS.has(w) &&
					["li", "mi", "sina", "o"].includes(s.w[k - 1] ?? "") &&
					isContent(s.w[k + 1]) &&
					s.w[k + 1] !== "ala",
			),
	},
	{
		id: "preverb-negated",
		group: "Clauses",
		label: "Preverb negated with ala",
		example: "mi ken ala toki",
		decision: "Preverbs are VERB with an xcomp",
		test: (s) =>
			s.w.some(
				(w, k) =>
					PREVERBS.has(w) &&
					["li", "mi", "sina", "o"].includes(s.w[k - 1] ?? "") &&
					s.w[k + 1] === "ala" &&
					isContent(s.w[k + 2]) &&
					s.w[k + 2] !== w,
			),
	},
	{
		id: "preverb-chain",
		group: "Clauses",
		label: "Two preverbs in a row",
		example: "mi wile kama sona",
		decision: "Preverbs are VERB with an xcomp",
		test: (s) =>
			s.w.some(
				(w, k) =>
					PREVERBS.has(w) &&
					["li", "mi", "sina", "o"].includes(s.w[k - 1] ?? "") &&
					PREVERBS.has(s.w[k + 1] ?? "") &&
					isContent(s.w[k + 2]),
			),
	},
	{
		id: "sona-manner",
		group: "Clauses",
		label: "sona before a word with no verb sense",
		example: "mi sona pona e nasin",
		decision: "Preverbs are VERB with an xcomp",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "sona" &&
					s.w[k + 2] === "e" &&
					isContent(s.w[k + 1]) &&
					s.w[k + 1] !== "ala" &&
					!hasVerbSense(s.w[k + 1]!),
			),
	},
	{
		id: "negation",
		group: "Clauses",
		label: "Negation with ala",
		example: "mi moku ala",
		decision: "Predicate markers",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "ala" &&
					k > 0 &&
					isContent(s.w[k - 1]) &&
					s.w[k + 1] !== s.w[k - 1],
			),
	},
	{
		id: "o-imperative",
		group: "Clauses",
		label: "Imperative o",
		example: "o moku",
		decision: "Predicate markers",
		test: (s) => {
			let k = 0;
			while (STARTERS.has(s.w[k] ?? "")) k++;
			return s.w[k] === "o" && !s.pauseAfter(k);
		},
	},
	{
		id: "o-optative",
		group: "Clauses",
		label: "Subject with o",
		example: "jan ale o kute",
		decision: "Predicate markers",
		test: (s) =>
			oPositions(s).some(
				(k) =>
					isContent(s.w[k - 1]) &&
					!s.pauseAfter(k) &&
					s.w[k + 1] !== "o",
			),
	},
	{
		id: "fragment",
		group: "Clauses",
		label: "Sentence that is only a phrase",
		example: "pona mute!",
		decision: "One-phrase sentences",
		test: (s) =>
			s.w.length > 0 &&
			!s.onlyA &&
			!s.w.some((w) => ["li", "e", "o", "la"].includes(w)) &&
			!(["mi", "sina"].includes(s.w[0]!) && s.w.length > 1),
	},

	// la
	{
		id: "la-noun",
		group: "la",
		label: "Noun phrase before la",
		example: "tenpo ni la mi moku",
		decision: "la phrases",
		test: (s) => laKind(s) === "noun",
	},
	{
		id: "la-adjective",
		group: "la",
		label: "Adjective before la",
		example: "pona la sina ken kama",
		decision: "la phrases",
		test: (s) => laKind(s) === "adjective",
	},
	{
		id: "la-preposition",
		group: "la",
		label: "Preposition phrase before la",
		example: "lon poka la mi jo e wawa",
		decision: "la phrases",
		test: (s) => laKind(s) === "preposition",
	},
	{
		id: "la-clause",
		group: "la",
		label: "Clause before la",
		example: "sina wile e ni la mi pana",
		decision: "la phrases",
		test: (s) => laKind(s) === "clause",
	},
	{
		id: "la-multiple",
		group: "la",
		label: "Two or more la",
		example: "tenpo ni la, sina wile la, mi pana",
		decision: "la phrases",
		test: (s) => s.count("la") >= 2,
	},

	// Coordination
	{
		id: "en",
		group: "Coordination",
		label: "en",
		example: "mi en sina li moku",
		decision: "Coordination",
		test: (s) => s.has("en"),
	},
	{
		id: "anu-objects",
		group: "Coordination",
		label: "anu after an object",
		example: "mi lukin e jan Tani anu jan ante",
		decision: "Coordination with anu: parallel heads",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "anu" &&
					s.w[k + 1] !== "seme" &&
					s.w.slice(Math.max(0, k - 4), k).includes("e"),
			),
	},
	{
		id: "anu-other",
		group: "Coordination",
		label: "anu not after an object",
		example: "mi tu anu mi mute li musi",
		decision: "Coordination with anu: parallel heads",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "anu" &&
					k > 0 &&
					s.w[k + 1] !== "seme" &&
					!s.w.slice(Math.max(0, k - 4), k).includes("e"),
			),
	},
	{
		id: "anu-seme",
		group: "Coordination",
		label: "anu seme question",
		example: "sina pona anu seme?",
		decision: "X ala X questions",
		test: (s) => s.w.some((w, k) => w === "anu" && s.w[k + 1] === "seme"),
	},
	{
		id: "slash",
		group: "Coordination",
		label: "Slash alternatives",
		example: "nimi ni li wile/alasa",
		decision: "Slash alternatives",
		test: (s) => /[\p{L}\p{N}]\/[\p{L}\p{N}]/u.test(s.sentence.text),
	},

	// Questions
	{
		id: "seme",
		group: "Questions",
		label: "seme question",
		example: "sina moku e seme?",
		decision: "X ala X questions",
		test: (s) => s.w.some((w, k) => w === "seme" && s.w[k - 1] !== "anu"),
	},
	{
		id: "x-ala-x",
		group: "Questions",
		label: "X ala X question",
		example: "sina moku ala moku?",
		decision: "X ala X questions",
		test: (s) =>
			s.w.some(
				(w, k) =>
					s.w[k + 1] === "ala" &&
					s.w[k + 2] === w &&
					!PARTICLES.has(w),
			),
	},

	// Discourse
	{
		id: "vocative",
		group: "Discourse",
		label: "Vocative",
		example: "ilo Tani o, sina pona",
		decision: "Vocatives",
		test: (s) =>
			oPositions(s).some(
				(k) =>
					isContent(s.w[k - 1]) &&
					(s.pauseAfter(k) || s.w[k + 1] === "o"),
			),
	},
	{
		id: "greeting",
		group: "Discourse",
		label: "Greeting toki",
		example: "toki, ilo Tani o!",
		decision: "Greetings",
		test: (s) => s.w[0] === "toki" && (s.pauseAfter(0) || s.w[1] === "a"),
	},
	{
		id: "starter",
		group: "Discourse",
		label: "taso, kin or n first",
		example: "taso mi moku",
		decision: "Predicate markers",
		test: (s) => STARTERS.has(s.w[0] ?? ""),
	},
	{
		id: "a-initial",
		group: "Discourse",
		label: "a first",
		example: "a, mi moku",
		test: (s) => s.w[0] === "a" && !s.onlyA,
	},
	{
		id: "a-medial",
		group: "Discourse",
		label: "a inside the sentence",
		example: "mi moku a e kili",
		test: (s) =>
			!s.onlyA &&
			s.w.some((w, k) => w === "a" && k > 0 && k < s.w.length - 1),
	},
	{
		id: "a-final",
		group: "Discourse",
		label: "a last",
		example: "sina ken kama a",
		test: (s) => s.w.at(-1) === "a" && !s.onlyA,
	},
	{
		id: "a-only",
		group: "Discourse",
		label: "Sentence of only a",
		example: "a a a!",
		decision: "Sentences of only a",
		test: (s) => s.onlyA,
	},

	// Text
	{
		id: "paren-gloss",
		group: "Text",
		label: "Bracketed gloss or renaming",
		example: "jan Mulu (Murut) li pona",
		decision: "Parentheticals and foreign text",
		test: (s) =>
			s
				.parentheticals()
				.some(
					(p) =>
						!p.some((w) => w.text === "li") &&
						!PREPOSITIONS.has(p[0]!.text) &&
						p.length > 0,
				),
	},
	{
		id: "paren-clause",
		group: "Text",
		label: "Bracketed clause",
		example: "mi moku (ona li pona)",
		decision: "Parentheticals and foreign text",
		test: (s) =>
			s.parentheticals().some((p) => p.some((w) => w.text === "li")),
	},
	{
		id: "paren-preposition",
		group: "Text",
		label: "Bracketed preposition phrase",
		example: "ona li kama (lon tenpo pini)",
		decision: "Parentheticals and foreign text",
		test: (s) =>
			s
				.parentheticals()
				.some((p) => PREPOSITIONS.has(p[0]!.text) && p.length > 1),
	},
	{
		id: "colon",
		group: "Text",
		label: "Sentence ending in a colon",
		example: "ona li toki e ni:",
		decision: "A colon ends a sentence",
		test: (s) => /:\s*$/.test(s.sentence.text),
	},
	{
		id: "la-colon",
		group: "la",
		label: "Colon after la",
		example: "tawa ni la: ona li wile ala tawa",
		decision: "A colon ends a sentence",
		test: (s) => /\bla\s*:\s*\S/iu.test(s.sentence.text),
	},

	// From the review of round 3
	{
		id: "taso-modifier",
		group: "Phrases",
		label: "taso as a modifier",
		example: "ona taso li kama",
		decision: "Modifiers",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "taso" &&
					k > 0 &&
					isContent(s.w[k - 1]) &&
					!s.pauseAfter(k - 1),
			),
	},
	{
		id: "ale-head",
		group: "Phrases",
		label: "ale or ala heading a phrase",
		example: "ale li pona, ala li lon",
		decision: "Numbers and quantifiers",
		test: (s) =>
			s.w.some(
				(w, k) =>
					["ale", "ali", "ala"].includes(w) &&
					(k === 0 || ["e", ...PREPOSITIONS].includes(s.w[k - 1]!)) &&
					["li", "la", undefined].includes(s.w[k + 1]),
			),
	},
	{
		id: "quoted-mention",
		group: "Phrases",
		label: "A quoted word after a noun",
		example: "nimi “pakala”",
		decision: "Modifiers",
		test: (s) => {
			const t = s.sentence.tokens;
			return t.some(
				(token, i) =>
					i > 0 &&
					WORD.test(t[i - 1]!) &&
					!PARTICLES.has(t[i - 1]!.toLowerCase()) &&
					/^["“„«'‘]$/u.test(token) &&
					WORD.test(t[i + 1] ?? "") &&
					/^["”“»'’]$/u.test(t[i + 2] ?? ""),
			);
		},
	},
	{
		id: "pi-head-modified",
		group: "Phrases",
		label: "A pi phrase whose head has its own modifier",
		example: "nasin pi kama suno",
		decision: "Intransitive predicates: events are VERB, states are ADJ",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "pi" &&
					isContent(s.w[k + 1]) &&
					isContent(s.w[k + 2]) &&
					!s.pauseAfter(k + 1) &&
					![
						"mute",
						"lili",
						"suli",
						"wawa",
						"ala",
						"kin",
						"taso",
						"a",
					].includes(s.w[k + 2]!),
			),
	},
	{
		id: "anu-preverb",
		group: "Coordination",
		label: "anu after a preverb's complement",
		example: "mi ken pimeja anu walo",
		decision: "Coordination with anu: parallel heads",
		test: (s) =>
			s.w.some(
				(w, k) =>
					PREVERBS.has(w) &&
					["li", "o", "mi", "sina"].includes(s.w[k - 1] ?? "") &&
					isContent(s.w[k + 1]) &&
					s.w[k + 2] === "anu" &&
					!PREVERBS.has(s.w[k + 3] ?? "") &&
					!PRONOUNS.has(s.w[k + 3] ?? "") &&
					!["seme", undefined].includes(s.w[k + 3]),
			),
	},
	{
		id: "ala-no",
		group: "Discourse",
		label: "ala as the answer no",
		example: "ala, mi wile!",
		decision: "Greetings",
		test: (s) => s.w[0] === "ala" && s.pauseAfter(0),
	},
	{
		id: "sama-degree",
		group: "Phrases",
		label: "A degree on sama",
		example: "ona li sama lili mi",
		decision: "e, prepositions and vocative o are ADP case",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "sama" &&
					["lili", "mute"].includes(s.w[k + 1] ?? "") &&
					!s.pauseAfter(k + 1) &&
					isContent(s.w[k + 2]) &&
					!PREPOSITIONS.has(s.w[k + 2]!) &&
					!["mute", "lili", "kin", "ala", "a"].includes(s.w[k + 2]!),
			),
	},
	{
		id: "lukin-manner",
		group: "Clauses",
		label: "lukin before a bare word with no verb sense",
		example: "meli li lukin sewi",
		decision: "Preverbs are VERB with an xcomp",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "lukin" &&
					["li", "o", "mi", "sina"].includes(s.w[k - 1] ?? "") &&
					isContent(s.w[k + 1]) &&
					s.w[k + 1] !== "ala" &&
					!hasVerbSense(s.w[k + 1]!) &&
					s.pauseAfter(k + 1),
			),
	},
	{
		id: "tawa-manner",
		group: "Clauses",
		label: "tawa with a manner",
		example: "mi wile tawa noka",
		decision: "Preverbs are VERB with an xcomp",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "tawa" &&
					(["li", "o", "mi", "sina"].includes(s.w[k - 1] ?? "") ||
						PREVERBS.has(s.w[k - 1] ?? "")) &&
					["noka", "sike", "wawa", "weka", "pona", "suli"].includes(
						s.w[k + 1] ?? "",
					),
			),
	},
	{
		id: "subject-preposition",
		group: "Clauses",
		label: "A preposition phrase in the subject",
		example: "jan tan ma Nijon li kama",
		decision: "A preposition phrase can modify the subject",
		test: (s) => {
			const li = s.w.indexOf("li");
			if (li < 0) return false;
			return s.w
				.slice(1, li)
				.some(
					(w, k) =>
						["lon", "tan", "kepeken"].includes(w) &&
						isContent(s.w[k + 2]) &&
						!["mi", "sina"].includes(s.w[0]!),
				);
		},
	},
	{
		id: "title-preposition",
		group: "Text",
		label: "A phrase and a preposition phrase alone, as a title",
		example: "kalama sin lon lawa mi",
		decision: "A preposition phrase can modify the subject",
		test: (s) =>
			!["li", "o", "e", "la"].some((w) => s.has(w)) &&
			s.w.length >= 3 &&
			isContent(s.w[0]) &&
			!PREPOSITIONS.has(s.w[0]!) &&
			!["mi", "sina"].includes(s.w[0]!) &&
			s.w
				.slice(1)
				.some(
					(w, k) =>
						["lon", "tan", "kepeken"].includes(w) &&
						isContent(s.w[k + 2]),
				),
	},
	{
		id: "ala-predicate",
		group: "Words",
		label: "ala alone as a predicate",
		example: "kasi li ala la, jan li moku ala",
		decision: "Modifiers",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "ala" &&
					s.w[k - 1] === "li" &&
					!isContent(s.w[k + 1]),
			),
	},
	{
		id: "shape-modifier",
		group: "Words",
		label: "A shape word modifying a noun",
		example: "pipi linja li tan kulupu pipi mute",
		decision: "Modifiers",
		test: (s) =>
			s.w.some(
				(w, k) =>
					["linja", "sike", "leko"].includes(w) &&
					isContent(s.w[k - 1]) &&
					!PREPOSITIONS.has(s.w[k - 1]!) &&
					!PRONOUNS.has(s.w[k - 1]!) &&
					!PREVERBS.has(s.w[k - 1]!) &&
					s.w[k - 1] !== "tenpo" &&
					s.w[k + 1] !== "e",
			),
	},
	{
		id: "awen-tawa",
		group: "Clauses",
		label: "awen with a tawa phrase",
		example: "ona li awen tawa soweli",
		decision: "Preverbs are VERB with an xcomp",
		test: (s) =>
			s.w.some(
				(w, k) =>
					w === "awen" &&
					s.w[k + 1] === "tawa" &&
					isContent(s.w[k + 2]),
			),
	},
];

/** The constructions a sentence contains. */
export function classify(sentence: Sentence): string[] {
	const analysis = new Analysis(sentence);
	return constructions.filter((c) => c.test(analysis)).map((c) => c.id);
}
