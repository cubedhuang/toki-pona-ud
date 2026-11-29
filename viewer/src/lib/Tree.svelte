<script lang="ts">
	import type { Tree as TreeType, Word } from "ilo-nasin";

	import Tree from "./Tree.svelte";

	let { tree, isHead = false }: { tree: TreeType; isHead?: boolean } =
		$props();

	const readable = (name: string) => name.replaceAll("_", " ");

	// The words a folded token stands for: X ala X, X/Y or a a a.
	function written(word: Word): string {
		if (word.question) return `${word.text} ala ${word.text}`;
		if (word.repeats) {
			return [word.text, ...word.repeats.map((r) => r.text)].join(" ");
		}
		return [
			word.text,
			...(word.alternatives ?? []).map((a) => a.text),
		].join("/");
	}
</script>

{#if tree.type === "word"}
	<div
		class="relative top-3 -mt-3 w-fit rounded-lg border-2 border-accent-line bg-accent-tint p-1"
	>
		<p
			class={[
				"text-xs whitespace-nowrap",
				isHead ? "font-semibold text-accent-ink" : "text-accent",
			]}
		>
			{readable(tree.role)}
		</p>
		<div class="mt-0.5 flex justify-center">
			<p
				class="relative top-3 -mt-3 rounded-lg border-2 border-good-line bg-good-tint px-1 py-0.5 text-sm"
			>
				{written(tree)}
			</p>
		</div>
	</div>
{:else}
	<div
		class="relative top-3 -mt-3 w-fit rounded-lg border-2 border-line bg-page p-1"
	>
		<p
			class={[
				"text-xs whitespace-nowrap",
				isHead ? "font-semibold text-ink" : "text-muted",
			]}
		>
			{readable(tree.label)}
		</p>
		<div class="mt-0.5 flex items-end justify-center gap-1">
			{#each tree.children as child, i}
				<Tree tree={child} isHead={tree.head === i} />
			{/each}
		</div>
	</div>
{/if}
