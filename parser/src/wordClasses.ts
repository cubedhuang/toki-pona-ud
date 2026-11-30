/**
 * Word classes are based on those in Toki Pona: The Language of Good (2014)
 * with modifications based on definitions in Linku and widespread community adoption
 */

export const wordClasses = [
	"NOUN",
	"ADJECTIVE",
	"VERB",
	"PRE-VERB",
	"PREPOSITION",
	"PARTICLE",
	"NUMBER",
	"PRONOUN",
	"INTERJECTION",
] as const;

export type WordClass = (typeof wordClasses)[number];

export const lexicon: Record<string, readonly WordClass[]> = {
	a: ["INTERJECTION", "PARTICLE"],
	akesi: ["NOUN"],
	ala: ["ADJECTIVE", "NOUN", "PARTICLE", "NUMBER"],
	alasa: ["VERB", "PRE-VERB"],
	ale: ["ADJECTIVE", "NOUN", "NUMBER"],
	ali: ["ADJECTIVE", "NOUN", "NUMBER"], // variant of ale
	anpa: ["NOUN", "ADJECTIVE"],
	ante: ["ADJECTIVE", "VERB", "NOUN"],
	anu: ["PARTICLE"],
	awen: ["VERB", "PRE-VERB"],
	e: ["PARTICLE"],
	en: ["PARTICLE"],
	epiku: ["ADJECTIVE"],
	esun: ["VERB", "NOUN"],
	ijo: ["NOUN"],
	ike: ["ADJECTIVE", "NOUN"],
	ilo: ["NOUN"],
	insa: ["NOUN", "ADJECTIVE"],
	jaki: ["ADJECTIVE"],
	jan: ["NOUN"],
	jasima: ["VERB", "NOUN"],
	jelo: ["ADJECTIVE"],
	jo: ["VERB"],
	kala: ["NOUN"],
	kalama: ["VERB", "NOUN"],
	kama: ["ADJECTIVE", "VERB", "PRE-VERB"],
	kasi: ["NOUN"],
	ken: ["ADJECTIVE", "PRE-VERB", "NOUN", "VERB"], // ADJECTIVE > PRE-VERB
	kepeken: ["PREPOSITION"],
	kijetesantakalu: ["NOUN"],
	kili: ["NOUN"],
	kin: ["PARTICLE"],
	kipisi: ["VERB", "NOUN", "ADJECTIVE"],
	kiwen: ["NOUN"],
	ko: ["NOUN", "ADJECTIVE"],
	kon: ["NOUN"],
	ku: ["VERB", "ADJECTIVE"],
	kule: ["NOUN", "ADJECTIVE"],
	kulupu: ["NOUN"],
	kute: ["NOUN", "VERB"],
	la: ["PARTICLE"],
	lanpan: ["VERB"],
	lape: ["VERB", "NOUN"],
	laso: ["ADJECTIVE"],
	lawa: ["NOUN", "VERB"],
	leko: ["NOUN"],
	len: ["NOUN", "ADJECTIVE"],
	lete: ["ADJECTIVE", "VERB"],
	li: ["PARTICLE"],
	lili: ["ADJECTIVE", "NOUN"],
	linja: ["NOUN"],
	linluwi: ["NOUN", "VERB"],
	lipu: ["NOUN"],
	loje: ["ADJECTIVE"],
	lon: ["ADJECTIVE", "PREPOSITION"],
	luka: ["NOUN", "VERB", "NUMBER"],
	lukin: ["VERB", "ADJECTIVE", "NOUN", "PRE-VERB"],
	lupa: ["NOUN"],
	ma: ["NOUN"],
	majuna: ["ADJECTIVE"],
	mama: ["NOUN"],
	mani: ["NOUN"],
	meli: ["NOUN", "ADJECTIVE"],
	meso: ["NOUN", "ADJECTIVE"],
	mi: ["PRONOUN"],
	mije: ["NOUN", "ADJECTIVE"],
	misikeke: ["NOUN"],
	moku: ["VERB", "NOUN"],
	moli: ["NOUN", "ADJECTIVE", "VERB"],
	monsi: ["NOUN"],
	monsuta: ["NOUN", "ADJECTIVE"],
	mu: ["INTERJECTION"],
	mun: ["NOUN"],
	musi: ["NOUN", "ADJECTIVE", "VERB"],
	mute: ["ADJECTIVE", "NOUN", "NUMBER"],
	n: ["INTERJECTION"],
	namako: ["NOUN", "ADJECTIVE"],
	nanpa: ["NOUN", "PARTICLE"],
	nasa: ["ADJECTIVE"],
	nasin: ["NOUN"],
	nena: ["NOUN"],
	ni: ["ADJECTIVE", "PRONOUN"],
	nimi: ["NOUN"],
	nimisin: ["NOUN"],
	noka: ["NOUN"],
	o: ["PARTICLE"],
	oko: ["NOUN", "VERB", "ADJECTIVE", "PRE-VERB"], // "noun-primary" variant of lukin
	olin: ["VERB", "NOUN"],
	ona: ["PRONOUN"],
	open: ["VERB", "NOUN", "PRE-VERB"], // preverb by community usage
	pakala: ["ADJECTIVE", "NOUN"],
	pali: ["NOUN", "VERB"],
	palisa: ["NOUN"],
	pan: ["NOUN"],
	pana: ["VERB"],
	pi: ["PARTICLE"],
	pilin: ["NOUN", "VERB"],
	pimeja: ["ADJECTIVE"],
	pini: ["VERB", "ADJECTIVE", "NOUN", "PRE-VERB"], // preverb by community usage
	pipi: ["NOUN"],
	poka: ["NOUN", "ADJECTIVE"], // ADJECTIVE from, e.g., 'jan poka'
	poki: ["NOUN"],
	pona: ["ADJECTIVE", "NOUN"],
	pu: ["VERB", "ADJECTIVE"],
	sama: ["ADJECTIVE", "NOUN", "PREPOSITION"],
	seli: ["ADJECTIVE", "NOUN", "VERB"],
	selo: ["NOUN"],
	seme: ["PARTICLE", "PRONOUN"],
	sewi: ["NOUN", "ADJECTIVE"],
	sijelo: ["NOUN"],
	sike: ["NOUN"],
	sin: ["ADJECTIVE", "VERB"],
	sina: ["PRONOUN"],
	sinpin: ["NOUN"],
	sitelen: ["NOUN"],
	soko: ["NOUN"],
	sona: ["NOUN", "VERB", "PRE-VERB"],
	soweli: ["NOUN"],
	su: ["VERB", "ADJECTIVE"],
	suli: ["ADJECTIVE"],
	suno: ["NOUN"],
	supa: ["NOUN"],
	suwi: ["ADJECTIVE"],
	tan: ["PREPOSITION", "NOUN"],
	taso: ["ADJECTIVE", "PARTICLE"],
	tawa: ["NOUN", "VERB", "PREPOSITION"],
	telo: ["NOUN"],
	tenpo: ["NOUN"],
	toki: ["VERB", "NOUN"],
	tomo: ["NOUN"],
	tonsi: ["ADJECTIVE"],
	tu: ["NUMBER", "VERB"],
	unpa: ["NOUN", "VERB"],
	uta: ["NOUN"],
	utala: ["VERB", "NOUN"],
	walo: ["ADJECTIVE"],
	wan: ["NUMBER", "ADJECTIVE", "VERB"],
	waso: ["NOUN"],
	wawa: ["NOUN", "ADJECTIVE"],
	weka: ["ADJECTIVE", "NOUN", "VERB"],
	wile: ["VERB", "PRE-VERB"],
};

/** The classes the lexicon gives `word` (lowercase), most common first. */
export function classesOf(word: string): readonly WordClass[] {
	return lexicon[word] ?? [];
}

export function hasClass(word: string, wordClass: WordClass): boolean {
	return classesOf(word).includes(wordClass);
}

/** The words the lexicon gives `wordClass`. */
export function withClass(wordClass: WordClass): Set<string> {
	return new Set(
		Object.keys(lexicon).filter((word) => hasClass(word, wordClass)),
	);
}

/** The number words and their values in nasin nanpa pona. */
export const NUMBER_VALUES: Record<string, number> = {
	wan: 1,
	tu: 2,
	luka: 5,
	mute: 20,
	ale: 100,
	ali: 100,
};

export const PRONOUNS: Record<string, Record<string, string>> = {
	mi: { Person: "1", PronType: "Prs" },
	sina: { Person: "2", PronType: "Prs" },
	ona: { Person: "3", PronType: "Prs" },
	ni: { PronType: "Dem" },
	seme: { PronType: "Int" },
};
