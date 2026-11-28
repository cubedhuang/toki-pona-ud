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
	const reviewed = $derived(
		data.sentences?.filter((s) => s.verdict).length ?? 0,
	);
	const firstOpen = $derived(data.sentences?.find((s) => !s.verdict));
</script>

<main class="mb-12 max-w-5xl">
	<h1 class="text-3xl font-bold">Random sample</h1>

	{#if data.sentences}
		<p class="mt-2 flex gap-4 text-gray-600">
			<span class="tabular-nums">
				{reviewed} / {data.sentences.length} reviewed
			</span>
			{#if firstOpen}
				<a
					href="/review/{firstOpen.id}?c={RANDOM}"
					class="text-blue-700 hover:underline"
				>
					Next unreviewed
				</a>
			{/if}
		</p>
		<ol class="mt-6">
			{#each data.sentences as s, i (s.id)}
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
	{:else}
		<p class="mt-2 text-gray-400">Not drawn yet</p>
	{/if}
</main>
