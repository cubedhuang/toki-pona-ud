import { error } from "@sveltejs/kit";

import { emptyReview, RANDOM } from "#lib/review.ts";
import {
	construction,
	corpusIndex,
	goldBlocks,
	inSample,
	readReview,
	sample,
	uniformIds,
} from "#lib/server/evaluation.ts";

export function load({ params, url }) {
	const index = corpusIndex();
	const sentence = index.sentences.get(params.sent);
	if (!sentence) error(404, `No sentence ${params.sent}`);

	// Opened from a construction's page, or from the uniform sample.
	const from = url.searchParams.get("c") ?? undefined;
	const random = from === RANDOM;
	const context = from && construction(from) ? from : undefined;
	// Step through the sample it was opened from, if this is in it.
	const list = random
		? uniformIds(sample())
		: context
			? sample()?.picks[context]
			: undefined;
	const at = list?.indexOf(sentence.id) ?? -1;

	return {
		sentence,
		constructions: (index.constructionsOf.get(sentence.id) ?? []).map(
			(id) => ({ id, label: construction(id)!.label }),
		),
		context,
		random,
		review: readReview(sentence.id) ?? emptyReview(sentence.id),
		gold: goldBlocks().get(sentence.id),
		// The sample is held out, so it can't become development gold.
		heldOut: inSample(sentence.id),
		previous: at > 0 ? list![at - 1] : undefined,
		next: at >= 0 ? list![at + 1] : undefined,
		position: at >= 0 ? { at: at + 1, of: list!.length } : undefined,
	};
}
