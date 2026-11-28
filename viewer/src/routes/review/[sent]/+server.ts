import { error, json } from "@sveltejs/kit";

import type { Review } from "#lib/review.ts";
import {
	corpusIndex,
	inSample,
	removeGold,
	writeGold,
	writeReview,
} from "#lib/server/evaluation.ts";

function check(sent: string) {
	if (!corpusIndex().sentences.has(sent)) error(404, `No sentence ${sent}`);
}

/** Saves the review. */
export async function PUT({ params, request }) {
	check(params.sent);
	const review = (await request.json()) as Review;
	if (review.sent_id !== params.sent) error(400, "sent_id doesn't match");
	writeReview({ ...review, reviewed: new Date().toISOString() });
	return json({ ok: true });
}

/** Saves the corrected parse as a development gold item. */
export async function POST({ params, request }) {
	check(params.sent);
	const { block } = (await request.json()) as { block: string };
	if (!block.includes(`# sent_id = ${params.sent}\n`)) {
		error(400, "sent_id doesn't match");
	}
	if (inSample(params.sent)) {
		error(409, "In the evaluation sample, which is held out");
	}
	writeGold(params.sent, block);
	return json({ ok: true });
}

export function DELETE({ params }) {
	check(params.sent);
	removeGold(params.sent);
	return json({ ok: true });
}
