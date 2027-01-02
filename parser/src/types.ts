export const phraseLabels = [
	"main",
	"vocative",
	"clause",
	"context_phrase",
	"context_clause",
	"clause_marked_subject",
	"clause_unmarked_subject",
	"clause_optative",
	"clause_imperative",
	"& clauses",
	"subject",
	"& subjects",
	"predicate",
	"& predicates",
	"preverb_phrase",
	"negated_preverb",
	"verb_phrase_transitive",
	"verb_phrase_intransitive",
	"verb_phrase_prepositional",
	"object_phrase",
	"e",
	"& objects",
	"preposition_phrase",
	"preposition_fragment",
	"negated_preposition",
	"degree_preposition",
	"& prepositions",
	"option",
	"& disjuncts",
	"phrase",
	"pi",
	"ordinal",
	"number",
	"emphasized",
] as const;

export type PhraseLabel = (typeof phraseLabels)[number];

export const wordRoles = [
	"content",
	"number",
	"emphasis",
	"negator", // ala
	"degree", // lili, mute on a preposition: sama lili mi
	"preverb",
	"preposition",
	"object_marker", // e
	"regrouper", // pi
	"ordinal_marker", // nanpa
	"context_marker", // la
	"subject_marker", // en
	"disjunct_marker", // anu
	"indicative_marker", // li
	"deontic_marker", // o
	"vocative_marker", // o
	"sentence_starter", // taso, anu, kin, n, a, te, and item numbers
] as const;

export type WordRole = (typeof wordRoles)[number];

export interface Word {
	type: "word";
	role: WordRole;
	text: string;
	/** `text` in lowercase. */
	lower: string;
	/** Index of the word's token in the input (see `Input`). */
	position: number;
	/** Character offset of the word in the input text, if the input was text. */
	offset?: number;
	/** Set for names: unofficial words, written with a capital. */
	name?: true;
	/** Set for a particle in quotation marks (nimi „pi“): a word mentioned. */
	quoted?: true;
	/** The other words this one stands for, if it stands for several. */
	fold?: Fold;
	/** Set when sentence punctuation follows the word. */
	punctuated?: true;
}

/**
 * Several words the parser reads as one, the first of them:
 * - `alternatives`: X/Y/Z, which behaves like X alone (wile/alasa/awen).
 * - `question`: X ala X, whose `ala` and repeated X follow.
 * - `repeats`: a run of a (a a a), one interjection, like laughter.
 * - `name`: a name of several words (jan Ke Tami).
 */
export interface Fold {
	kind: "alternatives" | "question" | "repeats" | "name";
	/** The words after the first. */
	words: { text: string; position: number }[];
}

export interface Phrase {
	type: "phrase";
	label: PhraseLabel;
	children: Tree[];
	/**
	 * Index of the head child, or `null` for a group whose children each
	 * depend on the enclosing phrase's head (e.g. several prepositional
	 * phrases after a verb).
	 */
	head: number | null;
}

export type Tree = Word | Phrase;
