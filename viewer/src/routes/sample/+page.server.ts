import { allReviews, corpusIndex, sample } from "#lib/server/evaluation.ts";

export function load() {
	const index = corpusIndex();
	const reviews = allReviews();
	return {
		rounds: sample()?.rounds.map((round) =>
			round.ids.map((id) => ({
				id,
				text: index.sentences.get(id)!.text,
				verdict: reviews.get(id)?.verdict,
			})),
		),
	};
}
