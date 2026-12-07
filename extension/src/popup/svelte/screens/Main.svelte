<script lang="ts">
  import { slide } from "svelte/transition";
  import { ui, cardCount, plural } from "../state.svelte";
  import Combine from "../icons/Combine.svelte";
  import Download from "../icons/Download.svelte";
  import PrivacyLink from "../PrivacyLink.svelte";
  import Chevron from "../icons/Chevron.svelte";

  const PREVIEW_LIMIT = 20;

  let {
    onExport,
    onMerge,
    onCopy,
    onPrivacy,
  }: {
    onExport: () => void;
    onMerge: () => void;
    onCopy: () => void;
    onPrivacy: () => void;
  } = $props();

  const count = $derived(cardCount());
  const shown = $derived(ui.originalSet?.cards.slice(0, PREVIEW_LIMIT) ?? []);
  const remaining = $derived(Math.max(0, count - PREVIEW_LIMIT));
</script>

<div class="space-y-3 p-4">
  <!-- Header: count + copy -->
  <div class="flex items-center justify-between">
    <span class="text-muted-foreground text-sm">
      <strong class="text-foreground text-base font-semibold tabular-nums">{count}</strong>
      {plural(count)}
    </span>
    <button
      onclick={onCopy}
      disabled={ui.copied}
      class="ring-offset-background focus-visible:ring-ring inline-flex h-9 w-20 items-center justify-center rounded-md text-sm font-medium whitespace-nowrap transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none {ui.copied
        ? 'bg-primary/20 text-primary'
        : 'bg-primary text-primary-foreground hover:bg-primary/90'}"
    >
      {ui.copied ? "Copied" : "Copy"}
    </button>
  </div>

  <!-- Preview (collapsible) -->
  <div>
    <button
      onclick={() => (ui.preview = !ui.preview)}
      class="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex items-center gap-1.5 rounded-sm text-sm transition-colors duration-150 select-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
    >
      <span
        class="inline-flex transition-transform duration-200"
        style={ui.preview ? "transform: rotate(90deg)" : ""}
      >
        <Chevron direction="right" class="h-3.5 w-3.5 opacity-60" />
      </span>
      Preview
    </button>

    {#if ui.preview}
      <div
        transition:slide={{ duration: 200 }}
        class="border-border custom-scrollbar mt-2 max-h-36 overflow-y-auto rounded-md border"
      >
        <!-- Card text is escaped by the text bindings below. This renders
             scraped Quizlet content, so it must never become raw HTML. -->
        <table class="w-full text-xs">
          <tbody>
            {#each shown as card, i (i)}
              <tr class="border-border border-b last:border-0 {i % 2 === 1 ? 'bg-muted/30' : ''}">
                <td class="text-foreground w-[40%] max-w-0 truncate px-2.5 py-1.5 font-medium">
                  {card.term}
                </td>
                <td class="text-muted-foreground max-w-0 truncate px-2.5 py-1.5">
                  {card.definition}
                </td>
              </tr>
            {/each}
            {#if remaining > 0}
              <tr>
                <td colspan="2" class="text-muted-foreground px-2.5 py-1.5 text-center text-xs">
                  ... and {remaining} more
                </td>
              </tr>
            {/if}
          </tbody>
        </table>
      </div>
    {/if}
  </div>

  <!-- Action buttons -->
  <div class="space-y-2">
    <button
      onclick={onExport}
      class="ring-offset-background focus-visible:ring-ring border-input bg-background hover:bg-accent hover:text-accent-foreground inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
    >
      <Download />
      Export options
    </button>

    {#if ui.otherSets.length > 0}
      <button
        onclick={onMerge}
        class="ring-offset-background focus-visible:ring-ring border-input bg-background hover:bg-accent hover:text-accent-foreground inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <Combine />
        Merge sets
        <span
          class="bg-primary/15 text-primary inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums"
        >
          {ui.otherSets.length + 1}
        </span>
      </button>
    {/if}
  </div>

  <PrivacyLink onOpen={onPrivacy} />
</div>
