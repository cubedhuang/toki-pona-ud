@preprocessor esmodule

@{%
import {
	makeWord,
	makeNode,
	makeList,
	makeOptionalList,
	makeCoordination,
	afterPause,
	joinClauses,
	notNumber,
} from "./tree.js";
import { TokiPonaLexer } from "./lex.js";
import { lexicon } from "./wordClasses.js";

const lexer = new TokiPonaLexer();

// "X ala X" token
const question = { test: (token) => token.fold?.kind === "question" };
const intj = { test: (token) => token.value === "toki" && token.pause === true };
const no = { test: (token) => token.value === "ala" && token.pause === true };
// NON-toki pona word in all caps
const name = {
	test: (token) =>
		token.type === "word_modifier_only" && !(token.value.toLowerCase() in lexicon),
};

// some of the stuff in poki Lapo is segmented with numbers beforehand:
// "33 walo ni li jaki"
// "⁵ jan Simon..."
const itemNumber = {
	test: (token) => token.type === "word_number" && /^\p{N}/u.test(token.value),
};

// te opens a quotation: te “sina wile ala wile musi?
const quotative = {
	test: (token) => token.value === "te" && token.position === 0,
};
%}

@lexer lexer

# makeNode(label, head) builds a phrase from the rule's symbols, where head is
# the index of the head symbol, or null if each symbol depends on the
# enclosing phrase's head instead.

Main -> Utterance {% id %}
Main -> ItemNumber Utterance {% makeNode("clause", 1) %}
Main -> WordQuotative Utterance {% makeNode("clause", 1) %}
Main -> WordExclamation:+ {% makeOptionalList("emphasized", 0) %}
Main -> WordNo {% id %}
Main -> WordNo Utterance {% makeNode("clause", 1) %}

Utterance -> Vocative {% id %}
Utterance -> Sentence {% id %}
Utterance -> Vocative Utterance {% makeNode("main", 1) %}
# requires a pause, as in "mi sona, ilo nanpa o"
Utterance -> Sentence Vocative {% afterPause(makeNode("main", 0)) %}
Utterance -> WordInterjection {% id %}
Utterance -> WordInterjection Utterance {% makeNode("clause", 1) %}

Vocative -> GeneralSubject WordVocativeMarker {% makeNode("vocative", 0) %}

Sentence -> WordSentenceStarter Sentence {% makeNode("clause", 1) %}
Sentence -> Context Sentence {% makeNode("clause", 1) %}
Sentence -> ClauseOrSubject {% id %}
Sentence -> JoinedClauses {% id %}
Sentence -> PrepositionPhrase {% makeNode("preposition_fragment", 0) %}

JoinedClauses -> FullSentence FullSentence {% afterPause(joinClauses) %}
JoinedClauses -> JoinedClauses FullSentence {% afterPause(joinClauses) %}

FullSentence -> WordSentenceStarter FullSentence {% makeNode("clause", 1) %}
FullSentence -> Context FullSentence {% makeNode("clause", 1) %}
FullSentence -> Clause {% id %}
FullSentence -> Vocative FullSentence {% makeNode("main", 1) %}

Context -> GeneralSubject WordContextMarker {% makeNode("context_phrase", 0) %}
Context -> PrepositionPhrase WordContextMarker {% makeNode("context_phrase", 0) %}
Context -> SubjectWithPrepositions WordContextMarker {% makeNode("context_phrase", 0) %}
Context -> Clause WordContextMarker {% makeNode("context_clause", 0) %}

### Clauses

ClauseOrSubject -> GeneralSubject {% id %}
ClauseOrSubject -> SubjectWithPrepositions {% id %}
ClauseOrSubject -> Clause {% id %}

Clause -> MarkedSubject LiPredicates {% makeNode("clause_marked_subject", 1) %}
Clause -> (UnmarkedSubject {% makeNode("subject", 0) %}) BarePredicates {% makeNode("clause_unmarked_subject", 1) %}
Clause -> (EmphasizedUnmarkedSubject {% makeNode("subject", 0) %}) BarePredicates {% makeNode("clause_unmarked_subject", 1) %}
Clause -> GeneralSubject OPredicates {% makeNode("clause_optative", 1) %}
Clause -> SubjectWithPrepositions LiPredicates {% makeNode("clause_marked_subject", 1) %}
Clause -> SubjectWithPrepositions OPredicates {% makeNode("clause_optative", 1) %}
Clause -> OPredicates {% makeNode("clause_imperative", 0) %}

GeneralSubject -> MarkedSubject {% id %}
GeneralSubject -> UnmarkedSubject {% id %}

MarkedSubject -> WordMarkedSubjectHead {% makeNode("subject", 0) %}
MarkedSubject -> ModifiedPhrase {% makeNode("subject", 0) %}
MarkedSubject -> MultipleSubjects {% id %}

# nonstandard in a normal sentence but it happens
SubjectWithPrepositions -> Phrase Prepositions {% makeNode("subject", 0) %}

MultipleSubjects -> (Phrase {% makeNode("subject", 0) %}) EnSubjects {% makeCoordination("& subjects") %}
EnSubjects -> EnSubject {% id %}
EnSubjects -> EnSubject EnSubjects {% makeCoordination("& subjects") %}
EnSubject -> SubjectMarker Phrase {% makeNode("subject", 1) %}

SubjectMarker -> WordSubjectMarker {% id %}
SubjectMarker -> WordDisjunctMarker {% id %}

UnmarkedSubject -> WordUnmarkedSubject {% id %}
EmphasizedUnmarkedSubject -> WordUnmarkedSubject SubjectEmphasis {% makeNode("phrase", 0) %}

SubjectEmphasis -> "kin" {% makeWord("content") %}
SubjectEmphasis -> WordEmphasis {% id %}

LiPredicates -> LiPredicate {% id %}
LiPredicates -> LiPredicate MorePredicates {% makeCoordination("& predicates") %}
OPredicates -> OPredicate {% id %}
OPredicates -> OPredicate MorePredicates {% makeCoordination("& predicates") %}
BarePredicates -> BarePredicate {% id %}
BarePredicates -> BarePredicate MorePredicates {% makeCoordination("& predicates") %}
MorePredicates -> MorePredicate {% id %}
MorePredicates -> MorePredicate MorePredicates {% makeCoordination("& predicates") %}

LiPredicate -> WordIndicativeMarker PreverbPhrase {% makeNode("predicate", 1) %}
LiPredicate -> WordIndicativeMarker NamePredicate {% makeNode("predicate", 1) %}
OPredicate -> WordDeonticMarker PreverbPhrase {% makeNode("predicate", 1) %}
MorePredicate -> WordPredicateMarker PreverbPhrase {% makeNode("predicate", 1) %}
BarePredicate -> PreverbPhrase {% makeNode("predicate", 0) %}

### Predicates

PreverbPhrase -> Preverb PreverbPhrase {% makeNode("preverb_phrase", 0) %}
PreverbPhrase -> VerbPhrase {% id %}

Preverb -> WordPreverb {% id %}
Preverb -> WordPreverb WordNegator {% makeNode("negated_preverb", 0) %}

# Transitive, intransitive, or prepositional
VerbPhrase -> VerbPhraseTransitive {% id %}
VerbPhrase -> VerbPhraseIntransitive {% id %}
VerbPhrase -> VerbPhrasePrepositional {% id %}

VerbPhraseTransitive -> Phrase Objects {% makeNode("verb_phrase_transitive", 0) %}
# nonstandard
VerbPhraseTransitive -> Phrase Prepositions Objects {% makeNode("verb_phrase_transitive", 0) %}

VerbPhraseIntransitive -> Phrase {% makeNode("verb_phrase_intransitive", 0) %}
VerbPhraseIntransitive -> Phrase Prepositions {% makeNode("verb_phrase_intransitive", 0) %}

VerbPhrasePrepositional -> PrepositionPhrase {% makeNode("verb_phrase_prepositional", 0) %}
VerbPhrasePrepositional -> PrepositionPhrase Prepositions {% makeNode("verb_phrase_prepositional", 0) %}

Objects -> ObjectPhrase:+ {% makeOptionalList("& objects", null) %}
ObjectPhrase -> Object {% makeNode("object_phrase", null) %}
ObjectPhrase -> Object Prepositions {% makeNode("object_phrase", null) %}
Object -> WordObjectMarker DisjunctPhrase {% makeNode("e", 1) %}

Prepositions -> PrepositionPhrase:+ {% makeOptionalList("& prepositions", null) %}
PrepositionPhrase -> Preposition DisjunctPhrase {% makeNode("preposition_phrase", 1) %}

Preposition -> WordPreposition {% id %}
Preposition -> WordPreposition WordNegator {% makeNode("negated_preposition", 0) %}
# in practice it seems that sama is the only one that really gets a degree
Preposition -> WordPrepositionSama WordDegree {% makeNode("degree_preposition", 0) %}

NamePredicate -> WordName {% makeNode("verb_phrase_intransitive", 0) %}
NamePredicate -> WordName Prepositions {% makeNode("verb_phrase_intransitive", 0) %}

### Phrases

DisjunctPhrase -> Phrase {% id %}
DisjunctPhrase -> (Phrase {% makeNode("option", 0) %}) DisjunctPhrases {% makeCoordination("& disjuncts") %}
DisjunctPhrases -> AnuPhrase {% id %}
DisjunctPhrases -> AnuPhrase DisjunctPhrases {% makeCoordination("& disjuncts") %}
AnuPhrase -> WordDisjunctMarker Phrase {% makeNode("option", 1) %}

Phrase -> NanpaPhrase {% id %}
Phrase -> Phrase PiModifier {% makeNode("phrase", 0) %}
ModifiedPhrase -> ModifiedNanpaPhrase {% id %}
ModifiedPhrase -> Phrase PiModifier {% makeNode("phrase", 0) %}

PiModifier -> WordRegrouper ModifiedPhrase {% makeNode("pi", 1) %}
PiModifier -> WordRegrouper WordQuestion {% makeNode("pi", 1) %}

NanpaPhrase -> SimplePhrase {% id %}
NanpaPhrase -> OrdinalPhrase {% id %}
ModifiedNanpaPhrase -> ModifiedSimplePhrase {% id %}
ModifiedNanpaPhrase -> OrdinalPhrase {% id %}

OrdinalPhrase -> NanpaPhrase Ordinal {% makeNode("phrase", 0) %}
# Modifiers after the ordinal, as in tenpo nanpa wan ni. A number there would
# be part of the ordinal.
OrdinalPhrase -> OrdinalPhrase WordModifier {% notNumber(makeNode("phrase", 0)) %}

Ordinal -> WordOrdinalMarker Number {% makeNode("ordinal", 0) %}

SimplePhrase -> SimplePhrase WordModifier {% makeNode("phrase", 0) %}
SimplePhrase -> WordHead {% id %}
ModifiedSimplePhrase -> SimplePhrase WordModifier {% makeNode("phrase", 0) %}

Number -> WordNumber:+ {% makeList("number", 0) %}
WordNumber -> %word_number {% makeWord("number") %}

### Words

WordEmphasis -> "a" {% makeWord("emphasis") %}
WordObjectMarker -> "e" {% makeWord("object_marker") %}
WordRegrouper -> "pi" {% makeWord("regrouper") %}
WordOrdinalMarker -> "nanpa" {% makeWord("ordinal_marker") %}
WordContextMarker -> "la" {% makeWord("context_marker") %}
WordSubjectMarker -> "en" {% makeWord("subject_marker") %}
WordNegator -> "ala" WordEmphasis:?  {% makeWord("negator") %}
WordDisjunctMarker -> "anu" {% makeWord("disjunct_marker") %}
WordDegree -> "lili" WordEmphasis:? {% makeWord("degree") %}
WordDegree -> "mute" WordEmphasis:? {% makeWord("degree") %}

WordPredicateMarker -> WordIndicativeMarker {% id %}
WordPredicateMarker -> WordDeonticMarker {% id %}
WordPredicateMarker -> WordDisjunctMarker {% id %}

WordIndicativeMarker -> "li" {% makeWord("indicative_marker") %}
WordDeonticMarker -> "o" {% makeWord("deontic_marker") %}
WordVocativeMarker -> "o" {% makeWord("vocative_marker") %}

WordHead -> WordMarkedSubjectHead {% id %}
WordHead -> WordUnmarkedSubject {% id %}

WordMarkedSubjectHead -> %word_content {% makeWord("content") %}
WordMarkedSubjectHead -> %word_preposition {% makeWord("content") %}
WordMarkedSubjectHead -> %word_preverb {% makeWord("content") %}
WordMarkedSubjectHead -> %word_number {% makeWord("content") %}
WordUnmarkedSubject -> %word_unmarked_subject {% makeWord("content") %}

WordModifier -> %word_modifier_only {% makeWord("content") %}
WordModifier -> WordEmphasis {% id %}
WordModifier -> WordHead {% id %}
WordName -> %name {% makeWord("content") %}

WordQuestion -> %question {% makeWord("content") %}

WordPreverb -> %word_preverb WordEmphasis:? {% makeWord("preverb") %}
WordPreposition -> %word_preposition WordEmphasis:? {% makeWord("preposition") %}
WordPrepositionSama -> "sama" {% makeWord("preposition") %}

ItemNumber -> %itemNumber {% makeWord("sentence_starter") %}

WordQuotative -> %quotative {% makeWord("sentence_starter") %}

WordSentenceStarter -> "taso" WordEmphasis:? {% makeWord("sentence_starter") %}
WordSentenceStarter -> "anu" WordEmphasis:? {% makeWord("sentence_starter") %}
WordSentenceStarter -> "kin" WordEmphasis:? {% makeWord("sentence_starter") %}
WordSentenceStarter -> "n" WordEmphasis:? {% makeWord("sentence_starter") %}
WordSentenceStarter -> "a" {% makeWord("sentence_starter") %}

WordInterjection -> %intj WordEmphasis:? {% makeWord("sentence_starter") %}
WordNo -> %no WordEmphasis:? {% makeWord("sentence_starter") %}
WordExclamation -> "a" {% makeWord("sentence_starter") %}
