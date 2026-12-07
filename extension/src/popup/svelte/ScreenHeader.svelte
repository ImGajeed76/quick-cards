<script lang="ts">
  import ArrowLeft from "./icons/ArrowLeft.svelte";
  import { exportCount, plural } from "./state.svelte";
  import { BTN_BACK } from "./ui-classes";

  // The Back link and card count that head every secondary screen.
  let { onBack, disabled = false }: { onBack?: () => void; disabled?: boolean } = $props();

  const count = $derived(exportCount());
</script>

<div class="flex items-center justify-between">
  {#if disabled}
    <button
      disabled
      class="text-muted-foreground/40 pointer-events-none -ml-1 inline-flex items-center gap-1.5 rounded-sm text-sm"
    >
      <ArrowLeft />
      Back
    </button>
  {:else}
    <button onclick={onBack} class={BTN_BACK}>
      <ArrowLeft />
      Back
    </button>
  {/if}
  <span class="text-muted-foreground text-sm">
    <strong class="text-foreground font-semibold tabular-nums">{count}</strong>
    {plural(count)}
  </span>
</div>
