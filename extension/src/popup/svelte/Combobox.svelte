<script lang="ts">
  import { clickOutside } from "./click-outside";
  import Chevron from "./icons/Chevron.svelte";
  import Check from "./icons/Check.svelte";

  // One component for both separator pickers.
  let {
    label,
    value = $bindable(),
    presets,
    placeholder = "e.g. |",
    onchange,
  }: {
    label: string;
    value: string;
    presets: string[];
    placeholder?: string;
    onchange?: () => void;
  } = $props();

  let open = $state(false);

  function pick(preset: string): void {
    value = preset;
    open = false;
    onchange?.();
  }
</script>

<div class="flex-1 space-y-1">
  <label class="text-muted-foreground text-xs" for={`sep-${label}`}>{label}</label>
  <!-- The boundary spans the trigger too. Scoped to the popover, the capture
       phase closed before the chevron's own click reopened it. -->
  <div class="relative" use:clickOutside={() => (open = false)}>
    <div
      class="border-input bg-background ring-offset-background flex h-9 w-full items-center rounded-md border text-sm {open
        ? 'ring-ring ring-2 ring-offset-2'
        : ''}"
    >
      <input
        id={`sep-${label}`}
        type="text"
        bind:value
        onfocus={() => (open = true)}
        onkeydown={(e) => e.key === "Escape" && (open = false)}
        oninput={() => onchange?.()}
        class="placeholder:text-muted-foreground h-full w-full bg-transparent px-3 py-2 text-sm outline-none"
        {placeholder}
      />
      <button
        type="button"
        onclick={() => (open = !open)}
        class="text-muted-foreground hover:text-foreground flex h-full items-center px-2 transition-colors duration-150"
        aria-label="Show presets"
      >
        <span
          class="inline-flex transition-transform duration-200"
          style={open ? "transform: rotate(180deg)" : ""}
        >
          <Chevron class="h-4 w-4 opacity-50" />
        </span>
      </button>
    </div>

    {#if open}
      <div
        class="bg-popover text-popover-foreground ring-foreground/10 absolute z-50 mt-1 w-full rounded-md p-1 shadow-md ring-1"
      >
        {#each presets as preset (preset)}
          <button
            type="button"
            onclick={() => pick(preset)}
            class="hover:bg-accent hover:text-accent-foreground flex w-full items-center justify-between rounded-sm py-1.5 pr-2 pl-2 text-sm transition-colors duration-150 outline-none"
          >
            <span>{preset}</span>
            {#if value === preset}
              <Check class="text-primary h-4 w-4" />
            {/if}
          </button>
        {/each}
      </div>
    {/if}
  </div>
</div>
