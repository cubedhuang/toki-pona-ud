import { error } from "@sveltejs/kit";

import { distinctTexts } from "../../../../../eval/corpus.ts";
import {
	allReviews,
	construction,
	corpusIndex,
	goldBlocks,
	sample,
} from "#lib/server/evaluation.ts";

const PAGE = 20;

/** A shuffle that stays the same for each construction. */
function shuffled(ids: string[], key: string) {
	let h = 2166136261;
	for (const char of key) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
	const hash = (id: string) => {
		let x = h;
		for (const char of id) x = Math.imul(x ^ char.charCodeAt(0), 16777619);
		return x >>> 0;
	};
	return [...ids].sort((a, b) => hash(a) - hash(b));
}

export function load({ params, url }) {
	const c = construction(params.id);
	if (!c) error(404, `No construction ${params.id}`);
	const index = corpusIndex();
	const reviews = allReviews();
	const gold = goldBlocks();
	const page = Math.max(0, Number(url.searchParams.get("page") ?? 0));

	const goldHere = [...gold.values()].filter((block) =>
		new RegExp(`^# construction = .*\\b${c.id}\\b`, "m").test(block),
	);
	const picks = sample()?.picks[c.id];
	// A sentence repeated in the corpus (a refrain) is one candidate.
	const candidates = distinctTexts(
		shuffled(index.byConstruction.get(c.id) ?? [], c.id),
		(id) => index.sentences.get(id)!.text,
	);
	const describe = (id: string) => ({
		id,
		text: index.sentences.get(id)!.text,
		verdict: reviews.get(id)?.verdict,
		gold: gold.has(id),
	});

	return {
		construction: {
			id: c.id,
			label: c.label,
			group: c.group,
			example: c.example,
			decision: c.decision,
		},
		gold: goldHere,
		sample: picks?.map(describe),
		candidates: candidates
			.slice(page * PAGE, (page + 1) * PAGE)
			.map(describe),
		total: candidates.length,
		page,
		pages: Math.ceil(candidates.length / PAGE),
	};
}
