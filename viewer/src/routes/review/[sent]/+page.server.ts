import { error } from "@sveltejs/kit";

import { emptyReview } from "#lib/review.ts";
import {
	construction,
	corpusIndex,
	goldBlocks,
	readReview,
	sample,
} from "#lib/server/evaluation.ts";

export function load({ params, url }) {
	const index = corpusIndex();
	const sentence = index.sentences.get(params.sent);
	if (!sentence) error(404, `No sentence ${params.sent}`);

	const context = url.searchParams.get("c") ?? undefined;
	// Step through the evaluation sample of the construction, if this is in it.
	const list = context ? sample()?.picks[context] : undefined;
	const at = list?.indexOf(sentence.id) ?? -1;

	return {
		sentence,
		constructions: (index.constructionsOf.get(sentence.id) ?? []).map(
			(id) => ({ id, label: construction(id)!.label }),
		),
		context: context && construction(context) ? context : undefined,
		review: readReview(sentence.id) ?? emptyReview(sentence.id),
		gold: goldBlocks().get(sentence.id),
		previous: at > 0 ? list![at - 1] : undefined,
		next: at >= 0 ? list![at + 1] : undefined,
		position: at >= 0 ? { at: at + 1, of: list!.length } : undefined,
	};
}
