<script lang="ts">
  // Symmetrical Chrome + Firefox store cards for the dedicated extension page.
  import { ArrowUpRight } from "@lucide/svelte";
  import Chrome from "$lib/components/icons/Chrome.svelte";
  import Firefox from "$lib/components/icons/Firefox.svelte";
  import { track } from "$lib/analytics";
  import { BROWSER_STORES, type BrowserStore } from "$lib/browser";
  import { cn } from "$lib/utils.js";

  interface Props {
    source: string;
    class?: string;
  }

  let { source, class: className }: Props = $props();

  const stores: readonly [BrowserStore, BrowserStore] = [
    BROWSER_STORES.chromium,
    BROWSER_STORES.firefox,
  ];

  function handleClick(store: BrowserStore): void {
    track("Install CTA click", { source, store: store.id });
  }
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- external browser store URLs -->
<div class={cn("grid w-full max-w-xl grid-cols-1 gap-3 sm:grid-cols-2", className)}>
  {#each stores as store (store.id)}
    <a
      href={store.href}
      onclick={() => handleClick(store)}
      class="border-border bg-card text-foreground hover:border-primary/50 hover:bg-muted/50 focus-visible:outline-foreground group flex items-center gap-3.5 rounded-lg border px-4 py-3.5 text-left transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid"
    >
      <span
        class="bg-muted text-foreground flex size-10 shrink-0 items-center justify-center rounded-md"
      >
        {#if store.id === "firefox"}
          <Firefox class="size-5" />
        {:else}
          <Chrome class="size-5" />
        {/if}
      </span>

      <span class="min-w-0 flex-1">
        <span class="block text-sm leading-tight font-semibold">{store.ctaLabel}</span>
        <span class="text-muted-foreground mt-1 block text-xs leading-tight">
          {store.browsers}
        </span>
      </span>

      <ArrowUpRight
        class="text-muted-foreground group-hover:text-primary size-4 shrink-0 transition-[color,translate] group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
      />
    </a>
  {/each}
</div>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
