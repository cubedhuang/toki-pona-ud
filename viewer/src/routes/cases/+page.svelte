<script lang="ts">
	let { data } = $props();

	const groups = $derived(
		Map.groupBy(data.rows, (row) => row.group)
			.entries()
			.toArray(),
	);
	const percent = (n: number, of: number) =>
		of ? `${Math.round((100 * n) / of)}%` : "–";
</script>

<main class="mb-12">
	<h1 class="text-3xl font-bold">Cases</h1>

	<table class="mt-6 w-full max-w-5xl text-sm">
		<thead class="text-left">
			<tr>
				<th class="py-1 font-medium">Construction</th>
				<th class="py-1 font-medium">Example</th>
				<th class="py-1 text-right font-medium">Sentences</th>
				<th class="py-1 text-right font-medium">Parsed</th>
				<th class="py-1 text-right font-medium">Gold</th>
				{#if data.sampled}
					<th class="py-1 text-right font-medium">Reviewed</th>
				{/if}
			</tr>
		</thead>
		{#each groups as [group, rows] (group)}
			<tbody>
				<tr>
					<th
						colspan="6"
						class="pt-4 pb-1 text-left text-xs font-semibold tracking-wide text-muted uppercase"
					>
						{group}
					</th>
				</tr>
				{#each rows as row (row.id)}
					<tr class="border-t border-line">
						<td class="py-1">
							<a
								href="/cases/{row.id}"
								class="text-accent hover:underline"
							>
								{row.label}
							</a>
						</td>
						<td class="py-1 text-muted italic">
							{row.example}
						</td>
						<td class="py-1 text-right tabular-nums">
							{row.candidates}
						</td>
						<td
							class={[
								"py-1 text-right tabular-nums",
								row.parsed < row.candidates * 0.9 &&
									"text-danger",
							]}
						>
							{percent(row.parsed, row.candidates)}
						</td>
						<td
							class={[
								"py-1 text-right tabular-nums",
								row.gold === 0 && "text-faint",
							]}
						>
							{row.gold}
						</td>
						{#if data.sampled}
							<td class="py-1 text-right tabular-nums">
								{row.reviewed}/{row.sampledCount}
							</td>
						{/if}
					</tr>
				{/each}
			</tbody>
		{/each}
	</table>
</main>
