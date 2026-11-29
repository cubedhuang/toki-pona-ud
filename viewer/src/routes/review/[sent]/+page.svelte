<script lang="ts">
	import {
		AmbiguityError,
		featuresFor,
		formatCoNLLU,
		parse,
		toUD,
		type Result,
		type UDToken,
	} from "ilo-nasin";

	import { untrack } from "svelte";

	import { goto, invalidateAll } from "$app/navigation";
	import DepTree from "#lib/DepTree.svelte";
	import { parseBlock } from "#lib/conllu.ts";
	import {
		correctionsTo,
		RANDOM,
		rebase,
		type Review,
		type TokenCorrection,
		type Verdict,
	} from "#lib/review.ts";

	let { data } = $props();

	const UPOS = [
		"ADJ",
		"ADP",
		"ADV",
		"AUX",
		"CCONJ",
		"DET",
		"INTJ",
		"NOUN",
		"NUM",
		"PART",
		"PRON",
		"PROPN",
		"PUNCT",
		"SCONJ",
		"SYM",
		"VERB",
		"X",
	];
	const DEPRELS = [
		"acl",
		"advcl",
		"advmod",
		"amod",
		"appos",
		"aux",
		"case",
		"cc",
		"ccomp",
		"compound",
		"conj",
		"dep",
		"det",
		"discourse",
		"flat",
		"flat:foreign",
		"mark",
		"nmod",
		"nsubj",
		"nummod",
		"obj",
		"obl",
		"orphan",
		"parataxis",
		"punct",
		"root",
		"vocative",
		"xcomp",
	];

	const sentence = $derived(data.sentence);

	// What saving sends: the review, as a case of the construction it was
	// opened from.
	const bodyOf = (r: Review) =>
		JSON.stringify({ ...r, construction: r.construction ?? data.context });

	// The review being edited; reloaded when moving to another sentence.
	let review: Review = $state(untrack(() => structuredClone(data.review)));
	let lastLoaded = untrack(() => data.review);
	let lastSaved = untrack(() => bodyOf(data.review));
	$effect.pre(() => {
		if (data.review !== lastLoaded) {
			// Moving on sends a change still waiting to be saved.
			clearTimeout(timer);
			pending?.();
			lastLoaded = data.review;
			review = rebase(
				structuredClone(data.review),
				untrack(() => top),
			);
			lastSaved = bodyOf(review);
			status = undefined;
			selected = undefined;
			rank = 1;
		}
	});

	type Outcome =
		| { kind: "parsed"; results: Result[] }
		| { kind: "failed"; reason: string };

	const outcome: Outcome = $derived.by(() => {
		try {
			const results = parse(sentence.tokens, sentence.text);
			return results.length
				? { kind: "parsed", results }
				: { kind: "failed", reason: "ends early" };
		} catch (e) {
			return {
				kind: "failed",
				reason:
					e instanceof AmbiguityError ? "too ambiguous" : "syntax",
			};
		}
	});

	const results = $derived(outcome.kind === "parsed" ? outcome.results : []);
	const shown = 5;
	let rank = $state(1);
	const ud = (result: Result | undefined) =>
		result ? toUD(result.tree, sentence.tokens, sentence.text) : [];
	const top = $derived(ud(results[0]));
	// Corrections as against the current parse, from the approved tree.
	untrack(() => {
		review = rebase(review, top);
		lastSaved = bodyOf(review);
	});
	const current = $derived(rank === 1 ? top : ud(results[rank - 1]));
	const same = (a: UDToken[], b: UDToken[]) =>
		a.length === b.length &&
		a.every(
			(t, i) =>
				t.head === b[i]!.head &&
				t.deprel === b[i]!.deprel &&
				t.upos === b[i]!.upos,
		);

	// Start the corrections from a lower parse.
	function useParse() {
		review = correctionsTo(current, top, review);
		delete review.correctParse;
		rank = 1;
	}
	// Drop the corrections and go back to the parser's tree, keeping notes.
	const edited = $derived(
		Object.values(review.tokens).some(
			(c) => c.head !== undefined || !!c.deprel || !!c.upos,
		),
	);
	function resetParse() {
		const tokens: Review["tokens"] = {};
		for (const [id, c] of Object.entries(review.tokens)) {
			if (c.note?.trim()) tokens[Number(id)] = { note: c.note };
		}
		review.tokens = tokens;
		delete review.correctParse;
	}
	const margin = $derived(
		results.length > 1
			? (results[0]!.score - results[1]!.score).toFixed(2)
			: undefined,
	);

	// The top parse with the corrections applied. A token whose UPOS or head
	// changed gets the features the converter would give it.
	const corrected: UDToken[] = $derived.by(() => {
		const tokens = top.map((t) => {
			const c = review.tokens[t.id];
			return c
				? {
						...t,
						head: c.head ?? t.head,
						deprel: c.deprel || t.deprel,
						upos: c.upos || t.upos,
					}
				: t;
		});
		return tokens.map((t, i) => {
			const before = top[i]!;
			const changed = t.upos !== before.upos || t.head !== before.head;
			return changed ? { ...t, feats: featuresFor(t, tokens) } : t;
		});
	});
	const marked = $derived(
		new Set(
			Object.entries(review.tokens)
				.filter(([, c]) => hasChange(c))
				.map(([id]) => Number(id)),
		),
	);

	let selected: number | undefined = $state();
	const selectedToken = $derived(top.find((t) => t.id === selected));

	function hasChange(c: TokenCorrection) {
		return (
			c.head !== undefined || !!c.deprel || !!c.upos || !!c.note?.trim()
		);
	}

	function correct(id: number, change: Partial<TokenCorrection>) {
		const next = { ...review.tokens[id], ...change };
		const original = top.find((t) => t.id === id)!;
		// A value equal to the parser's isn't a correction.
		if (next.head === original.head) delete next.head;
		if (!next.deprel || next.deprel === original.deprel) delete next.deprel;
		if (!next.upos || next.upos === original.upos) delete next.upos;
		if (!next.note?.trim()) delete next.note;
		if (hasChange(next)) review.tokens[id] = next;
		else delete review.tokens[id];
	}

	const allVerdicts: { value: Verdict; label: string }[] = $derived(
		outcome.kind === "parsed"
			? [
					{ value: "correct", label: "Correct" },
					{ value: "errors", label: "Errors" },
					{ value: "not-construction", label: "Not a case" },
				]
			: [
					{ value: "should-parse", label: "Should parse" },
					{ value: "ill-formed", label: "Ill-formed" },
					{ value: "not-construction", label: "Not a case" },
				],
	);
	// A sentence drawn at random isn't a case of anything in particular.
	const verdicts = $derived(
		data.random && review.verdict !== "not-construction"
			? allVerdicts.filter((v) => v.value !== "not-construction")
			: allVerdicts,
	);

	// Save each change, once typing pauses.
	let status: "saved" | "saving" | "error" | undefined = $state();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let pending: (() => Promise<void>) | undefined;
	$effect(() => {
		const body = bodyOf(review);
		if (body === lastSaved) return;
		clearTimeout(timer);
		status = "saving";
		const id = sentence.id;
		const tree = untrack(() => approved);
		const save = async () => {
			pending = undefined;
			const response = await fetch(`/review/${id}`, {
				method: "PUT",
				body: JSON.stringify({ ...JSON.parse(body), tree }),
			});
			// The page may have moved on to another sentence.
			if (id !== sentence.id) return;
			status = response.ok ? "saved" : "error";
			if (response.ok) lastSaved = body;
		};
		pending = save;
		timer = setTimeout(save, 500);
	});

	const goldBlock = $derived(
		formatCoNLLU(corrected, {
			sent_id: sentence.id,
			text: sentence.text,
			source: `poki:${sentence.source}`,
			construction:
				(data.gold && parseBlock(data.gold).comments.construction) ||
				data.context ||
				"",
		}),
	);
	const inGold = $derived(data.gold !== undefined);

	// The tree a "correct" or "errors" verdict approves, saved with the review.
	const approved = $derived.by(() => {
		if (review.verdict !== "correct" && review.verdict !== "errors") {
			return undefined;
		}
		return corrected.length
			? formatCoNLLU(corrected, {
					sent_id: sentence.id,
					text: sentence.text,
				})
			: undefined;
	});

	async function saveGold() {
		await fetch(`/review/${sentence.id}`, {
			method: "POST",
			body: JSON.stringify({ block: goldBlock }),
		});
		await invalidateAll();
	}

	async function removeGold() {
		await fetch(`/review/${sentence.id}`, { method: "DELETE" });
		await invalidateAll();
	}

	const back = $derived(
		data.random
			? { href: "/sample", label: "Random sample" }
			: data.context
				? { href: `/cases/${data.context}`, label: data.context }
				: { href: "/cases", label: "Cases" },
	);
	const from = $derived(data.random ? RANDOM : data.context);
	const withContext = (id: string) =>
		`/review/${id}${from ? `?c=${from}` : ""}`;

	// ← and → step through the list, except while editing a field.
	function step(event: KeyboardEvent) {
		if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
			return;
		}
		const target = event.target as HTMLElement;
		if (target.closest("input, textarea, select, [contenteditable]"))
			return;
		const id =
			event.key === "ArrowLeft"
				? data.previous
				: event.key === "ArrowRight"
					? data.next
					: undefined;
		if (!id) return;
		event.preventDefault();
		goto(withContext(id));
	}
</script>

<svelte:window onkeydown={step} />

<datalist id="deprels">
	{#each DEPRELS as d (d)}<option value={d}></option>{/each}
</datalist>

<main class="my-12">
	<p class="flex items-baseline gap-3 text-sm text-muted">
		<a href={back.href} class="hover:underline">{back.label}</a>
		<span>{sentence.id}</span>
		<span class="ml-auto flex w-40 justify-end gap-3">
			{#if data.position}
				<a
					href={data.previous
						? withContext(data.previous)
						: undefined}
					class={data.previous ? "hover:underline" : "text-faint"}
				>
					←
				</a>
				<span class="tabular-nums">
					{data.position.at} / {data.position.of}
				</span>
				<a
					href={data.next ? withContext(data.next) : undefined}
					class={data.next ? "hover:underline" : "text-faint"}
				>
					→
				</a>
			{/if}
		</span>
	</p>

	<h1 class="mt-3 text-2xl">{sentence.text}</h1>

	<p class="mt-2 flex flex-wrap gap-2 text-xs">
		{#each data.constructions as c (c.id)}
			<a
				href="/cases/{c.id}"
				class={[
					"rounded-full border px-2 py-0.5",
					c.id === data.context
						? "border-accent-line bg-accent-tint text-accent-ink"
						: "border-line text-muted hover:border-line-strong",
				]}
			>
				{c.label}
			</a>
		{/each}
	</p>

	<div class="mt-8 flex min-h-8 items-baseline gap-4 text-sm">
		{#if outcome.kind === "parsed"}
			<div class="flex gap-1" role="tablist">
				{#each results.slice(0, shown) as result, i (result)}
					<button
						role="tab"
						aria-selected={rank === i + 1}
						class={[
							"rounded-md px-2 py-0.5 tabular-nums",
							rank === i + 1
								? "bg-ink text-page"
								: "text-muted hover:bg-tint",
							i > 0 &&
								rank !== i + 1 &&
								marked.size > 0 &&
								same(ud(result), corrected) &&
								"ring-2 ring-good",
						]}
						onclick={() => (rank = i + 1)}
					>
						{i + 1}
					</button>
				{/each}
			</div>
			<span class="text-muted">
				{results.length}
				{results.length === 1 ? "parse" : "parses"}{#if margin}, margin {margin}{/if}
			</span>
			{#if rank > 1}
				<button
					class="ml-auto rounded-md border border-line-strong px-2 py-0.5 hover:border-muted"
					onclick={useParse}
				>
					Use this parse
				</button>
			{:else if edited}
				<button
					class="ml-auto rounded-md border border-line-strong px-2 py-0.5 hover:border-muted"
					onclick={resetParse}
				>
					Reset to parse
				</button>
			{/if}
		{:else}
			<span class="text-danger">Doesn't parse ({outcome.reason})</span>
		{/if}
	</div>

	{#if outcome.kind === "parsed"}
		<div class="mt-4 overflow-x-auto pb-4">
			<DepTree
				tokens={current}
				marked={rank === 1 ? marked : new Set()}
				selected={rank === 1 ? selected : undefined}
				onselect={rank === 1
					? (t) => (selected = selected === t.id ? undefined : t.id)
					: undefined}
			/>
		</div>

		<section
			class="mt-2 grid max-w-3xl grid-cols-[6rem_1fr_1fr_1fr] items-end gap-3 rounded-xl border-2 border-line p-4 text-sm"
			aria-label="Correction"
		>
			<p class="self-center font-semibold">
				{selectedToken?.form ?? "—"}
				{#if selectedToken}<span class="font-normal text-faint">
						{selectedToken.id}
					</span>{/if}
			</p>
			<label class="flex flex-col gap-1">
				<span class="text-muted">Head</span>
				<select
					class="rounded-md border border-line-strong px-2 py-1 disabled:bg-tint"
					disabled={!selectedToken}
					value={selectedToken
						? (review.tokens[selectedToken.id]?.head ??
							selectedToken.head)
						: ""}
					onchange={(e) =>
						correct(selectedToken!.id, {
							head: Number(e.currentTarget.value),
						})}
				>
					<option value={0}>root</option>
					{#each top as t (t.id)}
						{#if t.id !== selectedToken?.id}
							<option value={t.id}>{t.form} ({t.id})</option>
						{/if}
					{/each}
				</select>
			</label>
			<label class="flex flex-col gap-1">
				<span class="text-muted">Relation</span>
				<input
					class="rounded-md border border-line-strong px-2 py-1 disabled:bg-tint"
					list="deprels"
					disabled={!selectedToken}
					placeholder={selectedToken?.deprel}
					value={selectedToken
						? (review.tokens[selectedToken.id]?.deprel ?? "")
						: ""}
					onchange={(e) =>
						correct(selectedToken!.id, {
							deprel: e.currentTarget.value.trim(),
						})}
				/>
			</label>
			<label class="flex flex-col gap-1">
				<span class="text-muted">UPOS</span>
				<select
					class="rounded-md border border-line-strong px-2 py-1 disabled:bg-tint"
					disabled={!selectedToken}
					value={selectedToken
						? (review.tokens[selectedToken.id]?.upos ??
							selectedToken.upos)
						: ""}
					onchange={(e) =>
						correct(selectedToken!.id, {
							upos: e.currentTarget.value,
						})}
				>
					{#each UPOS as u (u)}<option value={u}>{u}</option>{/each}
				</select>
			</label>
			<label class="col-span-3 col-start-2 flex flex-col gap-1">
				<span class="text-muted">Note</span>
				<input
					class="rounded-md border border-line-strong px-2 py-1 disabled:bg-tint"
					disabled={!selectedToken}
					value={selectedToken
						? (review.tokens[selectedToken.id]?.note ?? "")
						: ""}
					oninput={(e) =>
						correct(selectedToken!.id, {
							note: e.currentTarget.value,
						})}
				/>
			</label>
		</section>
	{/if}

	<section class="mt-8 max-w-3xl" aria-label="Verdict">
		<div class="flex items-center gap-2 text-sm">
			{#each verdicts as v (v.value)}
				<button
					class={[
						"rounded-lg border-2 px-3 py-1",
						review.verdict === v.value
							? "border-ink bg-ink text-page"
							: "border-line hover:border-line-strong",
					]}
					aria-pressed={review.verdict === v.value}
					onclick={() =>
						(review.verdict =
							review.verdict === v.value ? undefined : v.value)}
				>
					{v.label}
				</button>
			{/each}
			<span class="ml-auto w-16 text-right text-xs text-faint">
				{status === "saving"
					? "Saving"
					: status === "error"
						? "Not saved"
						: status === "saved"
							? "Saved"
							: ""}
			</span>
		</div>
		<textarea
			class="mt-3 h-20 w-full rounded-lg border-2 border-line px-3 py-2 text-sm outline-none focus:border-line-strong"
			aria-label="Note"
			bind:value={review.note}></textarea>
	</section>

	{#if outcome.kind === "parsed"}
		<section class="mt-6 max-w-3xl text-sm" aria-label="Gold">
			{#if !data.heldOut}
				<div class="mb-3 flex items-center gap-3">
					<button
						class="rounded-lg border-2 border-line px-3 py-1 hover:border-line-strong"
						onclick={saveGold}
					>
						{inGold ? "Update gold" : "Save as gold"}
					</button>
					{#if inGold}
						<button
							class="text-muted hover:text-danger"
							onclick={removeGold}
						>
							Remove from gold
						</button>
					{/if}
				</div>
			{/if}
			<details>
				<summary class="cursor-pointer text-muted">CoNLL-U</summary>
				<pre
					class="mt-2 overflow-x-auto rounded-lg bg-tint p-3 text-xs">{goldBlock}</pre>
			</details>
		</section>
	{/if}

	<!-- Last, so that it appearing moves nothing above it. -->
	{#if marked.size > 0}
		<h2 class="mt-8 text-sm font-semibold text-muted">Corrected</h2>
		<div class="mt-2 overflow-x-auto pb-4">
			<DepTree tokens={corrected} {marked} />
		</div>
	{/if}
</main>
