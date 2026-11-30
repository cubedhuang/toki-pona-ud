import nearley from "nearley";

import grammar from "./grammar.js";
import {
	contentOf,
	isForeign,
	isNumber,
	keepOnly,
	maskParentheticals,
	parentheticals,
	prepositions,
	segments,
	tokenize,
	type Input,
	type TokensWithText,
	TokiPonaLexer,
} from "./lex.js";
import { headWord, isModifier, words } from "./tree.js";
import type { Phrase, PhraseLabel, Tree, Word } from "./types.js";
import { lexicon } from "./wordClasses.js";

export interface Result {
	tree: Tree;
	/** The parse's score; higher is likelier. */
	score: number;
}

/**
 * Parses a sentence, given as text or tokens, into every possible tree, most
 * likely first. Word positions are token indices, as from `tokenize`. Throws
 * on a syntax error; returns `[]` if the sentence ends early.
 *
 * Words in brackets are left out of the tree, and `toUD` parses them
 * separately, unless the sentence only parses with them, as in "kama jo (e)
 * moku". With tokens, `text`, if given, tells where the spaces are, which
 * decides whether a slash joins alternatives (wile/alasa).
 */
export function parse(input: Input, text?: string): Result[] {
	// Text is split into tokens first, so it's parsed the same way.
	if (typeof input === "string") return parse(tokenize(input), input);
	const masked = maskParentheticals(input);
	if (masked === input) return parseAll(input, text);
	const results = tryParse(masked, text);
	if (results.length === 0) return parseAll(input, text);
	if (
		parentheticals(input).every(([a, b]) => parsesAlone(input, a, b, text))
	) {
		return results;
	}
	const whole = tryParse(input, text);
	return whole.length ? whole : results;
}

function tryParse(input: Input, text?: string): Result[] {
	try {
		return parseAll(input, text);
	} catch {
		return [];
	}
}

/** Whether each Toki Pona alternative in a parenthetical parses on its own. */
function parsesAlone(
	tokens: readonly string[],
	open: number,
	close: number,
	text?: string,
) {
	return segments(tokens, open, close).every((segment) => {
		const content = contentOf(tokens, segment);
		return (
			content.length === 0 ||
			isForeign(tokens, content) ||
			tryParse(keepOnly(tokens, segment), text).length > 0
		);
	});
}

function parseAll(input: Input, text?: string): Result[] {
	const fed: Input | TokensWithText =
		typeof input === "string" || text === undefined
			? input
			: { tokens: input, text };
	const compiled = nearley.Grammar.fromCompiled(grammar);
	const lexer = new BudgetedLexer();
	compiled.lexer = lexer;
	const parser = new nearley.Parser(compiled);
	lexer.parser = parser;
	try {
		// The lexer accepts tokens too, though nearley's types only allow strings.
		parser.feed(fed as string);
	} catch (e) {
		if (lexer.exceeded) throw new AmbiguityError();
		throw e;
	}

	const scored = (parser.results as Tree[])
		.map((tree) => ({ tree, score: scoreTree(tree) }))
		.sort((a, b) => b.score - a.score);

	return scored.map((r) => ({
		tree: r.tree,
		score: r.score,
	}));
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
			| (nearley.Parser & { table: { states: unknown[] }[] })
			| undefined;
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

const goodLabels = new Set<PhraseLabel>([
	"ordinal",
	"preverb_phrase",
	"preposition_phrase",
	"verb_phrase_intransitive",
	"verb_phrase_transitive",
	"verb_phrase_prepositional",
]);

// "olin o, mi lon", "olin o, ona li lon"
const vocativeClauses = new Set<PhraseLabel>([
	"clause_marked_subject",
	"clause_unmarked_subject",
]);

/** The clause under any sentence starters and la phrases. */
function innerClause(tree: Tree): Tree {
	while (tree.type === "phrase" && tree.label === "clause") {
		tree = tree.children[tree.head!]!;
	}
	return tree;
}

// These words are rarely heads.
const unlikelyHeads = new Set(["ala", "taso", "kin", "n"]);

/** Whether the trees all have the same head word. */
function sameHead(trees: Tree[]): boolean {
	const heads = trees.map((t) => headWord(t).text.toLowerCase());
	return heads.every((h) => h === heads[0]);
}

function leftmostWord(tree: Tree): Word {
	return tree.type === "word" ? tree : leftmostWord(tree.children[0]!);
}

/** Whether `tree` adds a pi group to a phrase that already ends in one. */
function stacksPi(tree: Tree): boolean {
	if (tree.type !== "phrase" || tree.label !== "phrase") return false;
	const [left, right] = tree.children;
	const isPi = (t: Tree | undefined) =>
		t?.type === "phrase" && t.label === "pi";
	return (
		isPi(right) &&
		left?.type === "phrase" &&
		left.label === "phrase" &&
		isPi(left.children.at(-1))
	);
}

// Preverbs that are also verbs of motion or staying, and the prepositions
// that start their own phrase after them instead of their complement.
const VERB_PREPOSITIONS: Record<string, string[]> = {
	kama: ["tan", "tawa"],
	awen: ["tan", "lon"],
	lukin: ["kepeken", "lon", "tan", "tawa", "sama"],
};
// ona li awen tawa soweli "waits for the animal" vs.
// suno li awen tawa lon nasin "keeps moving along the path"
const VERB_OBJECT_PREPOSITIONS: Record<string, string[]> = {
	awen: ["tawa"],
};

const PRONOUNS_COUNTED = new Set(["mi", "sina"]);
const QUANTITIES = new Set(["wan", "tu", "mute", "ale", "ali"]);

/** Whether `subject` is mi or sina with a number or quantity: mi tu ni. */
function isCountedPronoun(subject: Tree): boolean {
	let phrase = subject;
	if (phrase.type === "phrase" && phrase.label === "subject") {
		phrase = phrase.children[phrase.head!]!;
	}
	while (
		phrase.type === "phrase" &&
		phrase.label === "phrase" &&
		phrase.children[0]?.type === "phrase"
	) {
		phrase = phrase.children[0];
	}
	if (phrase.type !== "phrase" || phrase.label !== "phrase") return false;
	const [pronoun, modifier] = phrase.children;
	return (
		pronoun?.type === "word" &&
		PRONOUNS_COUNTED.has(pronoun.text.toLowerCase()) &&
		modifier !== undefined &&
		QUANTITIES.has(leftmostWord(modifier).text.toLowerCase())
	);
}

/** The preposition phrases of `tree`, one or a list of them. */
function prepositionList(tree: Tree): Tree[] {
	if (tree.type !== "phrase") return [];
	if (tree.label === "& prepositions") return tree.children;
	return tree.label === "preposition_phrase" ? [tree] : [];
}

// Degrees, "again" and "only", which modify a preposition used as a verb or
// adjective: sama mute "very alike", lon mute "be plentiful", kama lon sin,
// ni li lon taso "it only exists".
const DEGREES = new Set(["mute", "lili", "sin", "taso"]);
// How something moves, after the verb tawa: o tawa pona "fare well", tenpo li
// tawa suli, suno li awen tawa sama. Not tawa pakala "go to ruin", a
// destination.
const MANNERS = new Set([
	...DEGREES,
	"sike",
	"wawa",
	"weka",
	"nasa",
	"suli",
	"ike",
	"pona",
	"sama",
	"suwi",
]);

/**
 * Whether `tree`, or the first of a list of preposition phrases, is a
 * preposition with only a degree (sama mute), or tawa with noka or a manner
 * (tawa sike).
 */
function isPrepositionManner(tree: Tree): boolean {
	if (tree.type !== "phrase") return false;
	if (tree.label === "& prepositions") {
		return isPrepositionManner(tree.children[0]!);
	}
	if (tree.label !== "preposition_phrase") return false;
	const preposition = leftmostWord(tree.children[0]!).text.toLowerCase();
	const object = tree.children[1]!;
	const head = headWord(object).text.toLowerCase();
	// The word alone or with other degrees (sama lili taso "only a little
	// alike"), or with a later preposition phrase read into it (lon
	// mute lon tomo poki, tawa sike lon jan), but not with a real object after
	// it: sama lili kulupu Epesi.
	const [, next] = words(object);
	const content = words(object).filter((w) => w.role !== "emphasis");
	const alone =
		content.length === 1 ||
		content.every((w) => DEGREES.has(w.text.toLowerCase())) ||
		(next !== undefined && prepositions.has(next.text.toLowerCase()));
	if (DEGREES.has(head) && alone) return true;
	return (
		preposition === "tawa" &&
		(head === "noka" || (alone && MANNERS.has(head)))
	);
}

/**
 * Whether the words of `verb` after its head are only manners, negation or
 * emphasis: tawa sike, tawa ala, tawa mute a.
 */
function movesWithManner(verb: Tree): boolean {
	return words(verb)
		.slice(1)
		.every((w) => {
			const text = w.text.toLowerCase();
			return (
				w.role === "emphasis" ||
				MANNERS.has(text) ||
				text === "noka" ||
				text === "ala"
			);
		});
}

/** Whether `phrase` is the verb tawa with a manner only: tawa sike, tawa noka. */
function isMovingManner(phrase: Phrase): boolean {
	const [verb] = phrase.children;
	if (verb?.type !== "phrase" || verb.label !== "phrase") return false;
	const [head, manner, ...rest] = verb.children;
	return (
		phrase.children.length === 1 &&
		rest.length === 0 &&
		head?.type === "word" &&
		head.text.toLowerCase() === "tawa" &&
		manner?.type === "word" &&
		(MANNERS.has(manner.text.toLowerCase()) ||
			manner.text.toLowerCase() === "noka")
	);
}

function scoreTree(tree: Tree, modifier = false): number {
	if (tree.type === "word") {
		if (tree.role === "sentence_starter") return 1;
		if (
			tree.role === "content" &&
			!modifier &&
			unlikelyHeads.has(tree.text.toLowerCase())
		) {
			return -2;
		}
		return 0;
	}

	let score = goodLabels.has(tree.label) ? 1 : 0;
	// slightly prefer nested pi
	if (stacksPi(tree)) score -= 0.25;

	// Options of anu with the same head are parallel: in mi lukin e poki loje
	// anu poki laso, anu joins the two objects, not two predicates. This beats
	// the preference for a second predicate.
	if (tree.label === "& disjuncts" && sameHead(tree.children)) score += 1.5;

	// A preposition phrase before the object is a nonstandard order (ona li
	// toki tawa mama e ni), unlikely after a word that is a preverb, which
	// takes a verb and its object: kasi li ken kepeken ike e kulupu.
	if (
		tree.label === "verb_phrase_transitive" &&
		tree.children.length === 3 &&
		(
			lexicon[headWord(tree.children[0]!).text.toLowerCase()] ?? []
		).includes("PRE-VERB")
	) {
		score -= 1.5;
	}

	// sona before a word with no verb sense is a verb with a modifier, not a
	// preverb: mi sona pona e nasin "I know the way well".
	if (tree.label === "preverb_phrase") {
		const preverb = leftmostWord(tree.children[0]!);
		const next = headWord(tree.children[1]!);
		const classes = lexicon[next.text.toLowerCase()] ?? [];
		if (
			preverb.text.toLowerCase() === "sona" &&
			!classes.includes("VERB")
		) {
			score -= 1.5;
		}

		// The same for lukin before a bare word, with no object: meli li lukin
		// sewi "looks up", mi lukin lili "I look a little". With an object,
		// lukin pona e is still "try to fix".
		if (
			preverb.text.toLowerCase() === "lukin" &&
			!classes.includes("VERB") &&
			words(tree.children[1]!).length === 1
		) {
			score -= 1.5;
		}

		const complement = tree.children[1]!;
		const verbPrepositions = VERB_PREPOSITIONS[preverb.text.toLowerCase()];
		if (
			verbPrepositions &&
			complement.type === "phrase" &&
			(complement.label === "verb_phrase_prepositional" ||
				(complement.label === "verb_phrase_intransitive" &&
					words(complement).length > 1 &&
					// kama tawa lili "start moving a little"
					!isMovingManner(complement))) &&
			verbPrepositions.includes(
				leftmostWord(complement).text.toLowerCase(),
			)
		) {
			score -= 1.5;
		}
		if (
			complement.type === "phrase" &&
			(complement.label === "verb_phrase_prepositional" ||
				(complement.label === "verb_phrase_intransitive" &&
					complement.children[0]?.type === "phrase" &&
					!movesWithManner(complement.children[0]))) &&
			VERB_OBJECT_PREPOSITIONS[preverb.text.toLowerCase()]?.includes(
				leftmostWord(complement).text.toLowerCase(),
			)
		) {
			score -= 1.5;
		}
	}

	// a right after a sentence starter emphasizes it, rather than starting the
	// sentence again: in ala a, mi lon tomo mi, a is on ala "no!", and in
	// toki a, on toki. The reading with two starters would otherwise score
	// higher, one point for each.
	if (tree.label === "emphasized" && tree.children.length === 2) {
		const [starter, emphasis] = tree.children;
		if (
			starter?.type === "word" &&
			starter.role === "sentence_starter" &&
			starter.text.toLowerCase() !== "a" &&
			emphasis?.type === "word" &&
			emphasis.role === "emphasis"
		) {
			score += 1.5;
		}
	}

	// sama lili mi is "a little like me", not "like my little one". Only by
	// half a point, so that before another preposition, sama lili is still
	// "a little similar": ona li sama lili tawa ma Kanse.
	if (tree.label === "degree_preposition") score += 0.5;

	// kama lon tenpo is "come at a time", with lon tenpo the verb's obl, not
	// the preverb "come to be at a time": telo li kama ala lon tenpo suno ni.
	// (kama lon otherwise still reads as a preverb; see decisions.md.)
	if (tree.label === "preverb_phrase") {
		const preverb = leftmostWord(tree.children[0]!).text.toLowerCase();
		// Also when lon is read as a content word (kama lon tenpo suno ni as
		// "come to be with time …").
		const [first, second] = words(tree.children[1]!).map((w) =>
			w.text.toLowerCase(),
		);
		if (preverb === "kama" && first === "lon" && second === "tenpo") {
			score -= 1.5;
		}
	}

	// A preposition phrase rarely has one inside its object: in mi tawa lon
	// ma, tawa is the verb and lon ma its own phrase.
	if (tree.label === "preposition_phrase") {
		const first = leftmostWord(tree.children[1]!);
		if (prepositions.has(first.text.toLowerCase())) score -= 1;
	}

	// In a subject, tawa and sama are much more often modifiers than
	// prepositions: tomo tawa waso "airplane", sitelen tawa ona "their video",
	// jan sama mi "my sibling". lon, tan and kepeken start preposition phrases
	// there: kasi lon poka telo, jan tan ma Nijon.
	if (tree.label === "subject") {
		const phrases = tree.children.slice(1).flatMap(prepositionList);
		for (const child of phrases) {
			const preposition = leftmostWord(child).text.toLowerCase();
			// Except sama ni "like this": pali sama ni la.
			const like =
				preposition === "sama" &&
				child.type === "phrase" &&
				headWord(child.children[1]!).text.toLowerCase() === "ni";
			if ((preposition === "tawa" || preposition === "sama") && !like) {
				score -= 1.5;
			}
		}
		// Not on mi or sina, which take a predicate without li (mi taso ala,
		// tan ni), or on a preposition, which starts a phrase of its own (lon
		// sewi, lon ma kin).
		const head = headWord(tree.children[0]!).text.toLowerCase();
		if (
			phrases.length > 0 &&
			(PRONOUNS_COUNTED.has(head) || prepositions.has(head))
		) {
			score -= 2;
		}
	}

	// As a predicate or after a preverb, tawa noka is "walk", the verb tawa
	// with noka, not "to the foot": mi tawa noka, mi wile tawa noka. All 58
	// such readings with the preposition in poki were wrong. So is tawa with a
	// word for how something moves (wile tawa sike "rotate", open tawa wawa,
	// ken tawa weka "go away"), and any preposition with only a degree (ona li
	// sama mute "they're very alike", ijo li lon mute, kama lon sin). After
	// an object or another verb they can still be preposition phrases: pana e
	// ijo tawa noka ona, ni li pona tawa mute "good for many". tawa sewi and
	// tawa anpa "upward, downward" stay preposition phrases, as do tawa tomo,
	// tawa pona, tawa musi "for fun", lon weka and kepeken wawa.
	const firstPreposition =
		tree.label === "verb_phrase_prepositional"
			? tree.children[0]
			: tree.label === "verb_phrase_intransitive" &&
				  (
						lexicon[leftmostWord(tree).text.toLowerCase()] ?? []
				  ).includes("PRE-VERB")
				? tree.children[1]
				: undefined;
	if (firstPreposition && isPrepositionManner(firstPreposition)) score -= 2;

	// A sentence of only a preposition phrase has a noun or pronoun as its
	// object (tan seme?, sama ni), not an adjective: tawa pona! is a farewell,
	// "good going", and lon a! "true!".
	if (tree.label === "preposition_fragment") {
		const object = headWord(tree.children[0]!);
		const text = object.text.toLowerCase();
		const classes = lexicon[text] ?? [];
		const nominal =
			object.name ||
			isNumber(text) ||
			text === "ni" ||
			text === "seme" ||
			(classes[0] !== "ADJECTIVE" &&
				(classes.includes("NOUN") || classes.includes("PRONOUN")));
		if (!nominal) score -= 2;
	}

	// After a clause with o, another o continues it with a predicate rather
	// than starting an imperative: sina o pana e ona, o tawa.
	if (tree.label === "& clauses") {
		tree.children.forEach((child, i) => {
			const before =
				i > 0 ? innerClause(tree.children[i - 1]!) : undefined;
			const clause = innerClause(child);
			if (
				clause.type === "phrase" &&
				clause.label === "clause_imperative" &&
				before?.type === "phrase" &&
				(before.label === "clause_optative" ||
					before.label === "clause_imperative")
			) {
				score -= 0.5;
			}
		});
	}
	// A modifier rarely follows punctuation: in lawa li ike, jan lawa li ike,
	// jan lawa starts a clause rather than modifying ike.
	if (
		tree.label === "phrase" &&
		words(tree.children[0]!).at(-1)!.punctuated
	) {
		score -= 1;
	}
	// A vocative rarely spans punctuation: sina pona, ilo Tani o has ilo Tani
	// as the vocative, not sina pona ilo Tani. It can, though, as in
	// linja sina pi jelo suno, Makalete o.
	if (
		tree.label === "vocative" &&
		words(tree.children[0]!)
			.slice(0, -1)
			.some((w) => w.punctuated)
	) {
		score -= 1;
	}
	// mi and sina are often counted: in mi tu ni li sama, mi tu ni is the
	// subject, not mi with the predicate tu ni. Only before li or o, since
	// mi wan taso on its own is "I'm alone".
	if (
		(tree.label === "clause_marked_subject" ||
			tree.label === "clause_optative") &&
		isCountedPronoun(tree.children[0]!)
	) {
		score += 2;
	}
	// A vocative before a clause (jan o, sina pona), not one after it.
	if (tree.label === "main" && tree.head === 1) {
		const rest = innerClause(tree.children[tree.head!]!);
		if (rest.type === "phrase" && vocativeClauses.has(rest.label)) {
			score += 2;
		}
	}
	tree.children.forEach((child, i) => {
		score += scoreTree(child, isModifier(tree, i));
	});
	return score;
}
