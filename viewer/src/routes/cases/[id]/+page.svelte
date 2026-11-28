<script lang="ts">
	import { parse, tokenize, toUD } from "ilo-nasin";

	import { differences, parseBlock } from "#lib/conllu.ts";
	import DepTree from "#lib/DepTree.svelte";

	let { data } = $props();

	const c = $derived(data.construction);

	// Each gold item against what the parser gives now.
	const gold = $derived(
		data.gold.map((block) => {
			const { comments, tokens } = parseBlock(block);
			const text = comments.text ?? "";
			let parsed;
			try {
				const [best] = parse(tokenize(text), text);
				parsed = best && toUD(best.tree, tokenize(text), text);
			} catch {
				parsed = undefined;
			}
			return {
				id: comments.sent_id!,
				text,
				tokens,
				differ: parsed ? differences(tokens, parsed) : undefined,
			};
		}),
	);

	const verdictLabel: Record<string, string> = {
		correct: "correct",
		errors: "errors",
		"should-parse": "should parse",
		"ill-formed": "ill-formed",
		"not-construction": "not a case",
	};
</script>

{#snippet sentence(s: {
	id: string;
	text: string;
	verdict?: string;
	gold: boolean;
})}
	<li class="flex items-baseline gap-3 border-t border-gray-200 py-1">
		<a href="/review/{s.id}?c={c.id}" class="flex-1 hover:underline">
			{s.text}
		</a>
		<span class="w-24 shrink-0 text-right text-xs text-gray-500">
			{#if s.gold}gold{:else if s.verdict}{verdictLabel[s.verdict]}{/if}
		</span>
	</li>
{/snippet}

<main class="mb-12 max-w-5xl">
	<p class="text-sm text-gray-500">
		<a href="/cases" class="hover:underline">Cases</a> / {c.group}
	</p>
	<h1 class="mt-1 text-3xl font-bold">{c.label}</h1>
	<p class="mt-1 text-gray-600">
		<span class="italic">{c.example}</span>
		{#if c.decision}<span class="text-gray-400"> · {c.decision}</span>{/if}
	</p>

	<h2 class="mt-10 text-lg font-semibold">Gold</h2>
	{#each gold as item (item.id)}
		<div class="mt-4">
			<p>
				<a href="/review/{item.id}?c={c.id}" class="hover:underline">
					{item.text}
				</a>
				<span
					class={[
						"ml-2 text-xs",
						item.differ?.length === 0
							? "text-green-700"
							: "text-red-600",
					]}
				>
					{#if !item.differ}
						doesn't parse
					{:else if item.differ.length === 0}
						parser agrees
					{:else}
						parser differs on {item.differ.length}
					{/if}
				</span>
			</p>
			<div class="mt-2 overflow-x-auto pb-2">
				<DepTree tokens={item.tokens} marked={new Set(item.differ)} />
			</div>
		</div>
	{:else}
		<p class="mt-2 text-sm text-gray-400">None yet</p>
	{/each}

	{#if data.sample}
		<h2 class="mt-10 text-lg font-semibold">Evaluation sample</h2>
		<ul class="mt-2">
			{#each data.sample as s (s.id)}
				{@render sentence(s)}
			{/each}
		</ul>
	{/if}

	<h2 class="mt-10 text-lg font-semibold">
		Candidates
		<span class="font-normal text-gray-400">{data.total}</span>
	</h2>
	<ul class="mt-2">
		{#each data.candidates as s (s.id)}
			{@render sentence(s)}
		{/each}
	</ul>
	{#if data.pages > 1}
		<p class="mt-4 flex gap-4 text-sm">
			<a
				href="?page={data.page - 1}"
				class={data.page === 0
					? "pointer-events-none text-gray-300"
					: "text-blue-700 hover:underline"}
			>
				Previous
			</a>
			<span class="text-gray-500 tabular-nums">
				{data.page + 1} / {data.pages}
			</span>
			<a
				href="?page={data.page + 1}"
				class={data.page + 1 >= data.pages
					? "pointer-events-none text-gray-300"
					: "text-blue-700 hover:underline"}
			>
				Next
			</a>
		</p>
	{/if}
</main>
