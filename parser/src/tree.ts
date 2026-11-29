// Tree constructors used by grammar.ne, and helpers for reading trees.

import { isNumber, type Token } from "./lex.js";
import {
	phraseLabels,
	wordRoles,
	type Phrase,
	type PhraseLabel,
	type Tree,
	type Word,
	type WordRole,
} from "./types.js";

// The generated grammar is untyped, so catch typos when it loads.
function check<T extends string>(valid: readonly T[], value: string): T {
	if (!(valid as readonly string[]).includes(value)) {
		throw new Error(`Invalid label or role: ${value}`);
	}
	return value as T;
}

function phrase(
	label: PhraseLabel,
	children: Tree[],
	head: number | null,
): Phrase {
	return { type: "phrase", label, children, head };
}

/**
 * If the rule ends in an optional emphatic "a" (`WordEmphasis:?`)
 * and it is present, returns an `emphasized` phrase headed by the word instead of just the word.
 */
export function makeWord(roleName: string) {
	const role = check<WordRole>(wordRoles, roleName);
	return ([token, emphasis]: [Token, Word | null | undefined]): Tree => {
		const word: Word = {
			type: "word",
			role,
			text: token.written,
			position: token.position,
			...(token.offset !== undefined && { offset: token.offset }),
			...(token.type === "word_modifier_only" && { name: true }),
			...(token.quoted && { quoted: true }),
			...(token.question && { question: true }),
			...(token.alternatives && {
				alternatives: token.alternatives.map((a) => ({
					text: a.written,
					position: a.position,
				})),
			}),
			...(token.punctuated && { punctuated: true }),
			...(token.repeats && {
				repeats: token.repeats.map((a) => ({
					text: a.written,
					position: a.position,
				})),
			}),
		};
		return emphasis ? phrase("emphasized", [word, emphasis], 0) : word;
	};
}

/** A phrase whose children are the rule's symbols. */
export function makeNode(labelName: string, head: number | null) {
	const label = check<PhraseLabel>(phraseLabels, labelName);
	return (children: Tree[]) => phrase(label, children, head);
}

/** A phrase whose children are a repeated symbol (`X:+`). */
export function makeList(labelName: string, head: number | null) {
	const label = check<PhraseLabel>(phraseLabels, labelName);
	return ([children]: [Tree[]]) => phrase(label, children, head);
}

/** Like `makeList`, but a single item is returned as is. */
export function makeOptionalList(labelName: string, head: number | null) {
	const list = makeList(labelName, head);
	return ([children]: [Tree[]]): Tree =>
		children.length === 1 ? children[0]! : list([children]);
}

/**
 * For right-recursive coordination (`X -> Item X`): prepends `first` to
 * `rest`, flattening `rest` if it is the same kind of list. The first
 * conjunct is the head.
 */
export function makeCoordination(labelName: string) {
	const label = check<PhraseLabel>(phraseLabels, labelName);
	return ([first, rest]: [Tree, Tree]) =>
		phrase(
			label,
			rest.type === "phrase" && rest.label === label
				? [first, ...rest.children]
				: [first, rest],
			0,
		);
}

export function words(tree: Tree): Word[] {
	return tree.type === "word" ? [tree] : tree.children.flatMap(words);
}

/**
 * Builds the node with `build` only if sentence punctuation separates the
 * rule's two symbols (mi sona, ilo nanpa o), and otherwise rejects the rule.
 */
export function afterPause(build: (d: [Tree, Tree]) => Tree) {
	return (d: [Tree, Tree], _location: number, reject: object) =>
		words(d[0]).at(-1)!.punctuated ? build(d) : reject;
}

/**
 * Joins clauses (`X -> X Clause`) into one `& clauses` phrase headed by the
 * first.
 */
export function joinClauses([first, next]: [Tree, Tree]): Tree {
	const clauses =
		first.type === "phrase" && first.label === "& clauses"
			? first.children
			: [first];
	return phrase("& clauses", [...clauses, next], 0);
}

/** Builds the node with `build` unless the rule's last symbol is a number word. */
export function notNumber(build: (d: Tree[]) => Tree) {
	return (d: Tree[], _location: number, reject: object) => {
		const last = d.at(-1)!;
		return last.type === "word" && isNumber(last.text) ? reject : build(d);
	};
}

/** Follows head children down to the word that heads `tree`. */
export function headWord(tree: Tree): Word {
	while (tree.type === "phrase") {
		if (tree.head === null) {
			throw new Error(`'${tree.label}' has no head`);
		}
		tree = tree.children[tree.head]!;
	}
	return tree;
}

/** Whether child `index` of `parent` is a modifier of the phrase's head. */
export function isModifier(parent: Phrase | null, index: number): boolean {
	return parent?.label === "phrase" && parent.head !== index;
}
