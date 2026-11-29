<script lang="ts">
	import { RANDOM } from "#lib/review.ts";

	let { data } = $props();

	const verdictLabel: Record<string, string> = {
		correct: "correct",
		errors: "errors",
		"should-parse": "should parse",
		"ill-formed": "ill-formed",
		"not-construction": "not a case",
	};
	const all = $derived(data.rounds?.flat() ?? []);
	const reviewed = $derived(all.filter((s) => s.verdict).length);
	const firstOpen = $derived(all.find((s) => !s.verdict));
</script>

<main class="mb-12 max-w-5xl">
	<h1 class="text-3xl font-bold">Random sample</h1>

	{#if data.rounds?.length}
		<p class="mt-2 flex gap-4 text-gray-600">
			<span class="tabular-nums">{reviewed} / {all.length} reviewed</span>
			{#if firstOpen}
				<a
					href="/review/{firstOpen.id}?c={RANDOM}"
					class="text-blue-700 hover:underline"
				>
					Next unreviewed
				</a>
			{/if}
		</p>
		{#each data.rounds as sentences, r (r)}
			<h2 class="mt-8 flex items-baseline gap-4 text-xl font-semibold">
				Round {r + 1}
				<span class="text-sm font-normal text-gray-500 tabular-nums">
					{sentences.filter((s) => s.verdict).length} / {sentences.length}
				</span>
			</h2>
			<ol class="mt-2">
				{#each sentences as s, i (s.id)}
					<li
						class="flex items-baseline gap-3 border-t border-gray-200 py-1"
					>
						<span
							class="w-8 shrink-0 text-right text-xs text-gray-400 tabular-nums"
						>
							{i + 1}
						</span>
						<a
							href="/review/{s.id}?c={RANDOM}"
							class="flex-1 hover:underline"
						>
							{s.text}
						</a>
						<span
							class="w-24 shrink-0 text-right text-xs text-gray-500"
						>
							{#if s.verdict}{verdictLabel[s.verdict]}{/if}
						</span>
					</li>
				{/each}
			</ol>
		{/each}
	{:else}
		<p class="mt-2 text-gray-400">Not drawn yet</p>
	{/if}
</main>
