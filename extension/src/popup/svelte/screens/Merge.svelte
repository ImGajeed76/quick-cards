<script lang="ts">
  import { ui, plural, type MergeSetEntry } from "../state.svelte";
  import { countDuplicates } from "../dedup";
  import ArrowLeft from "../icons/ArrowLeft.svelte";
  import Combine from "../icons/Combine.svelte";
  import Toggle from "../Toggle.svelte";

  let { onBack, onMerge }: { onBack: () => void; onMerge: () => void } = $props();

  const selected = $derived(ui.mergeSets.filter((s) => s.checked));
  const selectedCards = $derived(selected.reduce((sum, s) => sum + s.cards, 0));
  const canMerge = $derived(selected.length >= 2);

  /** How many cards a merge would drop. Uses the same dedup helper as
   *  mergeAndExport so the preview count cannot drift from the output. */
  const duplicates = $derived.by(() => {
    if (!ui.dedupEnabled || selected.length < 2) return 0;
    return countDuplicates(selected.flatMap((s: MergeSetEntry) => s.cardData));
  });
</script>

<div class="space-y-4 p-4">
  <button
    onclick={onBack}
    class="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-1 inline-flex items-center gap-1.5 rounded-sm text-sm transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
  >
    <ArrowLeft />
    Back
  </button>

  <div class="custom-scrollbar max-h-64 space-y-1.5 overflow-y-auto">
    {#each ui.mergeSets as set (set.id)}
      <label
        class="flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 transition-colors duration-150 {set.checked
          ? 'border-primary/40 bg-primary/5'
          : 'border-border hover:bg-muted/30'}"
      >
        <input
          type="checkbox"
          bind:checked={set.checked}
          class="border-input accent-primary mt-0.5 h-4 w-4 rounded"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class="text-foreground truncate text-sm font-medium">{set.title}</span>
            {#if set.current}
              <span
                class="text-primary bg-primary/15 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium"
              >
                current
              </span>
            {/if}
          </div>
          <span class="text-muted-foreground text-xs tabular-nums">
            {set.cards}
            {plural(set.cards)}
          </span>
        </div>
      </label>
    {/each}
  </div>

  <div class="space-y-2">
    <div class="text-muted-foreground text-center text-xs">
      <span class="tabular-nums">{selected.length}</span>
      {plural(selected.length, "set")} &middot;
      <strong class="text-foreground font-semibold tabular-nums">{selectedCards}</strong>
      {plural(selectedCards)} total
    </div>

    <label
      class="border-border hover:bg-muted/30 flex cursor-pointer items-center justify-between rounded-md border px-3 py-2 transition-colors duration-150"
    >
      <span class="text-muted-foreground text-xs">Remove duplicates</span>
      <div class="flex items-center gap-2">
        <span class="text-primary text-xs font-medium tabular-nums">
          {duplicates > 0 ? `-${duplicates}` : ""}
        </span>
        <Toggle bind:checked={ui.dedupEnabled} />
      </div>
    </label>

    <button
      onclick={onMerge}
      disabled={!canMerge}
      class="ring-offset-background focus-visible:ring-ring bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 w-full items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
    >
      <Combine />
      Merge &amp; Export
    </button>
  </div>
</div>
