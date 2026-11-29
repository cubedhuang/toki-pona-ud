<script lang="ts">
	import "@fontsource-variable/inter";
	import "../app.css";

	import { page } from "$app/state";
	import { RANDOM } from "#lib/review.ts";

	let { children } = $props();

	const links = [
		{ href: "/", label: "Parse" },
		{ href: "/cases", label: "Cases" },
		{ href: "/sample", label: "Sample" },
	];
	// A review belongs to the list it was opened from.
	const section = $derived(
		page.url.pathname.startsWith("/review")
			? page.url.searchParams.get("c") === RANDOM
				? "/sample"
				: "/cases"
			: page.url.pathname,
	);
	const current = (href: string) =>
		href === "/" ? section === "/" : section.startsWith(href);

	type Theme = "system" | "light" | "dark";
	const themes: { value: Theme; label: string }[] = [
		{ value: "system", label: "System theme" },
		{ value: "light", label: "Light theme" },
		{ value: "dark", label: "Dark theme" },
	];
	let theme: Theme = $state("system");
	$effect.pre(() => {
		const saved = localStorage.getItem("theme");
		if (saved === "light" || saved === "dark") theme = saved;
	});
	function choose(value: Theme) {
		theme = value;
		if (value === "system") localStorage.removeItem("theme");
		else localStorage.setItem("theme", value);
		document.documentElement.style.colorScheme =
			value === "system" ? "" : value;
	}
</script>

<!-- Heroicons -->
{#snippet icon(value: Theme)}
	<svg viewBox="0 0 16 16" class="size-4 fill-current" aria-hidden="true">
		{#if value === "system"}
			<path
				fill-rule="evenodd"
				d="M2 4.25A2.25 2.25 0 0 1 4.25 2h7.5A2.25 2.25 0 0 1 14 4.25v5.5A2.25 2.25 0 0 1 11.75 12h-1.312c.1.128.21.248.328.36a.75.75 0 0 1 .234.545v.345a.75.75 0 0 1-.75.75h-4.5a.75.75 0 0 1-.75-.75v-.345a.75.75 0 0 1 .234-.545c.118-.111.228-.232.328-.36H4.25A2.25 2.25 0 0 1 2 9.75v-5.5Zm2.25-.75a.75.75 0 0 0-.75.75v4.5c0 .414.336.75.75.75h7.5a.75.75 0 0 0 .75-.75v-4.5a.75.75 0 0 0-.75-.75h-7.5Z"
				clip-rule="evenodd"
			/>
		{:else if value === "light"}
			<path
				d="M8 1a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 8 1ZM10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM12.95 4.11a.75.75 0 1 0-1.06-1.06l-1.062 1.06a.75.75 0 0 0 1.061 1.062l1.06-1.061ZM15 8a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 15 8ZM11.89 12.95a.75.75 0 0 0 1.06-1.06l-1.06-1.062a.75.75 0 0 0-1.062 1.061l1.061 1.06ZM8 12a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 8 12ZM5.172 11.89a.75.75 0 0 0-1.061-1.062L3.05 11.89a.75.75 0 1 0 1.06 1.06l1.06-1.06ZM4 8a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 4 8ZM4.11 5.172A.75.75 0 0 0 5.173 4.11L4.11 3.05a.75.75 0 1 0-1.06 1.06l1.06 1.06Z"
			/>
		{:else}
			<path
				d="M14.438 10.148c.19-.425-.321-.787-.748-.601A5.5 5.5 0 0 1 6.453 2.31c.186-.427-.176-.938-.6-.748a6.501 6.501 0 1 0 8.585 8.586Z"
			/>
		{/if}
	</svg>
{/snippet}

{#snippet link(href: string, name: string, active: boolean)}
	<a
		{href}
		class="font-medium underline decoration-2 underline-offset-4 transition {active
			? 'cursor-default text-ink decoration-current'
			: 'decoration-transparent hover:text-ink hover:decoration-current'}"
	>
		{name}
	</a>
{/snippet}

<div class="mb-20 mt-8 px-8">
	<nav class="mb-8 flex flex-wrap gap-x-8 gap-y-2 text-muted">
		{#each links as l (l.href)}
			{@render link(l.href, l.label, current(l.href))}
		{/each}
		<div class="ml-auto flex gap-1 self-center">
			{#each themes as t (t.value)}
				<button
					type="button"
					aria-label={t.label}
					aria-pressed={theme === t.value}
					title={t.label}
					onclick={() => choose(t.value)}
					class={[
						"rounded-md p-1 transition",
						theme === t.value
							? "bg-tint text-ink"
							: "cursor-pointer hover:text-ink",
					]}
				>
					{@render icon(t.value)}
				</button>
			{/each}
		</div>
	</nav>
	{@render children()}
</div>
