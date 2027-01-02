// Converts a parse tree to Universal Dependencies.
//
// Tags and relations follow docs/draft-syntax.md.

import {
	isDigits,
	isWord,
	PAIRS,
	prepositions,
	QUOTE_PAIRS,
	unmarkedSubjects,
} from "./lex.js";
import type { Parenthetical, Result, Segment } from "./parser.js";
import { headWord, isModifier, words } from "./tree.js";
import type { Fold, Phrase, PhraseLabel, Tree, Word } from "./types.js";
import { classesOf, hasClass, NUMBER_VALUES, PRONOUNS } from "./wordClasses.js";

export interface UDToken {
	/** 1-based, as in CoNLL-U. */
	id: number;
	form: string;
	lemma: string;
	upos: string;
	/** The parser's word role, or "_" for tokens the parser skipped. */
	xpos: string;
	feats: Record<string, string>;
	/** `id` of the head, or 0 for the root. */
	head: number;
	deprel: string;
	misc: Record<string, string>;
}

/** Where a content word sits, which decides its UPOS. */
type Slot = "nominal" | "transitive" | "intransitive" | "modifier";

interface Context {
	slot: Slot;
	/** Inside a clause with no subject, where `o` is imperative, not jussive. */
	imperative: boolean;
	/**
	 * Inside a clause about a person: its subject is mi or sina (with or
	 * without o), or it is an imperative, about the person spoken to.
	 */
	personal: boolean;
}

interface Info extends Context {
	head?: Word;
	/** "mod" until the modifier's UPOS is known. */
	deprel?: string;
	/** Part of an ordinal numeral (nanpa tu wan), which is ordinal as a whole. */
	ordinal?: boolean;
	/** The head of a sentence that is only a phrase, like "pona." */
	fragment?: boolean;
	/** Such a head that is a noun though it can be an adjective (ante tenpo). */
	thing?: boolean;
	/** An adjective before la (pona la), which is an adverb, "fortunately". */
	adverb?: boolean;
	/** A head with a pi phrase of its own (kalama sin pi ante lili). */
	possessed?: boolean;
	/** The head of a pi phrase with modifiers of its own (nasin pi kama suno). */
	grouped?: boolean;
	/**
	 * A predicate that is a noun phrase: with a possessor (ni li nasa ona
	 * "this is their strangeness") or repeating its subject's head with a
	 * modifier (kipisi nanpa wan li kipisi sona).
	 */
	nominal?: boolean;
	/** A modifier in quotation marks of its own (nimi “pakala”). */
	mention?: boolean;
}

// Words that head a pi phrase of degree rather than possession: ona li pona
// pi wawa suli keeps pona an adjective.
const PI_DEGREES = new Set(["mute", "lili", "suli", "wawa"]);

// Modifiers that leave the head of a pi phrase an adjective, as degrees
// (pi pona mute, jan pi pona suli, tomo pi suli wawa, pi suwi taso), and the
// senses an adjective is described by (pi pona lukin "good-looking", pi ike
// sijelo).
const GRADERS = new Set([...PI_DEGREES, "ala", "kin", "taso"]);
const COLORS = new Set(["jelo", "laso", "loje", "pimeja", "walo"]);
const SHAPES = new Set(["linja", "sike", "leko"]);
const SIGHT = new Set(["lukin", "oko"]);
const SENSES = new Set(["lukin", "oko", "kute", "pilin", "sijelo"]);

// The slot of a phrase's head, whatever surrounds the phrase. Noun phrases
// head the rest.
const HEAD_SLOTS: Partial<Record<PhraseLabel, Slot>> = {
	verb_phrase_transitive: "transitive",
	verb_phrase_intransitive: "intransitive",
	verb_phrase_prepositional: "nominal",
	subject: "nominal",
	e: "nominal",
	preposition_phrase: "nominal",
	vocative: "nominal",
	context_phrase: "nominal",
};

// Sentence starters other than these are discourse particles (n, a).
const STARTERS: Record<string, { deprel: string; upos: string }> = {
	taso: { deprel: "cc", upos: "CCONJ" },
	anu: { deprel: "cc", upos: "CCONJ" },
	kin: { deprel: "advmod", upos: "ADV" },
	te: { deprel: "mark", upos: "SCONJ" },
};

/**
 * Converts a parse of a sentence from `tokens` (see `parse`) to UD, with its
 * parentheticals. Tokens the parser skipped, like punctuation, are attached
 * afterwards. With the sentence's `text`, tokens followed directly by the
 * next one get `SpaceAfter=No`.
 */
export function toUD(
	parsed: Result,
	tokens: readonly string[],
	text?: string,
): UDToken[] {
	const result = convert(parsed.tree, tokens);
	for (const parenthetical of parsed.parentheticals) {
		attachParenthetical(result, tokens, parenthetical);
	}
	markRepeatedNo(result);
	attachPunctuation(result);
	markNnpNumerals(result);
	if (text !== undefined) markSpaces(result, text);
	return result;
}

/** What the conversion knows about each word of a tree. */
type Analysis = Map<Word, Info>;

/**
 * Converts `tree` to UD tokens, one for each of `tokens`. Tokens the parser
 * skipped point at the root.
 */
function convert(tree: Tree, tokens: readonly string[]): UDToken[] {
	const { info, root, lastClause } = analyze(tree);
	const upos = tagWords(info, tokens);
	markParticles(info, upos);
	raiseEmphasis(info, root, lastClause);
	raiseDegrees(info);
	pronounsHeadingPi(info, upos);
	countingPredicates(info, upos);
	groupNumerals(info, upos);
	markOrdinals(info);
	return emit(tokens, info, upos, root);
}

/**
 * Walks `tree`, finding each word's head, relation and context. `lastClause`
 * is the head of the last of several joined clauses (mi pona, sina pona).
 */
function analyze(tree: Tree): {
	info: Analysis;
	root: Word;
	lastClause: Word | undefined;
} {
	const info: Analysis = new Map();
	let lastClause: Word | undefined;

	function walk(tree: Tree, context: Context): Word {
		if (tree.type === "word") {
			info.set(tree, { ...context });
			return tree;
		}
		if (tree.head === null) throw new Error(`'${tree.label}' has no head`);

		if (tree.label === "clause_imperative") {
			context = { ...context, imperative: true };
		}
		if (
			tree.label === "clause_imperative" ||
			tree.label === "clause_unmarked_subject" ||
			(tree.label === "clause_optative" &&
				unmarkedSubjects.has(headWord(tree.children[0]!).lower))
		) {
			context = { ...context, personal: true };
		}
		const headSlot = HEAD_SLOTS[tree.label];
		const head = walk(
			tree.children[tree.head]!,
			headSlot ? { ...context, slot: headSlot } : context,
		);
		markHead(tree, info.get(head)!, head);

		let firstObject: Word | undefined;
		tree.children.forEach((child, i) => {
			if (i === tree.head) return;
			const childContext = dependentContext(tree, i, context);
			// In mi pana e ni tawa sina e ijo tawa ona, each object has its own
			// preposition phrase: the later pairs are clauses with the verb
			// gapped, as in English "this to you and that to them".
			const gapped = gappedObjects(child);
			let cluster: Word | undefined;
			for (const member of members(child)) {
				const dependent = walk(member, childContext);
				let deprel = relation(tree, member, dependent);
				if (tree.label === "& clauses") lastClause = dependent;
				let to = head;
				if (sharesPreverb(tree, i)) {
					to =
						[...info].find(
							([, d]) => d.head === head && d.deprel === "xcomp",
						)?.[0] ?? head;
				}
				// Repeated `e` coordinates the objects.
				if (deprel === "obj") {
					cluster = undefined;
					if (firstObject) {
						deprel = "conj";
						to = firstObject;
						if (gapped.has(member)) {
							to = head;
							cluster = dependent;
						}
					} else {
						firstObject = dependent;
					}
				} else if (deprel === "obl" && cluster) {
					// The object stands in for the missing verb.
					deprel = "orphan";
					to = cluster;
				}
				Object.assign(info.get(dependent)!, {
					head: to,
					deprel,
					// The number after nanpa.
					ordinal: tree.label === "ordinal",
				});
			}
		});
		return head;
	}

	const root = walk(tree, {
		slot: "nominal",
		imperative: false,
		personal: false,
	});
	// A sentence that is only a phrase (pona.), past any starters and la.
	let top = tree;
	while (top.type === "phrase" && top.label === "clause") {
		top = top.children[top.head!]!;
	}
	if (top.type === "phrase" && top.label === "subject") {
		const i = info.get(root)!;
		i.fragment = true;
		if (namesThing(top)) i.thing = true;
	}
	markKinds(info);
	info.get(root)!.deprel = "root";
	complementsOfPilin(info);
	return { info, root, lastClause };
}

/** Whether `tree` is a pi phrase of more than a degree (pi mute, pi suli). */
function isNominalPi(tree: Tree): boolean {
	return (
		tree.type === "phrase" &&
		tree.label === "pi" &&
		!PI_DEGREES.has(headWord(tree).lower)
	);
}

/** Marks what `tree`, a phrase, tells about its head word, `head`. */
function markHead(tree: Phrase, info: Info, head: Word) {
	// pona la: an adjective before la is an adverb, "fortunately".
	if (adjectivalContext(tree)) info.adverb = true;

	// pi phrases are much more likely to modify nouns, like "ni li **kalama**
	// sin pi ante lili" and "tenpo pi **pakala** pi telo sijelo". But pi mute,
	// pi lili, pi suli and pi wawa group a degree, on verbs and adjectives
	// too: mi lape pi mute ike, ona li toki pi lili taso, ona li pona pi wawa
	// suli.
	const modifiers = tree.children.filter((_, i) => i !== tree.head);
	if (tree.label === "phrase" && modifiers.some(isNominalPi)) {
		info.possessed = true;
	}
	// The head of a pi phrase with content modifiers of its own heads a noun
	// phrase, "of the arrival of the sun": nasin pi kama suno, ijo pi wile mi,
	// kiwen pi suli ni. So does a verb with no other sense, as its action: pi
	// wile ala "of no desire". And lukin or oko with ala, "no sight": jan pi
	// lukin ala, like jan pi kute ala.
	if (
		tree.label === "pi" &&
		(gradesNoun(tree.children[tree.head!]!) ||
			onlyVerb(head) ||
			(SIGHT.has(head.lower) &&
				phraseModifiers(tree.children[tree.head!]!).some(
					(m) => headWord(m).lower === "ala",
				)))
	) {
		info.grouped = true;
	}
	// A personal pronoun after a predicate is its possessor: ni li nasa ona,
	// toki ni li toki mi ala.
	if (
		tree.label === "phrase" &&
		modifiers.some(
			(c) =>
				c.type === "word" &&
				c.role === "content" &&
				["mi", "sina", "ona"].includes(c.lower),
		)
	) {
		info.nominal = true;
	}
	// So is ala with a describing modifier, as the pronoun "nothing" with it:
	// ona li ala kon, ona li ala mije sina.
	if (tree.label === "phrase" && head.lower === "ala" && gradesNoun(tree)) {
		info.nominal = true;
	}
}

/**
 * Whether a predicate is a noun phrase, with a possessor or a pi phrase. Not
 * a preverb's complement, or a person's predicate with a pi phrase.
 */
function isNounPhrase(info: Info): boolean {
	return (
		info.deprel !== "xcomp" &&
		(!!info.nominal || (!!info.possessed && !info.personal))
	);
}

/**
 * A predicate repeating its subject's head with a modifier names a kind of
 * it: len mi li len esun, toki pona li toki sin. Not with only degrees or
 * negation, which grade the word: monsuta li monsuta ala, lili ona li lili
 * mute kin.
 */
function markKinds(info: Analysis) {
	for (const [subject, i] of info) {
		if (i.deprel !== "nsubj" || !i.head) continue;
		const predicate = info.get(i.head)!;
		if (
			predicate.slot !== "intransitive" ||
			i.head.lower !== subject.lower
		) {
			continue;
		}
		const described = [...info].some(
			([m, d]) =>
				d.head === i.head &&
				d.slot === "modifier" &&
				m.role === "content" &&
				!GRADERS.has(m.lower),
		);
		if (described) predicate.nominal = true;
	}
}

/**
 * The quality after the verb pilin is its complement, as after kama: mi pilin
 * pona "I feel good", like mi kama pona "I get better". What follows modifies
 * the quality (pilin pona mute, pilin ike ala). Not with an object (pilin
 * pona e ni), where it is a manner, or where pilin is a noun.
 */
function complementsOfPilin(info: Analysis) {
	for (const [verb, i] of info) {
		if (
			verb.lower !== "pilin" ||
			verb.role !== "content" ||
			i.slot !== "intransitive" ||
			isNounPhrase(i)
		) {
			continue;
		}
		const modifiers = [...info]
			.filter(([, d]) => d.head === verb && d.slot === "modifier")
			.sort(([a], [b]) => a.position - b.position);
		const at = modifiers.findIndex(
			([w]) =>
				w.role === "content" &&
				!["ala", "kin", "taso"].includes(w.lower),
		);
		const [quality, q] = modifiers[at] ?? [];
		if (!quality || !isQuality(quality)) continue;
		// pilin pi pona lili
		if (
			[...info].some(
				([w, d]) => d.head === quality && w.role === "regrouper",
			)
		) {
			continue;
		}
		Object.assign(q!, { slot: "intransitive", deprel: "xcomp" });
		for (const [, d] of modifiers.slice(at + 1)) d.head = quality;
	}
}

/** Words with an adjective sense that aren't a state after pilin. */
const NOT_FELT = new Set(["mute", "lili", "suli", "sin", "insa", "ale", "ali"]);

/** Whether `word` can name a state one feels: an adjective, not a degree. */
function isQuality(word: Word): boolean {
	const sense = classesOf(word.lower).find((c) =>
		["ADJECTIVE", "VERB", "PRE-VERB"].includes(c),
	);
	return (
		sense === "ADJECTIVE" &&
		!word.name &&
		!NOT_FELT.has(word.lower) &&
		// mi pilin ni: "I feel this"
		!(word.lower in PRONOUNS)
	);
}

/**
 * The UPOS of each word. A modifier's depends on its head's, which can be a
 * modifier too, as in jan pi pona mute. Function words inside a modifier,
 * like pi, keep their own tags.
 */
function tagWords(
	info: Analysis,
	tokens: readonly string[],
): Map<Word, string> {
	const upos = new Map<Word, string>();
	for (const word of mentions(info, tokens)) info.get(word)!.mention = true;
	for (const { head, first, rest } of quotedPhrases(info, tokens)) {
		if (!["NOUN", "PROPN"].includes(resolve(head))) continue;
		info.get(first)!.mention = true;
		for (const word of rest) info.get(word)!.head = first;
	}
	for (const [nanpa, word] of ordinalWords(info)) {
		if (["NOUN", "PROPN", "PRON"].includes(resolve(info.get(nanpa)!.head!)))
			info.get(word)!.head = nanpa;
	}
	function resolve(word: Word): string {
		const known = upos.get(word);
		if (known) return known;
		const i = info.get(word)!;
		let tag: string;
		// A word or phrase in quotation marks names what the noun before it
		// is: nimi “pakala” "the word pakala", sitelen "X". It is appos, like
		// a gloss in brackets, and a nominal, whatever the word is in use.
		if (i.mention && ["NOUN", "PROPN"].includes(resolve(i.head!))) {
			tag = mentionUpos(word);
			i.deprel = "appos";
		} else if (
			i.slot === "modifier" &&
			(word.role === "content" || word.role === "emphasis")
		) {
			const head = info.get(i.head!)!;
			tag =
				word.role === "content" &&
				((i.possessed && canBeNoun(word)) ||
					(i.grouped && canBeNominal(word)))
					? "NOUN"
					: modifierUpos(
							word,
							resolve(i.head!),
							head.slot === "transitive" ||
								head.slot === "intransitive",
							describesShape(info, word, i.head!),
						);
			if (i.deprel === "mod") {
				// The rest of a name that is a sentence: Mika Ewison.
				i.deprel =
					word.name && head.fragment && isUnknownName(i.head!)
						? "flat"
						: modifierRelation(tag);
			}
		} else {
			tag = uposOf(word, i);
		}
		upos.set(word, tag);
		return tag;
	}
	for (const word of info.keys()) resolve(word);
	return upos;
}

/**
 * Shapes describe a thing: pipi linja "a long, stringy bug", tomo sike. With
 * modifiers of their own they are things (nanpa pi leko lili), and tenpo sike
 * "year" is a time of the cycle.
 */
function describesShape(info: Analysis, word: Word, head: Word): boolean {
	return (
		SHAPES.has(word.lower) &&
		![...info.values()].some((d) => d.head === word) &&
		!(word.lower === "sike" && head.lower === "tenpo")
	);
}

/**
 * A single a right after the word it emphasizes (o olin e mi a) is a
 * particle, like Cantonese sentence-final 呀, PART in UD Cantonese HK. Set off
 * by punctuation (mi ilo ala, a!) or repeated (a a a), it is an exclamation of
 * its own and stays INTJ.
 */
function markParticles(info: Analysis, upos: Map<Word, string>) {
	const ordered = [...info.keys()].sort((a, b) => a.position - b.position);
	ordered.forEach((word, k) => {
		const previous = ordered[k - 1];
		if (
			word.role === "emphasis" &&
			word.fold?.kind !== "repeats" &&
			previous &&
			!previous.punctuated
		) {
			upos.set(word, "PART");
		}
	});
}

/**
 * Emphasis on a function word (lon a) goes to the word it marks, since
 * function words have no dependents in UD. Emphasis ending the sentence (sina
 * ken kama a) is on the whole of it, or on the last clause, if clauses are
 * joined (ale li pona tawa mi, mi pilin pona mute a!).
 */
function raiseEmphasis(
	info: Analysis,
	root: Word,
	lastClause: Word | undefined,
) {
	for (const i of info.values()) {
		const head = i.head && info.get(i.head);
		if (
			i.deprel === "discourse" &&
			head?.head &&
			FUNCTION.has(head.deprel!)
		) {
			i.head = head.head;
		}
	}
	const last = Math.max(...[...info.keys()].map((w) => w.position));
	for (const [word, i] of info) {
		if (
			word.role === "emphasis" &&
			word.position === last &&
			word !== root
		) {
			i.head = lastClause ?? root;
		}
	}
}

/**
 * A degree on a preposition (sama lili mi "a little like me") modifies the
 * phrase, so it goes on the object, as English right in right after the show
 * does.
 */
function raiseDegrees(info: Analysis) {
	for (const [word, i] of info) {
		const object = i.head && info.get(i.head)!.head;
		if (word.role === "degree" && object) i.head = object;
	}
}

/**
 * A determiner can't head a pi group (pi ale), since determiners have no
 * dependents: there it is the pronoun "everything", "nothing" or "this" (pi
 * ale, pi ala, pi ni).
 */
function pronounsHeadingPi(info: Analysis, upos: Map<Word, string>) {
	for (const [word, i] of info) {
		if (word.role !== "regrouper" || upos.get(i.head!) !== "DET") continue;
		const head = i.head!;
		upos.set(head, "PRON");
		const headInfo = info.get(head)!;
		if (headInfo.deprel === "det") headInfo.deprel = "nmod";
	}
}

/**
 * tu as a predicate is the number: ante li tu taso "the differences are only
 * two", nasin li kama tu, with any number words after it part of the numeral
 * (li tu wan "are three"). Not after o (mi en sina o tu "let's split") or a
 * preverb like wile, where it is the verb "divide".
 */
function countingPredicates(info: Analysis, upos: Map<Word, string>) {
	for (const [word, i] of info) {
		if (word.lower !== "tu" || i.slot !== "intransitive") continue;
		if (upos.get(word) !== "VERB") continue;
		const own = [...info].filter(([, d]) => d.head === word);
		const numerals = own
			.filter(([w, d]) => d.slot === "modifier" && isNumberWord(w))
			.map(([w]) => w)
			.sort((a, b) => a.position - b.position)
			.filter((w, k) => w.position === word.position + 1 + k);
		if (own.some(([w]) => w.role === "deontic_marker")) continue;
		if (
			i.deprel === "xcomp" &&
			i.head!.lower !== "kama" &&
			numerals.length === 0
		) {
			continue;
		}
		upos.set(word, "NUM");
		for (const w of numerals) {
			upos.set(w, "NUM");
			info.get(w)!.deprel = "compound";
		}
	}
}

/**
 * Consecutive number words modifying a noun form one additive numeral (tu wan
 * "three"): the first is nummod and the rest are compound on it, as in UD
 * Czech (dvacet dva).
 */
function groupNumerals(info: Analysis, upos: Map<Word, string>) {
	const modifiers = Map.groupBy(
		[...info]
			.filter(
				([w, i]) =>
					i.slot === "modifier" &&
					w.role === "content" &&
					i.head &&
					i.deprel !== "appos",
			)
			.sort(([a], [b]) => a.position - b.position),
		([, i]) => i.head!,
	);
	for (const [head, entries] of modifiers) {
		const words = entries.map(([w]) => w);
		if (!["NOUN", "PROPN", "PRON"].includes(upos.get(head)!)) continue;
		for (const run of adjacentRuns(words, isNumberWord).filter(isNumeral)) {
			run.forEach((word, k) => {
				upos.set(word, "NUM");
				Object.assign(
					info.get(word)!,
					k === 0
						? { deprel: "nummod" }
						: { head: run[0], deprel: "compound" },
				);
			});
		}
	}
}

/**
 * A number on nanpa as a head is ordinal too: nanpa wan la "firstly", ona li
 * nanpa tu "she is second". So is the rest of an ordinal numeral (nanpa tu
 * wan).
 */
function markOrdinals(info: Analysis) {
	for (const i of info.values()) {
		if (i.deprel === "nummod" && i.head?.lower === "nanpa") {
			i.ordinal = true;
		}
	}
	for (const i of info.values()) {
		if (i.deprel === "compound" && i.head && info.get(i.head)!.ordinal) {
			i.ordinal = true;
		}
	}
}

/** The UD tokens, from what is known about the words. */
function emit(
	tokens: readonly string[],
	info: Analysis,
	upos: Map<Word, string>,
	root: Word,
): UDToken[] {
	const byPosition = new Map([...info.keys()].map((w) => [w.position, w]));
	const id = (word: Word) => word.position + 1;
	// The word whose fold each later word of a fold is in.
	const foldOf = new Map<number, Word>();
	for (const word of info.keys()) {
		for (const w of word.fold?.words ?? []) foldOf.set(w.position, word);
	}

	// `word`'s tags and features, which `like` gives if they're another's.
	const wordToken = (
		form: string,
		position: number,
		word: Word,
		head: number,
		deprel: string,
		like = word,
	): UDToken => {
		const tag = upos.get(like)!;
		return {
			id: position + 1,
			form,
			lemma: lemmaOf(form, tag === "PROPN"),
			upos: tag,
			xpos: "_",
			feats: featsOf(word, tag, info.get(like)!),
			head,
			deprel,
			misc: {},
		};
	};

	return tokens.map((form, position): UDToken => {
		const word = byPosition.get(position);
		if (word) {
			const i = info.get(word)!;
			return wordToken(
				form,
				position,
				word,
				i.head ? id(i.head) : 0,
				i.deprel!,
			);
		}

		const first = foldOf.get(position);
		if (!first) return skipped(form, position, byPosition, id(root));
		const { kind } = first.fold!;
		// "X ala X": ala negates the first X, like any ala after a word, and
		// the repeated X is coordinated with it.
		if (kind === "question" && position === first.position + 1) {
			return {
				id: position + 1,
				form,
				lemma: "ala",
				upos: "ADV",
				xpos: "_",
				feats: { Polarity: "Neg" },
				head: id(first),
				deprel: "advmod",
				misc: {},
			};
		}
		// Tagged like the first word, but with features of its own (mi/sina).
		const self: Word = {
			...first,
			text: form,
			lower: form.toLowerCase(),
			position,
		};
		return wordToken(
			form,
			position,
			self,
			id(first),
			FOLD_RELATIONS[kind],
			first,
		);
	});
}

// How the later words of a fold depend on its first: "X/Y/Z" is coordinated
// as with anu, and a name of several words (jan Ke Tami) is held together by
// flat on its first word, which is compound on the word before it.
const FOLD_RELATIONS: Record<Fold["kind"], string> = {
	alternatives: "conj",
	question: "conj",
	repeats: "compound:redup",
	name: "flat",
};

/**
 * A sentence of only ala, ala ala! "no, no!", is one interjection repeated,
 * like a a a: the first ala is the root and the rest compound:redup on it.
 */
function markRepeatedNo(result: UDToken[]) {
	const words = result.filter((t) => t.upos !== "PUNCT");
	if (words.length < 2 || !words.every((t) => t.lemma === "ala")) return;
	const [first, ...rest] = words as [UDToken, ...UDToken[]];
	const feats = { Polarity: "Neg" };
	Object.assign(first, { upos: "INTJ", feats, head: 0, deprel: "root" });
	for (const t of rest) {
		Object.assign(t, {
			upos: "INTJ",
			feats,
			head: first.id,
			deprel: "compound:redup",
		});
	}
}

// A numeral in nasin nanpa pona, written in capitals: A ale 100, M mute 20,
// L luka 5, T tu 2, W wan 1 (MLLTT is 32).
const NNP_NUMERAL = /^[AMLTW]+$/;

/**
 * After nanpa, or #, which stands for it, a nasin nanpa pona numeral is an
 * ordinal NUM (sike #MLLTT "year 32", nanpa LA "105th"), not a name: nummod
 * where a name would be compound, with # on it as punctuation.
 */
function markNnpNumerals(result: UDToken[]) {
	result.forEach((t, i) => {
		const sign = result[i - 1];
		const nanpa = sign?.lemma === "nanpa";
		if ((sign?.form !== "#" && !nanpa) || !NNP_NUMERAL.test(t.form)) return;
		Object.assign(t, {
			upos: "NUM",
			feats: { NumType: "Ord" },
			deprel: ["compound", "flat"].includes(t.deprel)
				? "nummod"
				: t.deprel,
		});
		// The number of nanpa, as digits are (tenpo mun nanpa LTW).
		if (nanpa) Object.assign(t, { head: sign.id, deprel: "nummod" });
		else Object.assign(sign, { head: t.id, deprel: "punct" });
	});
}

/**
 * Converts a parenthetical, which the sentence was parsed without, and
 * attaches it: a clause as parataxis on the root, anything else as appos on
 * the noun phrase before it. Alternatives split by slashes (wile/alasa/awen)
 * are coordinated.
 */
function attachParenthetical(
	result: UDToken[],
	tokens: readonly string[],
	{ open, segments }: Parenthetical,
) {
	// Before the parenthetical's own root is copied in.
	const root = result.findIndex((t) => t.head === 0);
	const heads = segments.flatMap((segment) => {
		const head = convertSegment(result, tokens, segment);
		return head === undefined ? [] : [head];
	});
	if (heads.length === 0) return;
	const [first, ...rest] = heads as [number, ...number[]];
	for (const p of rest) {
		Object.assign(result[p]!, { head: first + 1, deprel: "conj" });
	}

	const marker = result.find(
		(t) => t.head === first + 1 && t.deprel === "case",
	)?.lemma;
	let attachment: Pick<UDToken, "head" | "deprel">;
	if (result[first]!.upos === "INTJ") {
		// mi moku (a): emphasis on the sentence.
		attachment = { head: root + 1, deprel: "discourse" };
	} else if (isClause(result, first)) {
		attachment = { head: root + 1, deprel: "parataxis" };
	} else if (marker === "o") {
		// (ilo Tani o)
		attachment = { head: root + 1, deprel: "vocative" };
	} else if (marker !== undefined && prepositions.has(marker)) {
		// (lon tenpo pini) is an adjunct of the predicate, or of a noun that
		// stands alone. But it is on the noun before it when it would
		// otherwise cross another arc, as between coordinated nouns: ma
		// Sakala (tan “Sahara”) anu ma seli suli.
		const anchor = crossesArc(result, first, root)
			? nounPhraseBefore(result, open)
			: undefined;
		const nominal = NOMINAL.includes(result[root]!.upos);
		attachment =
			anchor === undefined
				? { head: root + 1, deprel: nominal ? "nmod" : "obl" }
				: { head: anchor + 1, deprel: "nmod" };
	} else {
		const anchor = nounPhraseBefore(result, open);
		attachment =
			anchor === undefined
				? { head: root + 1, deprel: "parataxis" }
				: { head: anchor + 1, deprel: "appos" };
	}
	Object.assign(result[first]!, attachment);
}

/**
 * Whether an arc between the words at `a` and `b` would cross one between
 * other words. Punctuation is left out, as it is attached later.
 */
function crossesArc(result: UDToken[], a: number, b: number): boolean {
	const [start, end] = [Math.min(a, b), Math.max(a, b)];
	const inside = (i: number) => i > start && i < end;
	const outside = (i: number) => i < start || i > end;
	return result.some((t, i) => {
		if (t.head === 0 || t.upos === "PUNCT") return false;
		const head = t.head - 1;
		return (inside(i) && outside(head)) || (outside(i) && inside(head));
	});
}

const FUNCTION = new Set(["case", "mark", "aux", "cc"]);

const NOMINAL = ["NOUN", "PROPN", "PRON", "NUM", "X"];

/** Whether the word at `head` heads a clause, with a subject or li or o. */
function isClause(result: UDToken[], head: number): boolean {
	return result.some(
		(t) =>
			t.head === head + 1 && ["nsubj", "aux", "advcl"].includes(t.deprel),
	);
}

/**
 * Converts `segment` in place and returns the position of its head, or
 * undefined if it holds no words (like "(1886)"). Toki Pona is parsed;
 * foreign text, or text that doesn't parse, is headed by its first word.
 */
function convertSegment(
	result: UDToken[],
	tokens: readonly string[],
	{ positions, content, foreign, parse, object }: Segment,
): number | undefined {
	if (content.length === 0) return undefined;

	if (!foreign) {
		const whole = parse && convertAlone(parse, tokens);
		// A sentence can't be a bare preposition phrase, so (lon tenpo pini)
		// would parse as a noun phrase headed by lon.
		if ((!whole || !isClause(whole.tokens, whole.root)) && object?.parse) {
			const { preposition } = object;
			const converted = convertAlone(object.parse, tokens);
			copy(
				result,
				converted.tokens,
				positions.filter((p) => p > preposition),
			);
			const form = tokens[preposition]!;
			Object.assign(result[preposition]!, {
				lemma: form.toLowerCase(),
				upos: "ADP",
				feats: {},
				head: converted.root + 1,
				deprel: "case",
			});
			return converted.root;
		}
		if (whole) {
			copy(result, whole.tokens, positions);
			return whole.root;
		}
	}

	const head = content[0]!;
	const capital = (form: string) =>
		isWord(form) && form !== form.toLowerCase();
	// A foreign name (Alan Turing) is PROPN held together by flat like other
	// names; other foreign text is X held together by flat:foreign.
	const name = foreign && content.every((p) => capital(tokens[p]!));
	for (const p of content) {
		const form = tokens[p]!;
		const upos = foreign
			? name
				? "PROPN"
				: "X"
			: capital(form) && p !== head
				? "PROPN"
				: lexicalUpos(form.toLowerCase());
		Object.assign(result[p]!, {
			lemma: upos === "PROPN" || foreign ? form : form.toLowerCase(),
			upos,
			feats: foreign ? { Foreign: "Yes" } : {},
			head: head + 1,
			deprel: !foreign ? "dep" : name ? "flat" : "flat:foreign",
		});
	}
	return head;
}

/** Converts a parse of part of `tokens` as a sentence of its own. */
function convertAlone(
	parsed: Result,
	tokens: readonly string[],
): { tokens: UDToken[]; root: number } {
	const converted = convert(parsed.tree, tokens);
	// Brackets inside brackets: (nimi Nijon: "Atu" (Hatsu)).
	for (const parenthetical of parsed.parentheticals) {
		attachParenthetical(converted, tokens, parenthetical);
	}
	return {
		tokens: converted,
		root: converted.findIndex((t) => t.head === 0),
	};
}

function copy(result: UDToken[], from: UDToken[], positions: number[]) {
	for (const p of positions) result[p] = from[p]!;
}

/**
 * The head of the noun phrase ending just before `position`, if a noun
 * phrase ends there: the word before, raised past the modifiers it is part
 * of, but not out of a pi phrase.
 */
function nounPhraseBefore(
	result: UDToken[],
	position: number,
): number | undefined {
	let i = position - 1;
	// Past punctuation, markers like la and emphasis: open la (2001), jan tu a
	// (jan wan lon sewi pi jan ante).
	const marker = ["PUNCT", "ADP", "SCONJ", "CCONJ", "PART", "AUX"];
	while (i >= 0 && marker.includes(result[i]!.upos)) i--;
	if (i < 0) return undefined;
	const word = ["amod", "compound", "flat", "det", "nummod", "advmod"];
	// The highest nominal on the way: in li musi Soki (Shogi), the predicate
	// musi is ADJ, so the name is.
	let nominal: number | undefined;
	for (;;) {
		const t = result[i]!;
		if (NOMINAL.includes(t.upos)) nominal = i;
		const pi = result.some((c) => c.head === i + 1 && c.deprel === "mark");
		if (t.head === 0) break;
		if (!word.includes(t.deprel) && !(t.deprel === "nmod" && !pi)) break;
		// Not to a head after the parenthetical, which appos can't have: in
		// sama lili [sama] sike, lili modifies the phrase of sike.
		if (t.head - 1 > position) break;
		i = t.head - 1;
	}
	return nominal;
}

/**
 * Modifiers whose words, with their own dependents, are exactly what a pair
 * of quotation marks right after the head encloses: “pakala” in nimi
 * “pakala”, toki in nimi “toki pona”. Punctuation can end the quotation: nimi
 * “ali.”
 */
function mentions(info: Map<Word, Info>, tokens: readonly string[]): Word[] {
	const dependents = Map.groupBy(
		[...info].filter(([, i]) => i.head),
		([, i]) => i.head!,
	);
	const span = (word: Word): number[] => [
		word.position,
		...(word.fold?.words ?? []).map((w) => w.position),
		...(dependents.get(word) ?? []).flatMap(([w]) => span(w)),
	];
	return [...info]
		.filter(([word, i]) => {
			if (i.slot !== "modifier" || !i.head || word.role !== "content") {
				return false;
			}
			const positions = span(word).sort((a, b) => a - b);
			const first = positions[0]!;
			const last = positions.at(-1)!;
			const open = tokens[first - 1] ?? "";
			const next = tokens[last + 1] ?? "";
			const close = SENTENCE_END.test(next) ? tokens[last + 2] : next;
			return (
				last - first === positions.length - 1 &&
				QUOTES.has(open) &&
				PAIRS[open] === close &&
				i.head.position < first - 1
			);
		})
		.map(([word]) => word);
}

const SENTENCE_END = /^[.,!?…:;]+$/;

/**
 * Phrases in quotation marks right after the word they modify: “toki pona” in
 * nimi “toki pona”, “ma pi lon ala” in kalama musi pi nimi “ma pi lon ala”.
 * The grammar makes each of their words and pi phrases a modifier of `head`,
 * but all but the first belong to the first.
 */
function quotedPhrases(
	info: Analysis,
	tokens: readonly string[],
): { head: Word; first: Word; rest: Word[] }[] {
	const ordered = [...info.keys()].sort((a, b) => a.position - b.position);
	const closing = new Set<number>();
	return tokens.flatMap((mark, open) => {
		if (!QUOTES.has(mark) || closing.has(open)) return [];
		const close = tokens.indexOf(PAIRS[mark]!, open + 1);
		if (close === -1) return [];
		closing.add(close);
		const enclosed = new Set(
			ordered.filter((w) => w.position > open && w.position < close),
		);
		const [first, ...rest] = [...enclosed].filter(
			(w) => !enclosed.has(info.get(w)!.head!),
		);
		const head = first && info.get(first)!.head;
		if (
			!head ||
			rest.length === 0 ||
			first !== [...enclosed][0] ||
			first.role !== "content" ||
			![first, ...rest].every((w) => {
				const i = info.get(w)!;
				return i.slot === "modifier" && i.head === head;
			}) ||
			head.position > open ||
			// nanpa "tu wan" is an ordinary numeral.
			head.lower === "nanpa"
		) {
			return [];
		}
		return [{ head, first, rest }];
	});
}

/**
 * nanpa and the open or pini right after it, where both modify the same word.
 * Together they are like an ordinal number: tenpo nanpa pini "the last time",
 * like tenpo nanpa wan "the first time".
 */
function ordinalWords(info: Analysis): [Word, Word][] {
	const at = new Map([...info.keys()].map((w) => [w.position, w]));
	return [...info].flatMap(([word, i]): [Word, Word][] => {
		const nanpa = at.get(word.position - 1);
		return ["open", "pini"].includes(word.lower) &&
			nanpa?.lower === "nanpa" &&
			i.slot === "modifier" &&
			info.get(nanpa)!.slot === "modifier" &&
			info.get(nanpa)!.head === i.head
			? [[nanpa, word]]
			: [];
	});
}

function mentionUpos(word: Word): string {
	const text = word.lower;
	if (word.name) return "PROPN";
	if (isDigits(text)) return "NUM";
	if (text in PRONOUNS || ["ale", "ali", "ala"].includes(text)) {
		return "PRON";
	}
	return "NOUN";
}

/** Everything that modifies the head of `phrase`, itself or with others. */
function phraseModifiers(phrase: Tree): Tree[] {
	const modifiers: Tree[] = [];
	let at = phrase;
	// The phrase before la is wrapped in a subject.
	while (
		at.type === "phrase" &&
		(at.label === "phrase" || at.label === "subject")
	) {
		const head = at.head;
		modifiers.push(
			...at.children.filter((_, i) => i !== head).flatMap(members),
		);
		at = at.children[head!]!;
	}
	return modifiers;
}

/**
 * Whether the head of `phrase`, the phrase after pi, has a modifier that
 * makes it a noun: one that isn't a degree (pi pona mute), or a sense of an
 * adjective (pi pona lukin).
 */
function gradesNoun(phrase: Tree): boolean {
	const head = headWord(phrase);
	const adjective = classesOf(head.lower)[0] === "ADJECTIVE";
	return phraseModifiers(phrase).some((modifier) => {
		const word = headWord(modifier);
		const text = word.lower;
		if (word.role !== "content" || GRADERS.has(text)) return false;
		// ale grades a quality, "complete goodness" in jan pi pona ale, but
		// counts things: pi kule ale "of all colors".
		if (adjective && (text === "ale" || text === "ali")) return false;
		return !(adjective && SENSES.has(text));
	});
}

/**
 * Whether `phrase`, a whole sentence, names a thing although its head is an
 * adjective: with a modifier that would be a noun or pronoun on a noun (ante
 * tenpo "change of time", mute pi tenpo mun). Not after punctuation (pona, mi
 * lon tomo), or for prepositions (pona tawa sina "goodbye"), numbers (mute
 * luka), or colors, which a noun makes more exact: laso kasi "plant green".
 */
function namesThing(phrase: Tree): boolean {
	const head = headWord(phrase);
	if (
		COLORS.has(head.lower) ||
		["ala", "ale", "ali", "lon"].includes(head.lower)
	)
		return false;
	const all = words(phrase);
	if (all.slice(0, -1).some((w) => w.punctuated)) return false;
	if (all.some((w) => w !== head && prepositions.has(w.lower))) return false;
	return phraseModifiers(phrase).some((modifier) => {
		const word = headWord(modifier);
		return (
			word.role === "content" &&
			!word.name &&
			!isNumberWord(word) &&
			// ken sona "can know" is a preverb and its verb.
			!(
				modifier.type === "word" &&
				hasClass(head.lower, "PRE-VERB") &&
				hasClass(word.lower, "VERB")
			) &&
			["NOUN", "PRON"].includes(modifierUpos(word, "NOUN", false, false))
		);
	});
}

/**
 * Whether `word` can head a noun phrase: a noun, or a verb as its action
 * (kama "arrival").
 */
function canBeNominal(word: Word): boolean {
	const classes = classesOf(word.lower);
	return (
		!word.name &&
		!isDigits(word.text) &&
		!(word.lower in PRONOUNS) &&
		// pi ale ni is the pronoun "all of this", as pi ale is.
		!["ale", "ali", "ala"].includes(word.lower) &&
		classes.some((c) => ["NOUN", "VERB", "PRE-VERB"].includes(c))
	);
}

/** Whether the lexicon gives `word` only verb senses (wile, pana). */
function onlyVerb(word: Word): boolean {
	const classes = classesOf(word.lower);
	return (
		!word.name &&
		classes.length > 0 &&
		classes.every((c) => c === "VERB" || c === "PRE-VERB")
	);
}

/** Whether the lexicon gives `word` a noun sense. */
function canBeNoun(word: Word): boolean {
	return !word.name && hasClass(word.lower, "NOUN");
}

/** A word's UPOS from its first sense in the lexicon, out of context. */
function lexicalUpos(word: string): string {
	if (isDigits(word)) return "NUM";
	const tags: Record<string, string> = {
		NOUN: "NOUN",
		ADJECTIVE: "ADJ",
		VERB: "VERB",
		"PRE-VERB": "VERB",
		PREPOSITION: "ADP",
		NUMBER: "NUM",
		PRONOUN: "PRON",
		INTERJECTION: "INTJ",
		PARTICLE: "PART",
	};
	return tags[classesOf(word)[0] ?? ""] ?? "X";
}

function lemmaOf(form: string, name: boolean): string {
	if (!name) return form.toLowerCase();
	// A shouted name is the name: KUNTULI is Kuntuli, but ISO and SCP are
	// acronyms.
	if (
		/^\p{Lu}{4,}$/u.test(form) &&
		TOKI_PONA_SHAPE.test(form.toLowerCase())
	) {
		return form[0] + form.slice(1).toLowerCase();
	}
	return form;
}

/**
 * Whether `word` is capitalized and not a Toki Pona word, so that the capital
 * isn't only the spelling of a sentence's first word. Not a shout (MUUUUU).
 */
const isUnknownName = (word: Word) =>
	/^\p{Lu}\p{Ll}/u.test(word.text) && classesOf(word.lower).length === 0;

const TOKI_PONA_SHAPE =
	/^(?!.*(?:ji|ti|wo|wu|nn|nm))(?:[jklmnpstw]?[aeiou]n?)+$/;

const isNumberWord = (word: Word) => word.lower in NUMBER_VALUES;

/**
 * Whether number words form one numeral: at least two words, never
 * increasing in value, with at least one of wan, tu or luka, so that "mute
 * mute" stays "very many".
 */
function isNumeral(run: Word[]): boolean {
	const values = run.map((w) => NUMBER_VALUES[w.lower]!);
	return (
		run.length > 1 &&
		values.every((v, k) => k === 0 || v <= values[k - 1]!) &&
		values.some((v) => v <= 5)
	);
}

/**
 * Runs of more than one word at adjacent positions among `words`, which are
 * in order, that all satisfy `test`.
 */
function adjacentRuns(words: Word[], test: (word: Word) => boolean): Word[][] {
	const runs: Word[][] = [];
	let previous: Word | undefined;
	for (const word of words) {
		if (!test(word)) {
			previous = undefined;
			continue;
		}
		if (previous?.position === word.position - 1) runs.at(-1)!.push(word);
		else runs.push([word]);
		previous = word;
	}
	return runs.filter((run) => run.length > 1);
}

/**
 * The `e` phrases, among objects joined by repeated `e`, that start a clause
 * with the verb gapped: those with their own preposition phrase, when an
 * object before the last has one too. A preposition phrase only on the last
 * object is shared by all of them (mi pana e kili e telo tawa sina).
 */
function gappedObjects(tree: Tree): Set<Tree> {
	const gapped = new Set<Tree>();
	if (tree.type !== "phrase" || tree.label !== "& objects") return gapped;
	const own = (object: Tree) =>
		object.type === "phrase" &&
		object.children.some(
			(c) =>
				c.type === "phrase" &&
				(c.label === "preposition_phrase" ||
					c.label === "& prepositions"),
		);
	if (!tree.children.slice(0, -1).some(own)) return gapped;
	for (const object of tree.children.slice(1)) {
		if (object.type === "phrase" && own(object)) {
			gapped.add(
				object.children.find(
					(c) => c.type === "phrase" && c.label === "e",
				)!,
			);
		}
	}
	return gapped;
}

/**
 * Whether predicate `index` of `& predicates` is an option, after anu, for
 * the complement of the first predicate's preverb: in mi ken pimeja anu walo,
 * walo is an option for pimeja, not for ken pimeja. A preverb of its own
 * (ken pimeja anu ken walo) and anu seme keep the option on the first
 * predicate.
 */
function sharesPreverb(tree: Phrase, index: number): boolean {
	if (tree.label !== "& predicates" || index === 0) return false;
	const option = tree.children[index]!;
	const first = tree.children[0]!;
	if (option.type !== "phrase" || first.type !== "phrase") return false;
	const [marker, content] = option.children;
	return (
		marker?.type === "word" &&
		marker.role === "disjunct_marker" &&
		!(content?.type === "phrase" && content.label === "preverb_phrase") &&
		headWord(option).lower !== "seme" &&
		first.children[first.head!]?.type === "phrase" &&
		(first.children[first.head!] as Phrase).label === "preverb_phrase"
	);
}

/** Children of a headless group each depend on the enclosing phrase's head. */
function members(tree: Tree): Tree[] {
	return tree.type === "phrase" && tree.head === null
		? tree.children.flatMap(members)
		: [tree];
}

/**
 * The context of child `index` of `parent`. A `pi` phrase's head is tagged
 * like a bare modifier would be.
 */
function dependentContext(
	parent: Phrase,
	index: number,
	context: Context,
): Context {
	if (isModifier(parent, index)) return { ...context, slot: "modifier" };
	// A clause's dependents are its subjects, which can be bare words (sina o ...).
	if (parent.label.startsWith("clause_"))
		return { ...context, slot: "nominal" };
	return context;
}

function relation(parent: Phrase, child: Tree, dependent: Word): string {
	const kind = child.type === "word" ? child.role : child.label;
	switch (dependent.role) {
		case "indicative_marker":
		case "deontic_marker":
			return "aux";
		case "object_marker":
		case "vocative_marker":
		case "preposition":
			return "case";
		case "regrouper":
			return "mark";
		case "context_marker":
			return parent.label === "context_clause" ? "mark" : "case";
		case "subject_marker":
		case "disjunct_marker":
			return "cc";
		case "negator":
		case "degree":
			return "advmod";
		case "emphasis":
			return "discourse";
		case "sentence_starter":
			return STARTERS[dependent.lower]?.deprel ?? "discourse";
	}

	// Clauses joined by punctuation: coordinated after taso or anu, otherwise
	// side by side, as in a run-on sentence.
	if (parent.label === "& clauses") {
		// Past a vocative: soweli Mansamu o, taso sina wile toki.
		let clause = child;
		while (clause.type === "phrase" && clause.label === "main") {
			clause = clause.children[clause.head!]!;
		}
		const [first] = words(clause);
		return first?.role === "sentence_starter" &&
			STARTERS[first.lower]?.deprel === "cc"
			? "conj"
			: "parataxis";
	}
	if (parent.label.startsWith("clause_")) return "nsubj";
	switch (kind) {
		case "subject":
			return parent.label === "& subjects" ? "conj" : "nsubj";
		case "predicate":
		case "option":
			return "conj";
		case "e":
			return "obj";
		case "preposition_phrase":
			// nasin usawi lon lipu ni li sin
			return parent.label === "subject" ? "nmod" : "obl";
		case "context_phrase":
			return "obl";
		case "context_clause":
			return "advcl";
		case "vocative":
			return "vocative";
		case "pi":
			return "mod";
		case "ordinal":
			return "nmod"; // nanpa heads it, like Vietnamese thứ
	}
	if (parent.label === "ordinal") return "nummod";
	if (parent.label === "preverb_phrase") return "xcomp";
	if (parent.label === "number") return "compound";
	if (parent.label === "phrase") return "mod";
	return "dep";
}

/** UPOS of a word that isn't a modifier. */
function uposOf(word: Word, info: Info): string {
	const text = word.lower;
	switch (word.role) {
		case "content":
			break;
		case "number":
			return "NUM";
		case "emphasis":
			return "INTJ";
		case "negator":
		case "degree":
			return "ADV";
		case "preverb":
			return "VERB";
		case "preposition":
		case "object_marker":
		case "vocative_marker":
			return "ADP";
		case "ordinal_marker":
			return "NOUN";
		case "regrouper":
			return "PART";
		case "context_marker":
			return info.deprel === "mark" ? "SCONJ" : "ADP";
		case "subject_marker":
		case "disjunct_marker":
			return "CCONJ";
		case "indicative_marker":
		case "deontic_marker":
			return "AUX";
		case "sentence_starter":
			// An item number, as list numbers are in UD English.
			if (isDigits(text)) return "NUM";
			return STARTERS[text]?.upos ?? "INTJ";
	}
	if (word.quoted) return "NOUN";
	if (word.name) return "PROPN";
	if (isDigits(text)) return "NUM";
	if (info.adverb) return "ADV";
	if (text in PRONOUNS) return "PRON";
	// ale "everything" and ala "nothing" heading a phrase are pronouns, as
	// English everything and nothing are, and as ni is a pronoun there but a
	// determiner as a modifier. Alone, they keep their first sense, so ala.
	// is still the answer "no".
	// So are ale and ali as predicates, as ni is: ijo li ale "things are
	// everything". ala there is "gone, absent", an adjective (kasi li ala
	// la), unless it heads a noun phrase.
	if (
		["ale", "ali", "ala"].includes(text) &&
		(info.slot === "nominal" ||
			(info.slot === "intransitive" &&
				(text !== "ala" || info.nominal))) &&
		!info.fragment
	) {
		return "PRON";
	}
	if (info.slot === "transitive") return "VERB";
	if (info.slot === "intransitive") {
		// A noun phrase is headed by a noun, whatever its senses: nasa
		// "strangeness" in ni li nasa ona.
		if (info.nominal && info.deprel !== "xcomp" && !(text in PRONOUNS)) {
			return "NOUN";
		}
		// The intransitive predicate keeps its lexical class: its first verb or
		// adjective sense, otherwise a noun or number. kama "come" is an event,
		// although Linku lists "arriving, coming" first.
		if (text === "kama") return "VERB";
		const classes = classesOf(text);
		// With a pi phrase, a predicate is a noun phrase, but a preverb's
		// complement stays a verb (mi wile ala toki pi kalama suli), and so
		// does the predicate of a person, who isn't a "feeling of fun": sina
		// pilin pi musi mute, o pilin pi suno seli.
		if (isNounPhrase(info) && classes.includes("NOUN")) return "NOUN";
		for (const c of classes) {
			if (c === "VERB" || c === "PRE-VERB") return "VERB";
			if (c === "ADJECTIVE") return "ADJ";
		}
		if (classes.includes("NOUN")) return "NOUN";
		if (classes.includes("NUMBER")) return "NUM";
		return "VERB";
	}
	// taso! is "but", as before a clause, not "only".
	if (info.fragment && text === "taso") return "CCONJ";
	// A name can be a sentence, like a title or an entry in a list: Kowinta.
	if (info.fragment && isUnknownName(word)) return "PROPN";
	// Alone, a word is tagged by its first sense: pona. is ADJ, jan. NOUN.
	// With a noun modifying it, it's a noun too: ante tenpo "change of time".
	if (info.fragment && !info.thing && classesOf(text)[0] === "ADJECTIVE") {
		return "ADJ";
	}
	return "NOUN";
}

/**
 * Whether `tree` is a phrase before la headed by an adjective or kin (pona la,
 * suli mute la, kin la). Its head is an adverb, "fortunately", "also", which
 * is obl like other phrases before la, as English "by now" is.
 */
function adjectivalContext(tree: Tree): boolean {
	if (tree.type !== "phrase" || tree.label !== "context_phrase") return false;
	// Not the object of a preposition (tan ni la).
	const phrase = tree.children[tree.head!]!;
	if (phrase.type === "phrase" && phrase.label === "preposition_phrase") {
		return false;
	}
	// A noun phrase, with a describing modifier or more than one part:
	// kama ante pi nasin kepeken en ni la "the change of ... and this".
	if (phrase.type === "phrase" && phrase.label.startsWith("&")) return false;
	if (gradesNoun(phrase)) return false;
	// Nor with a pi phrase: kama pi kala suli la "at the big fish's arrival".
	if (phraseModifiers(phrase).some(isNominalPi)) return false;
	const head = headWord(tree);
	const text = head.lower;
	// ale is the pronoun "everything" here too: ale la, ale ni la.
	if (text === "ale" || text === "ali") return false;
	return (
		!head.name &&
		!(text in PRONOUNS) &&
		(classesOf(text)[0] === "ADJECTIVE" || text === "kin")
	);
}

/**
 * UPOS of a content word or emphasis modifying a head tagged `headUpos`, which
 * is the predicate if `predicate`. `shape` if it describes a shape.
 */
function modifierUpos(
	word: Word,
	headUpos: string,
	predicate: boolean,
	shape: boolean,
): string {
	const text = word.lower;
	if (word.role === "emphasis") return "INTJ";
	// nimi „pi“ "the word pi"
	if (word.quoted) return "NOUN";
	if (word.name) return "PROPN";
	if (isDigits(text)) return "NUM";
	const verbal = ["VERB", "ADJ", "ADV"].includes(headUpos);
	// ala negates a predicate (mi moku ala, mi jan ala) like English not, and
	// a nominal (jan ala li kama) like no, a determiner.
	if (text === "ala") return verbal || predicate ? "ADV" : "DET";
	// Like English also, even and only, on any head: ona taso "only them".
	if (text === "kin" || text === "taso") return "ADV";
	if (verbal) return "ADV";
	if (text === "ni" || text === "seme") return "DET";
	if (text in PRONOUNS) return "PRON";
	// Like English one and two, and all.
	if (text === "wan" || text === "tu") return "NUM";
	if (text === "ale" || text === "ali") return "DET";
	if (shape) return "ADJ";
	// Modifiers are adjectives when the word can be one, otherwise its first
	// noun or number sense.
	const classes = classesOf(text);
	if (classes.includes("ADJECTIVE")) return "ADJ";
	for (const c of classes) {
		if (c === "NOUN") return "NOUN";
		if (c === "NUMBER") return "NUM";
	}
	return "ADJ";
}

function modifierRelation(upos: string): string {
	switch (upos) {
		case "ADJ":
			return "amod";
		case "NOUN":
		case "PRON": // possessors like tomo mi, as in Haitian Creole and Indonesian
			return "nmod";
		case "NUM":
			return "nummod";
		case "ADV":
			return "advmod";
		case "DET":
			return "det";
		case "PROPN":
			// A name can't stand without the word it modifies (ilo Siko, mi
			// toki Inli), like Vietnamese thành phố Lạng Sơn "city Lạng Sơn".
			return "compound";
		case "INTJ":
			return "discourse";
	}
	return "dep";
}

function featsOf(word: Word, upos: string, info: Info): Record<string, string> {
	const text = word.lower;
	if (word.role === "indicative_marker") return { Mood: "Ind" };
	if (word.role === "deontic_marker") {
		return { Mood: info.imperative ? "Imp" : "Opt" };
	}
	if (text === "ala") {
		return ["DET", "PRON"].includes(upos)
			? { PronType: "Neg" }
			: { Polarity: "Neg" };
	}
	if ((text === "ale" || text === "ali") && ["DET", "PRON"].includes(upos)) {
		return { PronType: "Tot" };
	}
	if (upos === "PRON") return { ...(PRONOUNS[text] ?? { PronType: "Prs" }) };
	if (upos === "DET") return { ...PRONOUNS[text] };
	if (upos === "NUM") {
		return { NumType: info.ordinal ? "Ord" : "Card" };
	}
	return {};
}

/**
 * The features of `token` in `tokens` as toUD gives them, for a token whose
 * UPOS or head was corrected by hand.
 */
export function featuresFor(
	token: UDToken,
	tokens: readonly UDToken[],
): Record<string, string> {
	const text = token.lemma.toLowerCase();
	switch (token.upos) {
		case "AUX":
			return text === "li"
				? { Mood: "Ind" }
				: { Mood: token.feats.Mood ?? "Opt" };
		case "X":
			return token.feats.Foreign ? { Foreign: "Yes" } : {};
		case "NUM": {
			// Ordinal under nanpa, past the other words of the numeral.
			let at: UDToken | undefined = token;
			while (at && ["compound", "flat"].includes(at.deprel)) {
				at = tokens[at.head - 1];
			}
			const ordinal =
				at?.deprel === "nummod" &&
				tokens[at.head - 1]?.lemma.toLowerCase() === "nanpa";
			return { NumType: ordinal ? "Ord" : "Card" };
		}
	}
	if (text === "ala") {
		return ["DET", "PRON"].includes(token.upos)
			? { PronType: "Neg" }
			: { Polarity: "Neg" };
	}
	if (
		(text === "ale" || text === "ali") &&
		["DET", "PRON"].includes(token.upos)
	) {
		return { PronType: "Tot" };
	}
	if (token.upos === "PRON" || token.upos === "DET") {
		return { ...PRONOUNS[text] };
	}
	return {};
}

/** A token the parser skipped: punctuation, a number, or a foreign word. */
function skipped(
	form: string,
	position: number,
	words: Map<number, Word>,
	rootId: number,
): UDToken {
	const token = {
		id: position + 1,
		form,
		lemma: form,
		xpos: "_",
		head: rootId,
		misc: {},
	};
	if (isDigits(form)) {
		// Attach to the word before, as in "kili 25".
		const before = Math.max(
			...[...words.keys()].filter((p) => p < position),
		);
		return {
			...token,
			upos: "NUM",
			feats: { NumType: "Card" },
			...(before === -Infinity
				? { deprel: "dep" }
				: { head: before + 1, deprel: "nummod" }),
		};
	}
	if (/^[^\p{L}\p{N}]+$/u.test(form)) {
		return { ...token, upos: "PUNCT", feats: {}, deprel: "punct" };
	}
	if (form.startsWith("@")) {
		return { ...token, upos: "PROPN", feats: {}, deprel: "dep" };
	}
	return { ...token, upos: "X", feats: { Foreign: "Yes" }, deprel: "dep" };
}

const QUOTES = new Set(Object.keys(QUOTE_PAIRS));

/**
 * Attaches punctuation as UD's guidelines describe, like Udapi's ud.FixPunct
 * but simpler: brackets and quotes to the head of what they enclose, other
 * punctuation to the conjunct right after it, or the phrase it ends, or else
 * the lowest word that dominates both its neighbors. Never so that arcs cross.
 */
function attachPunctuation(tokens: UDToken[]) {
	const n = tokens.length;
	const isPunct = (i: number) => tokens[i]!.upos === "PUNCT";
	const parent = (i: number) => tokens[i]!.head - 1;
	const root = tokens.findIndex((t) => t.head === 0);
	if (root === -1) return;

	const ancestors = (i: number) => {
		const chain = [i];
		while (parent(chain.at(-1)!) >= 0) chain.push(parent(chain.at(-1)!));
		return chain;
	};
	const leftmost = (x: number) => {
		for (let i = 0; i < n; i++) {
			if (!isPunct(i) && ancestors(i).includes(x)) return i;
		}
		return x;
	};
	const rightmost = (x: number) => {
		for (let i = n - 1; i >= 0; i--) {
			if (!isPunct(i) && ancestors(i).includes(x)) return i;
		}
		return x;
	};
	// Punctuation not placed yet still points at the root, so it's ignored.
	const done = new Set<number>();
	const crosses = (head: number, p: number) => {
		const lo = Math.min(head, p);
		const hi = Math.max(head, p);
		return tokens.some((t, j) => {
			if (j === p || t.head === 0 || (isPunct(j) && !done.has(j))) {
				return false;
			}
			const a = Math.min(j, parent(j));
			const b = Math.max(j, parent(j));
			return (a < lo && lo < b && b < hi) || (lo < a && a < hi && hi < b);
		});
	};
	const neighbor = (p: number, step: 1 | -1) => {
		let i = p + step;
		while (i >= 0 && i < n && isPunct(i)) i += step;
		return i >= 0 && i < n ? i : undefined;
	};
	// Whether only an item number or te, and punctuation, come before `p`.
	const onlyOpens = (p: number) =>
		tokens
			.slice(0, p)
			.every(
				(t, i) =>
					isPunct(i) ||
					(parent(i) === root &&
						(t.deprel === "discourse"
							? isDigits(t.form)
							: t.deprel === "mark" && t.lemma === "te")),
			);
	// The preferred head or the nearest of its ancestors that doesn't cross
	// an arc, otherwise the words next to the mark and their ancestors.
	const attach = (p: number, head: number) => {
		const candidates = [head, neighbor(p, -1), neighbor(p, 1)]
			.filter((i) => i !== undefined)
			.flatMap(ancestors);
		const chosen = candidates.find((c) => !crosses(c, p)) ?? head;
		tokens[p]!.head = chosen + 1;
		done.add(p);
	};

	// Paired punctuation: both marks go to the one enclosed word whose head
	// is outside them. A closing mark closes the nearest open mark it
	// matches, so nested pairs close inside out: in (jan (pona)), the first )
	// closes the second (. Marks that enclose more than one phrase don't
	// pair, and a mark that both opens and closes, like ', then opens instead:
	// in 'a, nimi 'lawa', the second ' opens 'lawa'.
	const open: number[] = [];
	for (let close = 0; close < n; close++) {
		const form = tokens[close]!.form;
		// A mark that both opens and closes only closes the innermost open
		// mark: in (龍が如く / "Yakuza"), the first " opens "Yakuza".
		const k =
			PAIRS[form] === form
				? open.length - 1
				: open.findLastIndex((o) => PAIRS[tokens[o]!.form] === form);
		if (k !== -1 && PAIRS[tokens[open[k]!]!.form] === form) {
			const start = open[k]!;
			const tops = [];
			for (let i = start + 1; i < close; i++) {
				if (isPunct(i)) continue;
				const h = parent(i);
				if (h < start || h > close) tops.push(i);
			}
			if (tops.length === 1) {
				attach(start, tops[0]!);
				attach(close, tops[0]!);
				open.length = k;
				continue;
			}
			open.splice(k, 1);
		}
		if (form in PAIRS) open.push(close);
	}

	for (let p = 0; p < n; p++) {
		if (!isPunct(p) || done.has(p)) continue;
		const left = neighbor(p, -1);
		const right = neighbor(p, 1);
		if (left === undefined || right === undefined) {
			attach(p, root);
			continue;
		}
		// An opening mark after an item number or te encloses the sentence,
		// even if it's closed in a later one: 19 ‘jan ni li mije lili sina…
		if (tokens[p]!.form in PAIRS && onlyOpens(p)) {
			attach(p, root);
			continue;
		}
		const above = ancestors(left);
		const path = ancestors(right);
		const common = path.find((i) => above.includes(i))!;
		// Before a conjunct or a joined clause, punctuation goes to it.
		const conjunct = path
			.slice(0, path.indexOf(common))
			.findLast(
				(i) =>
					["conj", "parataxis"].includes(tokens[i]!.deprel) &&
					leftmost(i) === right,
			);
		// After a phrase, such as a la phrase or a vocative, punctuation goes
		// to that phrase, as UD English does after fronted adverbials.
		const ended = above
			.slice(0, above.indexOf(common))
			.findLast((i) => rightmost(i) === left);
		// Before a vocative that ends the sentence (mi sona, ilo nanpa o), it
		// goes to the vocative.
		const vocative = path
			.slice(0, path.indexOf(common))
			.findLast(
				(i) =>
					tokens[i]!.deprel === "vocative" && leftmost(i) === right,
			);
		// Before la, it goes to the phrase or clause la ends (pali sama ni, la),
		// whose last word is then la itself.
		const marked =
			tokens[right]!.lemma === "la" &&
			["case", "mark"].includes(tokens[right]!.deprel) &&
			above.includes(parent(right))
				? parent(right)
				: undefined;
		attach(p, conjunct ?? vocative ?? marked ?? ended ?? common);
	}
}

function markSpaces(tokens: UDToken[], text: string) {
	let cursor = 0;
	for (const token of tokens) {
		const start = text.indexOf(token.form, cursor);
		if (start === -1) continue;
		cursor = start + token.form.length;
		if (cursor < text.length && !/\s/.test(text[cursor]!)) {
			token.misc.SpaceAfter = "No";
		}
	}
}

function field(values: Record<string, string>): string {
	const keys = Object.keys(values).sort((a, b) =>
		a.toLowerCase().localeCompare(b.toLowerCase()),
	);
	return keys.length ? keys.map((k) => `${k}=${values[k]}`).join("|") : "_";
}

/** Formats one sentence as CoNLL-U, with `comments` such as `text`. */
export function formatCoNLLU(
	tokens: readonly UDToken[],
	comments: Record<string, string> = {},
): string {
	const lines = Object.entries(comments).map(([k, v]) => `# ${k} = ${v}`);
	for (const t of tokens) {
		lines.push(
			[
				t.id,
				t.form,
				t.lemma,
				t.upos,
				t.xpos,
				field(t.feats),
				t.head,
				t.deprel,
				"_",
				field(t.misc),
			].join("\t"),
		);
	}
	return lines.join("\n") + "\n\n";
}
