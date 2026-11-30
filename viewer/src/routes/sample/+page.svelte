<script lang="ts">
	import { page } from "$app/state";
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

	const rounds = $derived(data.rounds ?? []);
	// Default to the round still being worked through.
	const round = $derived.by(() => {
		const asked = Number(page.url.searchParams.get("round"));
		if (Number.isInteger(asked) && asked >= 1 && asked <= rounds.length)
			return asked - 1;
		const open = rounds.findIndex((r) => r.some((s) => !s.verdict));
		return open === -1 ? rounds.length - 1 : open;
	});
	const sentences = $derived(rounds[round] ?? []);
</script>

<main class="mb-12 max-w-5xl">
	<h1 class="text-3xl font-bold">Random sample</h1>

	{#if data.rounds?.length}
		<p class="mt-2 flex gap-4 text-muted">
			<span class="tabular-nums">{reviewed} / {all.length} reviewed</span>
			{#if firstOpen}
				<a
					href="/review/{firstOpen.id}?c={RANDOM}"
					class="text-accent hover:underline"
				>
					Next unreviewed
				</a>
			{/if}
		</p>
		<nav class="mt-8 flex flex-wrap gap-2">
			{#each rounds as r, i (i)}
				{@const done = r.filter((s) => s.verdict).length}
				<a
					href="?round={i + 1}"
					data-sveltekit-noscroll
					aria-current={i === round ? "page" : undefined}
					class={[
						"flex flex-col rounded-md border px-3 py-1.5 transition",
						i === round
							? "cursor-default border-accent-line bg-accent-tint text-accent-ink"
							: "border-line hover:border-line-strong",
					]}
				>
					<span class="font-semibold">Round {i + 1}</span>
					<span
						class={[
							"text-xs tabular-nums",
							i !== round && "text-muted",
						]}
					>
						{done} / {r.length}
					</span>
				</a>
			{/each}
		</nav>
		<ol class="mt-4">
			{#each sentences as s, i (s.id)}
				<li class="flex items-baseline gap-3 border-t border-line py-1">
					<span
						class="w-8 shrink-0 text-right text-xs text-faint tabular-nums"
					>
						{i + 1}
					</span>
					<a
						href="/review/{s.id}?c={RANDOM}"
						class="flex-1 hover:underline"
					>
						{s.text}
					</a>
					<span class="w-24 shrink-0 text-right text-xs text-muted">
						{#if s.verdict}{verdictLabel[s.verdict]}{/if}
					</span>
				</li>
			{/each}
		</ol>
	{:else}
		<p class="mt-2 text-faint">Not drawn yet</p>
	{/if}
</main>
