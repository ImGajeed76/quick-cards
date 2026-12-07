<script lang="ts">
  import { ui } from "../state.svelte";
  import { saveAnalytics } from "../actions";
  import ArrowLeft from "../icons/ArrowLeft.svelte";
  import Toggle from "../Toggle.svelte";
  import { BTN_BACK } from "../ui-classes";

  // SENT must list every track() call in actions.ts. Stating it exhaustively is
  // what makes the opt-out credible, so a new event means a new bullet here.
  let { onBack }: { onBack: () => void } = $props();

  const SENT = [
    "That an export happened, and which format",
    'The deadline range you picked, for example "4-7 days"',
    "How many sets a merge combined, and whether duplicates were removed",
    "Whether a Knowt import succeeded, needed a sign-in, or failed",
  ];

  const NEVER_SENT = [
    "Card content, terms or definitions",
    "Set titles",
    "Anything you paste",
  ];
</script>

<div class="space-y-4 p-4">
  <button onclick={onBack} class={BTN_BACK}>
    <ArrowLeft />
    Back
  </button>

  <div class="space-y-1">
    <h2 class="text-foreground text-lg leading-snug font-medium">Privacy</h2>
    <p class="text-muted-foreground text-sm">
      Your cards stay on this device unless you import them to Knowt. Conversion happens in your
      browser.
    </p>
  </div>

  <label
    class="border-border hover:bg-muted/30 flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2.5 transition-colors duration-150"
  >
    <span class="text-foreground text-sm">Send anonymous usage events</span>
    <Toggle bind:checked={ui.analytics} onchange={saveAnalytics} />
  </label>

  <div class="space-y-3">
    <div class="space-y-1">
      <h3 class="text-foreground text-xs font-medium">What is sent</h3>
      <ul class="text-muted-foreground space-y-1 text-xs">
        {#each SENT as item (item)}
          <li class="flex gap-1.5"><span aria-hidden="true">&middot;</span>{item}</li>
        {/each}
      </ul>
    </div>

    <div class="space-y-1">
      <h3 class="text-foreground text-xs font-medium">Never sent</h3>
      <ul class="text-muted-foreground space-y-1 text-xs">
        {#each NEVER_SENT as item (item)}
          <li class="flex gap-1.5"><span aria-hidden="true">&middot;</span>{item}</li>
        {/each}
      </ul>
    </div>
  </div>

  <p class="text-muted-foreground border-border border-t pt-3 text-xs">
    Events go to analytics.oseifert.ch, which I host myself. No account, no cookies, no
    fingerprinting. I use them to see which parts of the extension get used, so I know what to
    improve. They are never sold or shared.
  </p>
</div>
