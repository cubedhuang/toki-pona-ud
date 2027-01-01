// Scores parse trees: the parser keeps every reading, and these preferences
// pick the likeliest. Most are decisions in docs/decisions.md.

import { isNumber, prepositions, unmarkedSubjects } from "./lex.js";
import { headWord, isModifier, words } from "./tree.js";
import type { Phrase, PhraseLabel, Tree, Word } from "./types.js";
import { classesOf, hasClass } from "./wordClasses.js";

/** A tree's score: higher is likelier. */
export function scoreTree(tree: Tree, modifier = false): number {
	if (tree.type === "word") {
		if (tree.role === "sentence_starter") return 1;
		// These words are rarely heads.
		if (
			tree.role === "content" &&
			!modifier &&
			UNLIKELY_HEADS.has(tree.lower)
		) {
			return -2;
		}
		return 0;
	}
	let score = 0;
	for (const rule of RULES[tree.label] ?? []) score += rule(tree);
	tree.children.forEach((child, i) => {
		score += scoreTree(child, isModifier(tree, i));
	});
	return score;
}

const UNLIKELY_HEADS = new Set(["ala", "taso", "kin", "n"]);

type Rule = (tree: Phrase) => number;

// Phrases with these labels are preferred to the alternatives to them.
const preferred: Rule = () => 1;

/** The score each rule gives a phrase, by the phrase's label. */
const RULES: { [L in PhraseLabel]?: Rule[] } = {
	ordinal: [preferred],
	preverb_phrase: [
		preferred,
		sonaAsVerb,
		lukinAsVerb,
		preverbBeforePreposition,
		kamaLonPlace,
	],
	preposition_phrase: [preferred, prepositionInPreposition],
	verb_phrase_intransitive: [preferred, prepositionWithManner],
	verb_phrase_transitive: [preferred, prepositionBeforeObject],
	verb_phrase_prepositional: [preferred, prepositionWithManner],
	phrase: [stackedPi, modifierAfterPunctuation],
	"& disjuncts": [parallelOptions],
	emphasized: [emphasizedStarter],
	// sama lili mi is "a little like me", not "like my little one". Only by
	// half a point, so that before another preposition, sama lili is still
	// "a little similar": ona li sama lili tawa ma Kanse.
	degree_preposition: [() => 0.5],
	subject: [prepositionInSubject],
	preposition_fragment: [nominalFragment],
	"& clauses": [optativeContinued],
	"& predicates": [imperativeAfterStatement],
	vocative: [vocativeAcrossPunctuation],
	clause_marked_subject: [countedPronoun],
	clause_optative: [countedPronoun],
	main: [vocativeFirst],
};

/** Slightly prefer nested pi: a pi group added to a phrase that ends in one. */
function stackedPi(tree: Phrase): number {
	const [left, right] = tree.children;
	const isPi = (t: Tree | undefined) =>
		t?.type === "phrase" && t.label === "pi";
	return isPi(right) &&
		left?.type === "phrase" &&
		left.label === "phrase" &&
		isPi(left.children.at(-1))
		? -0.25
		: 0;
}

/**
 * Options of anu with the same head are parallel: in mi lukin e poki loje
 * anu poki laso, anu joins the two objects, not two predicates. This beats
 * the preference for a second predicate.
 */
function parallelOptions(tree: Phrase): number {
	const heads = tree.children.map((t) => headWord(t).lower);
	return heads.every((h) => h === heads[0]) ? 1.5 : 0;
}

/**
 * A preposition phrase before the object is a nonstandard order (ona li toki
 * tawa mama e ni), unlikely after a word that is a preverb, which takes a
 * verb and its object: kasi li ken kepeken ike e kulupu.
 */
function prepositionBeforeObject(tree: Phrase): number {
	return tree.children.length === 3 &&
		hasClass(headWord(tree.children[0]!).lower, "PRE-VERB")
		? -1.5
		: 0;
}

/**
 * sona before a word with no verb sense is a verb with a modifier, not a
 * preverb: mi sona pona e nasin "I know the way well".
 */
function sonaAsVerb(tree: Phrase): number {
	const { preverb, complement } = preverbOf(tree);
	return preverb === "sona" && !hasClass(headWord(complement).lower, "VERB")
		? -1.5
		: 0;
}

/**
 * The same for lukin before a bare word, with no object: meli li lukin sewi
 * "looks up", mi lukin lili "I look a little". With an object, lukin pona e
 * is still "try to fix".
 */
function lukinAsVerb(tree: Phrase): number {
	const { preverb, complement } = preverbOf(tree);
	return preverb === "lukin" &&
		!hasClass(headWord(complement).lower, "VERB") &&
		words(complement).length === 1
		? -1.5
		: 0;
}

// Preverbs that are also verbs of their own (come, stay, look, end, begin), and the prepositions
// that start their own phrase after them instead of their complement.
const VERB_PREPOSITIONS: Record<string, string[]> = {
	kama: ["tan", "tawa"],
	awen: ["tan", "lon"],
	lukin: ["kepeken", "lon", "tan", "tawa", "sama"],
	pini: ["kepeken", "lon", "tan"],
	open: ["kepeken", "lon", "tan"],
};
// ona li awen tawa soweli "waits for the animal" vs.
// suno li awen tawa lon nasin "keeps moving along the path"
const VERB_OBJECT_PREPOSITIONS: Record<string, string[]> = {
	awen: ["tawa"],
};

/**
 * kama, awen, lukin, pini and open before a preposition are verbs, with the
 * preposition phrase their own: kama tan ma, awen lon tomo, lukin tawa sina,
 * pini lon tenpo seme. awen tawa with an object is "wait for": awen tawa
 * soweli.
 */
function preverbBeforePreposition(tree: Phrase): number {
	const { preverb, complement } = preverbOf(tree);
	if (complement.type !== "phrase") return 0;
	const first = leftmostWord(complement).lower;
	const prepositional = complement.label === "verb_phrase_prepositional";
	const intransitive = complement.label === "verb_phrase_intransitive";
	let score = 0;
	if (
		(prepositional ||
			(intransitive &&
				words(complement).length > 1 &&
				// kama tawa lili "start moving a little"
				!isMovingManner(complement))) &&
		VERB_PREPOSITIONS[preverb]?.includes(first)
	) {
		score -= 1.5;
	}
	if (
		(prepositional ||
			(intransitive &&
				complement.children[0]?.type === "phrase" &&
				!movesWithManner(complement.children[0]))) &&
		VERB_OBJECT_PREPOSITIONS[preverb]?.includes(first)
	) {
		score -= 1.5;
	}
	return score;
}

/**
 * kama lon with a place or time is "arrive in, come at", with the lon phrase
 * the verb's obl, not the preverb "come to be in": pimeja li kama lon ma, telo
 * li kama ala lon tenpo suno ni. Also when lon is read as a content word (kama
 * lon ma suli as "come to be, largely"). kama lon alone, with only degrees
 * (kama lon sin), or before another preposition (kama lon tan ni) is still the
 * preverb, "come to exist", as is kama lon e. A bare name or pi can't start the
 * object of lon.
 */
function kamaLonPlace(tree: Phrase): number {
	const { preverb, complement } = preverbOf(tree);
	if (
		preverb !== "kama" ||
		complement.type !== "phrase" ||
		complement.label === "verb_phrase_transitive"
	) {
		return 0;
	}
	const [first, second] = words(complement).filter(
		(w) => w.role !== "emphasis",
	);
	return first?.lower === "lon" &&
		second !== undefined &&
		!second.name &&
		!first.punctuated &&
		!prepositions.has(second.lower) &&
		!PREPOSITION_DEGREES.has(second.lower) &&
		!["ala", "kin", "pi"].includes(second.lower)
		? -1.5
		: 0;
}

function preverbOf(tree: Phrase): { preverb: string; complement: Tree } {
	return {
		preverb: leftmostWord(tree.children[0]!).lower,
		complement: tree.children[1]!,
	};
}

/**
 * A preposition phrase rarely has one inside its object: in mi tawa lon ma,
 * tawa is the verb and lon ma its own phrase.
 */
function prepositionInPreposition(tree: Phrase): number {
	return prepositions.has(leftmostWord(tree.children[1]!).lower) ? -1 : 0;
}

/**
 * In a subject, tawa and sama are much more often modifiers than
 * prepositions: tomo tawa waso "airplane", sitelen tawa ona "their video",
 * jan sama mi "my sibling". lon, tan and kepeken start preposition phrases
 * there: kasi lon poka telo, jan tan ma Nijon.
 */
function prepositionInSubject(tree: Phrase): number {
	const phrases = tree.children.slice(1).flatMap(prepositionList);
	let score = 0;
	for (const child of phrases) {
		const preposition = leftmostWord(child).lower;
		// Except sama ni "like this": pali sama ni la.
		const like =
			preposition === "sama" &&
			child.type === "phrase" &&
			headWord(child.children[1]!).lower === "ni";
		if ((preposition === "tawa" || preposition === "sama") && !like) {
			score -= 1.5;
		}
	}
	// Not on mi or sina, which take a predicate without li (mi taso ala, tan
	// ni), or on a preposition, which starts a phrase of its own (lon sewi,
	// lon ma kin).
	const head = headWord(tree.children[0]!).lower;
	if (
		phrases.length > 0 &&
		(unmarkedSubjects.has(head) || prepositions.has(head))
	) {
		score -= 2;
	}
	return score;
}

/** The preposition phrases of `tree`, one or a list of them. */
function prepositionList(tree: Tree): Tree[] {
	if (tree.type !== "phrase") return [];
	if (tree.label === "& prepositions") return tree.children;
	return tree.label === "preposition_phrase" ? [tree] : [];
}

/**
 * As a predicate or after a preverb, tawa noka is "walk", the verb tawa with
 * noka, not "to the foot": mi tawa noka, mi wile tawa noka. All 58 such
 * readings with the preposition in poki were wrong. So is tawa with a word
 * for how something moves (wile tawa sike "rotate", open tawa wawa, ken tawa
 * weka "go away"), and any preposition with only a degree (ona li sama mute
 * "they're very alike", ijo li lon mute, kama lon sin). After an object or
 * another verb they can still be preposition phrases: pana e ijo tawa noka
 * ona, ni li pona tawa mute "good for many". tawa sewi and tawa anpa
 * "upward, downward" stay preposition phrases, as do tawa tomo, tawa pona,
 * tawa musi "for fun", lon weka and kepeken wawa.
 */
function prepositionWithManner(tree: Phrase): number {
	const first =
		tree.label === "verb_phrase_prepositional"
			? tree.children[0]
			: hasClass(leftmostWord(tree).lower, "PRE-VERB")
				? tree.children[1]
				: undefined;
	return first && isPrepositionManner(first) ? -2 : 0;
}

// Degrees, "again" and "only", which modify a preposition used as a verb or
// adjective: sama mute "very alike", lon mute "be plentiful", kama lon sin,
// ni li lon taso "it only exists".
const PREPOSITION_DEGREES = new Set(["mute", "lili", "sin", "taso"]);
// How something moves, after the verb tawa: o tawa pona "fare well", tenpo li
// tawa suli, suno li awen tawa sama. Not tawa pakala "go to ruin", a
// destination.
const MANNERS = new Set([
	...PREPOSITION_DEGREES,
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
	const preposition = leftmostWord(tree.children[0]!).lower;
	const object = tree.children[1]!;
	const head = headWord(object).lower;
	// The word alone or with other degrees (sama lili taso "only a little
	// alike"), or with a later preposition phrase read into it (lon mute lon
	// tomo poki, tawa sike lon jan), but not with a real object after it:
	// sama lili kulupu Epesi.
	const [, next] = words(object);
	const content = words(object).filter((w) => w.role !== "emphasis");
	const alone =
		content.length === 1 ||
		content.every((w) => PREPOSITION_DEGREES.has(w.lower)) ||
		(next !== undefined && prepositions.has(next.lower));
	if (PREPOSITION_DEGREES.has(head) && alone) return true;
	return (
		preposition === "tawa" &&
		(head === "noka" || (alone && MANNERS.has(head)))
	);
}

/** Whether `word` says how something moves: sike, noka. */
const isManner = (word: Word) =>
	MANNERS.has(word.lower) || word.lower === "noka";

/**
 * Whether the words of `verb` after its head are only manners, negation or
 * emphasis: tawa sike, tawa ala, tawa mute a.
 */
function movesWithManner(verb: Tree): boolean {
	return words(verb)
		.slice(1)
		.every(
			(w) => w.role === "emphasis" || isManner(w) || w.lower === "ala",
		);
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
		head.lower === "tawa" &&
		manner?.type === "word" &&
		isManner(manner)
	);
}

/**
 * a right after a sentence starter emphasizes it, rather than starting the
 * sentence again: in ala a, mi lon tomo mi, a is on ala "no!", and in toki a,
 * on toki. The reading with two starters would otherwise score higher, one
 * point for each.
 */
function emphasizedStarter(tree: Phrase): number {
	if (tree.children.length !== 2) return 0;
	const [starter, emphasis] = tree.children;
	return starter?.type === "word" &&
		starter.role === "sentence_starter" &&
		starter.lower !== "a" &&
		emphasis?.type === "word" &&
		emphasis.role === "emphasis"
		? 1.5
		: 0;
}

/**
 * A sentence of only a preposition phrase has a noun or pronoun as its object
 * (tan seme?, sama ni), not an adjective: tawa pona! is a farewell, "good
 * going", and lon a! "true!".
 */
function nominalFragment(tree: Phrase): number {
	const object = headWord(tree.children[0]!);
	const text = object.lower;
	const classes = classesOf(text);
	const nominal =
		object.name ||
		isNumber(text) ||
		text === "ni" ||
		text === "seme" ||
		(classes[0] !== "ADJECTIVE" &&
			(classes.includes("NOUN") || classes.includes("PRONOUN")));
	return nominal ? 0 : -2;
}

/**
 * After a clause with o, another o continues it with a predicate rather than
 * starting an imperative: sina o pana e ona, o tawa.
 */
function optativeContinued(tree: Phrase): number {
	let score = 0;
	tree.children.forEach((child, i) => {
		const before = i > 0 ? innerClause(tree.children[i - 1]!) : undefined;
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
	return score;
}

/**
 * After a statement and punctuation, o starts an imperative rather than
 * continuing the statement: ni la, nimi li ante, o lukin! The two readings
 * would otherwise tie. After another o, it continues (optativeContinued).
 */
function imperativeAfterStatement(tree: Phrase): number {
	let score = 0;
	tree.children.forEach((child, i) => {
		const before = tree.children[i - 1];
		if (
			before &&
			markerOf(child) === "deontic_marker" &&
			markerOf(before) !== "deontic_marker" &&
			words(before).at(-1)!.punctuated
		) {
			score -= 0.5;
		}
	});
	return score;
}

/** The role of the word marking `predicate` (li, o, anu), if any. */
function markerOf(predicate: Tree): string | undefined {
	if (predicate.type !== "phrase" || predicate.label !== "predicate") {
		return undefined;
	}
	const [first] = predicate.children;
	return first?.type === "word" && predicate.head === 1
		? first.role
		: undefined;
}

/**
 * A modifier rarely follows punctuation: in lawa li ike, jan lawa li ike, jan
 * lawa starts a clause rather than modifying ike.
 */
function modifierAfterPunctuation(tree: Phrase): number {
	return words(tree.children[0]!).at(-1)!.punctuated ? -1 : 0;
}

/**
 * A vocative rarely spans punctuation: sina pona, ilo Tani o has ilo Tani as
 * the vocative, not sina pona ilo Tani. It can, though, as in linja sina pi
 * jelo suno, Makalete o.
 */
function vocativeAcrossPunctuation(tree: Phrase): number {
	return words(tree.children[0]!)
		.slice(0, -1)
		.some((w) => w.punctuated)
		? -1
		: 0;
}

const QUANTITIES = new Set(["wan", "tu", "mute", "ale", "ali"]);

/**
 * mi and sina are often counted: in mi tu ni li sama, mi tu ni is the
 * subject, not mi with the predicate tu ni. Only before li or o, since mi wan
 * taso on its own is "I'm alone".
 */
function countedPronoun(tree: Phrase): number {
	let phrase = tree.children[0]!;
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
	if (phrase.type !== "phrase" || phrase.label !== "phrase") return 0;
	const [pronoun, modifier] = phrase.children;
	return pronoun?.type === "word" &&
		unmarkedSubjects.has(pronoun.lower) &&
		modifier !== undefined &&
		QUANTITIES.has(leftmostWord(modifier).lower)
		? 2
		: 0;
}

/**
 * A vocative before a clause (jan o, sina pona), not one after it: olin o, mi
 * lon; olin o, ona li lon.
 */
function vocativeFirst(tree: Phrase): number {
	if (tree.head !== 1) return 0;
	const rest = innerClause(tree.children[1]!);
	return rest.type === "phrase" &&
		(rest.label === "clause_marked_subject" ||
			rest.label === "clause_unmarked_subject")
		? 2
		: 0;
}

/** The clause under any sentence starters and la phrases. */
function innerClause(tree: Tree): Tree {
	while (tree.type === "phrase" && tree.label === "clause") {
		tree = tree.children[tree.head!]!;
	}
	return tree;
}

function leftmostWord(tree: Tree): Word {
	return tree.type === "word" ? tree : leftmostWord(tree.children[0]!);
}
