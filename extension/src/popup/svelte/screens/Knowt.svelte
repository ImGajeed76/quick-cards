<script lang="ts">
  import { knowt, exportCount, plural } from "../state.svelte";
  import ScreenHeader from "../ScreenHeader.svelte";
  import UploadCloud from "../icons/UploadCloud.svelte";
  import ExternalLink from "../icons/ExternalLink.svelte";
  import LogIn from "../icons/LogIn.svelte";
  import CheckCircle from "../icons/CheckCircle.svelte";
  import AlertCircle from "../icons/AlertCircle.svelte";
  import Refresh from "../icons/Refresh.svelte";
  import Info from "../icons/Info.svelte";
  import Spinner from "../icons/Spinner.svelte";
  import { BTN_OUTLINE, BTN_PRIMARY_ICON, INPUT_SHELL } from "../ui-classes";

  let {
    onBack,
    onImport,
    onLogin,
    onOpenSet,
    onDone,
    onRetry,
  }: {
    onBack: () => void;
    onImport: () => void;
    onLogin: () => void;
    onOpenSet: () => void;
    onDone: () => void;
    onRetry: () => void;
  } = $props();

  const count = $derived(exportCount());
  const importDisabled = $derived(knowt.importing || knowt.title.trim().length === 0);
</script>

<div class="space-y-4 p-4">
  {#if knowt.step === "form"}
    <div class="space-y-4">
      <ScreenHeader {onBack} />

      <p class="text-muted-foreground text-xs">Create a new flashcard set on your Knowt account.</p>

      <div class="space-y-1">
        <label class="text-muted-foreground text-xs" for="knowt-title">Title</label>
        <div
          class={INPUT_SHELL}
        >
          <input
            id="knowt-title"
            type="text"
            bind:value={knowt.title}
            maxlength="100"
            class="placeholder:text-muted-foreground h-full w-full bg-transparent px-3 py-2 text-sm outline-none"
            placeholder="Set title"
          />
        </div>
      </div>

      <div class="space-y-1">
        <label class="text-muted-foreground text-xs" for="knowt-desc">
          Description <span class="opacity-60">(optional)</span>
        </label>
        <textarea
          id="knowt-desc"
          bind:value={knowt.description}
          rows="2"
          maxlength="300"
          class="border-input bg-background ring-offset-background focus-visible:ring-ring placeholder:text-muted-foreground custom-scrollbar w-full resize-none rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          placeholder="Short description"
        ></textarea>
      </div>

      <p class="text-muted-foreground flex items-start gap-1.5 text-[11px] leading-snug">
        <Info class="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" />
        <span>Will be created as a private set. You can make it public from Knowt later.</span>
      </p>

      <button onclick={onImport} disabled={importDisabled} class={BTN_PRIMARY_ICON}>
        <UploadCloud />
        Import to Knowt
      </button>
    </div>
  {:else if knowt.step === "needsAuth"}
    <div class="space-y-4">
      <ScreenHeader {onBack} />

      <div class="flex flex-col items-center gap-3 py-6 text-center">
        <div class="bg-muted rounded-full p-3">
          <LogIn class="text-muted-foreground h-5 w-5" />
        </div>
        <div class="space-y-1">
          <p class="text-foreground text-sm font-medium">Sign in to Knowt</p>
          <p class="text-muted-foreground max-w-[240px] text-xs leading-snug">
            We'll open Knowt in a new tab. After signing in, come back and click Import again.
          </p>
        </div>
      </div>

      <button onclick={onLogin} class={BTN_PRIMARY_ICON}>
        <ExternalLink />
        Open Knowt
      </button>
    </div>
  {:else if knowt.step === "importing"}
    <div class="space-y-4">
      <!-- Back is disabled mid-import: leaving would orphan a half-written set. -->
      <ScreenHeader disabled />

      <div class="flex flex-col items-center gap-3 py-8 text-center">
        <Spinner class="text-primary h-6 w-6 animate-spin" />
        <div class="space-y-1">
          <p class="text-foreground text-sm font-medium">Creating set on Knowt…</p>
          <p class="text-muted-foreground text-xs">
            Uploading <span class="tabular-nums">{count}</span>
            {plural(count)}
          </p>
        </div>
      </div>
    </div>
  {:else if knowt.step === "success"}
    <div class="space-y-4">
      <div class="flex flex-col items-center gap-3 py-6 text-center">
        <div class="bg-primary/15 rounded-full p-3">
          <CheckCircle class="text-primary h-6 w-6" />
        </div>
        <div class="space-y-1">
          <p class="text-foreground text-sm font-medium">Set created on Knowt</p>
          <p class="text-muted-foreground text-xs">
            <span class="tabular-nums">{count}</span>
            {plural(count)} imported successfully.
          </p>
          {#if knowt.failedImages > 0}
            <p class="text-muted-foreground text-[11px]">
              <span class="tabular-nums">{knowt.failedImages}</span>
              {knowt.failedImages === 1 ? "image" : "images"} could not be uploaded.
            </p>
          {/if}
        </div>
      </div>

      <div class="space-y-2">
        <button onclick={onOpenSet} class={BTN_PRIMARY_ICON}>
          <ExternalLink />
          Open in Knowt
        </button>
        <button onclick={onDone} class={BTN_OUTLINE}>Done</button>
      </div>
    </div>
  {:else}
    <div class="space-y-4">
      <ScreenHeader {onBack} />

      <div class="flex flex-col items-center gap-3 py-6 text-center">
        <div class="bg-muted rounded-full p-3">
          <AlertCircle class="text-destructive h-6 w-6" strokeWidth={1.5} />
        </div>
        <div class="space-y-1">
          <p class="text-foreground text-sm font-medium">Import failed</p>
          <p class="text-muted-foreground max-w-[260px] text-xs leading-snug">
            {knowt.error || "Your Knowt session may have expired. Sign in again and retry."}
          </p>
        </div>
      </div>

      <button onclick={onRetry} class={BTN_PRIMARY_ICON}>
        <Refresh />
        Try again
      </button>
    </div>
  {/if}
</div>
