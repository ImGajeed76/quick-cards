<script lang="ts">
  // Adaptive extension install CTA: matches Firefox or Chromium in one click,
  // keeps the other store one click away, and offers an equal chooser elsewhere.
  import { onMount } from "svelte";
  import { resolve } from "$app/paths";
  import { ArrowUpRight, ChevronDown, Puzzle } from "@lucide/svelte";
  import { Button, buttonVariants, type ButtonVariant } from "$lib/components/ui/button";
  import * as Popover from "$lib/components/ui/popover";
  import Chrome from "$lib/components/icons/Chrome.svelte";
  import Firefox from "$lib/components/icons/Firefox.svelte";
  import { track } from "$lib/analytics";
  import { BROWSER_STORES, orderedStores, type BrowserStore } from "$lib/browser";
  import { browserState } from "$lib/browser-state.svelte";
  import { cn } from "$lib/utils.js";

  interface Props {
    source: string;
    size?: "sm" | "default" | "lg";
    variant?: Extract<ButtonVariant, "default" | "outline">;
    mode?: "split" | "header";
    align?: "start" | "center" | "end";
    class?: string;
  }

  let {
    source,
    size = "default",
    variant = "default",
    mode = "split",
    align,
    class: className,
  }: Props = $props();

  let open = $state(false);
  let splitAnchor = $state<HTMLDivElement | null>(null);

  onMount(() => {
    browserState.init();
  });

  const activeStore = $derived<BrowserStore | null>(
    browserState.mounted && browserState.target !== "other"
      ? BROWSER_STORES[browserState.target]
      : null,
  );

  const stores = $derived(orderedStores(browserState.target));
  const menuAlign = $derived(align ?? (mode === "header" ? "end" : "start"));
  const fallbackHref = `${resolve("/extension")}#install`;

  const mainSizeClass = $derived(
    size === "lg"
      ? "h-12 gap-2 px-5 text-base"
      : size === "sm"
        ? "h-8 gap-1.5 px-2.5 text-sm"
        : "h-9 gap-2 px-3.5 text-sm",
  );

  // Keeps the button footprint steady across SSR fallback and mounted browser
  // states so centered/wrapping hero rows do not shift or wrap on hydration.
  const footprintClass = $derived(
    mode === "header"
      ? "min-w-40"
      : size === "lg"
        ? "min-w-56"
        : size === "sm"
          ? "min-w-46"
          : "min-w-49",
  );

  const chevronSizeClass = $derived(
    size === "lg" ? "h-12 px-3" : size === "sm" ? "h-8 px-2" : "h-9 px-2.5",
  );

  // For variant="default", buttonVariants sets `border border-transparent
  // bg-clip-padding`. Drop inner borders so no dark 1px seam shows between
  // halves, keep outer border-transparent intact, and draw the hairline
  // divider inside the chevron's padding box with ::before.
  const splitMainEdgeClass = $derived(
    variant === "outline"
      ? "flex-1 rounded-r-none focus-visible:z-10"
      : "flex-1 rounded-r-none border-r-0 focus-visible:z-10",
  );

  const splitChevronEdgeClass = $derived(
    variant === "outline"
      ? "-ml-px rounded-l-none border-l border-border dark:border-l-input focus-visible:z-10"
      : "relative rounded-l-none border-l-0 focus-visible:z-10 before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-px before:bg-primary-foreground/20",
  );

  function handleStoreClick(store: BrowserStore): void {
    open = false;
    track("Install CTA click", { source, store: store.id });
  }
</script>

{#snippet storeIcon(id: BrowserStore["id"], iconClass = "size-4")}
  {#if id === "firefox"}
    <Firefox class={iconClass} />
  {:else}
    <Chrome class={iconClass} />
  {/if}
{/snippet}

{#snippet storeMenu(customAnchor?: HTMLElement | null)}
  <Popover.Content
    role="dialog"
    aria-label="Choose browser store"
    align={menuAlign}
    sideOffset={8}
    collisionPadding={12}
    customAnchor={customAnchor ?? undefined}
    class="w-68 gap-1 p-1.5"
  >
    <!-- eslint-disable svelte/no-navigation-without-resolve -- external browser store URLs -->
    {#each stores as store (store.id)}
      <a
        href={store.href}
        onclick={() => handleStoreClick(store)}
        class="hover:bg-muted focus-visible:bg-muted focus-visible:ring-ring flex items-center gap-3 rounded-md px-2.5 py-2.5 text-left transition-colors outline-none focus-visible:ring-1"
      >
        <span
          class="border-border/60 bg-background/60 text-foreground flex size-8 shrink-0 items-center justify-center rounded-md border"
        >
          {@render storeIcon(store.id, "size-4")}
        </span>
        <span class="min-w-0 flex-1">
          <span class="text-foreground block text-sm leading-tight font-medium">
            {store.storeName}
          </span>
          <span class="text-muted-foreground mt-0.5 block text-xs leading-tight">
            {store.browsers}
          </span>
        </span>
        <ArrowUpRight class="text-muted-foreground/70 size-3.5 shrink-0" />
      </a>
    {/each}
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
  </Popover.Content>
{/snippet}

{#if !browserState.mounted}
  <Button
    href={fallbackHref}
    {variant}
    size={size === "lg" ? "lg" : size === "sm" ? "sm" : "default"}
    class={cn(mainSizeClass, footprintClass, className)}
  >
    {#if mode !== "header"}
      <Puzzle class="size-4" />
    {/if}
    Get the extension
  </Button>
{:else if mode === "header"}
  {#if activeStore}
    <Button
      href={activeStore.href}
      onclick={() => handleStoreClick(activeStore)}
      {variant}
      size="sm"
      class={cn(mainSizeClass, footprintClass, className)}
    >
      {@render storeIcon(activeStore.id, "size-3.5")}
      {activeStore.ctaLabel}
    </Button>
  {:else}
    <Popover.Root bind:open>
      <Popover.Trigger
        class={cn(
          buttonVariants({ variant, size: "sm" }),
          mainSizeClass,
          footprintClass,
          "cursor-pointer",
          className,
        )}
      >
        Get the extension
        <ChevronDown
          class={cn("size-3.5 opacity-80 transition-transform duration-150", open && "rotate-180")}
        />
      </Popover.Trigger>
      {@render storeMenu()}
    </Popover.Root>
  {/if}
{:else if activeStore}
  <div bind:this={splitAnchor} class={cn("inline-flex items-stretch", footprintClass, className)}>
    <Button
      href={activeStore.href}
      onclick={() => handleStoreClick(activeStore)}
      {variant}
      size={size === "lg" ? "lg" : size === "sm" ? "sm" : "default"}
      class={cn(mainSizeClass, splitMainEdgeClass)}
    >
      {@render storeIcon(activeStore.id, size === "sm" ? "size-3.5" : "size-4")}
      {activeStore.ctaLabel}
    </Button>
    <Popover.Root bind:open>
      <Popover.Trigger
        aria-label="Choose browser store"
        class={cn(
          buttonVariants({
            variant,
            size: size === "lg" ? "lg" : size === "sm" ? "sm" : "default",
          }),
          chevronSizeClass,
          splitChevronEdgeClass,
          "cursor-pointer",
        )}
      >
        <ChevronDown
          class={cn("size-3.5 opacity-85 transition-transform duration-150", open && "rotate-180")}
        />
      </Popover.Trigger>
      {@render storeMenu(splitAnchor)}
    </Popover.Root>
  </div>
{:else}
  <Popover.Root bind:open>
    <Popover.Trigger
      class={cn(
        buttonVariants({ variant, size: size === "lg" ? "lg" : size === "sm" ? "sm" : "default" }),
        mainSizeClass,
        footprintClass,
        "cursor-pointer",
        className,
      )}
    >
      <Puzzle class="size-4" />
      Get the extension
      <ChevronDown
        class={cn("size-3.5 opacity-85 transition-transform duration-150", open && "rotate-180")}
      />
    </Popover.Trigger>
    {@render storeMenu()}
  </Popover.Root>
{/if}
