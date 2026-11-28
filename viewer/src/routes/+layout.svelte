<script lang="ts">
	import "@fontsource-variable/inter";
	import "../app.css";

	import { page } from "$app/state";

	let { children } = $props();

	const links = [
		{ href: "/", label: "Parse" },
		{ href: "/cases", label: "Cases" },
	];
	const current = (href: string) =>
		href === "/"
			? page.url.pathname === "/"
			: page.url.pathname.startsWith(href) ||
				(href === "/cases" && page.url.pathname.startsWith("/review"));
</script>

{#snippet link(href: string, name: string, active: boolean)}
	<a
		{href}
		class="font-medium underline decoration-2 underline-offset-4 transition {active
			? 'cursor-default text-black decoration-current'
			: 'decoration-transparent hover:text-black hover:decoration-current'}"
	>
		{name}
	</a>
{/snippet}

<div class="mb-20 mt-8 px-8">
	<nav class="mb-8 flex flex-wrap gap-x-8 gap-y-2 text-gray-500">
		{#each links as l (l.href)}
			{@render link(l.href, l.label, current(l.href))}
		{/each}
	</nav>
	{@render children()}
</div>
