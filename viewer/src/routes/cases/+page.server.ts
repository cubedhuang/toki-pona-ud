import { loadParsed } from "../../../../eval/corpus.ts";
import {
	allReviews,
	constructions,
	corpusIndex,
	goldBlocks,
	sample,
} from "#lib/server/evaluation.ts";

let parsedIds: Set<string> | undefined;

export function load() {
	const index = corpusIndex();
	parsedIds ??= new Set(loadParsed().keys());
	const gold = [...goldBlocks().values()];
	const picks = sample()?.picks ?? {};
	const reviews = allReviews();

	return {
		sampled: sample() !== undefined,
		rows: constructions.map((c) => {
			const ids = index.byConstruction.get(c.id) ?? [];
			const picked = picks[c.id] ?? [];
			return {
				id: c.id,
				group: c.group,
				label: c.label,
				example: c.example,
				candidates: ids.length,
				parsed: ids.filter((id) => parsedIds!.has(id)).length,
				gold: gold.filter((block) =>
					new RegExp(`^# construction = .*\\b${c.id}\\b`, "m").test(
						block,
					),
				).length,
				sampledCount: picked.length,
				reviewed: picked.filter((id) => reviews.get(id)?.verdict)
					.length,
			};
		}),
	};
}
