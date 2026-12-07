<script lang="ts">
  import { slide } from "svelte/transition";
  import { MAX_REVIEW_INTERVAL_DAYS, recommendedPacePerDay } from "@qcards/core";
  import { anki, exportCount, plural, addDays } from "../state.svelte";
  import { WEEKDAYS, buildMonth, canGoNext, canGoPrev, diffDays } from "../calendar";
  import { saveAnkiPace } from "../actions";
  import ScreenHeader from "../ScreenHeader.svelte";
  import Toggle from "../Toggle.svelte";
  import Chevron from "../icons/Chevron.svelte";
  import Spinner from "../icons/Spinner.svelte";
  import AlertCircle from "../icons/AlertCircle.svelte";
  import {
    ALERT_ERROR,
    BTN_FAILED_MEDIA,
    BTN_FAILED_MEDIA_DONE,
    BTN_FAILED_MEDIA_IDLE,
    INPUT_SHELL,
  } from "../ui-classes";
  import Download from "../icons/Download.svelte";

  let {
    onBack,
    onDownload,
    onCopyLog,
  }: { onBack: () => void; onDownload: () => void; onCopyLog: () => void } = $props();

  const count = $derived(exportCount());

  // Was a 42-element createElement loop. The grid is now derived from the date
  // state, and the arithmetic behind it lives in calendar.ts where it is tested.
  const cells = $derived(
    buildMonth(anki.viewYear, anki.viewMonth, anki.today, anki.selected, MAX_REVIEW_INTERVAL_DAYS),
  );
  const canPrev = $derived(canGoPrev(anki.viewYear, anki.viewMonth, anki.today));
  const canNext = $derived(
    canGoNext(anki.viewYear, anki.viewMonth, anki.today, MAX_REVIEW_INTERVAL_DAYS),
  );

  const monthLabel = $derived(
    new Date(anki.viewYear, anki.viewMonth, 1).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    }),
  );

  const normalizedDays = $derived(
    Number.isFinite(anki.days) && anki.days >= 1
      ? Math.min(Math.round(anki.days), MAX_REVIEW_INTERVAL_DAYS)
      : diffDays(anki.today, anki.selected),
  );
  const perDay = $derived(recommendedPacePerDay(count, normalizedDays));

  const progressLabel = $derived(
    anki.progressPhase === "download" && anki.progressTotal > 0
      ? `${anki.progressDone} / ${anki.progressTotal}`
      : "Generating…",
  );

  function pick(date: Date): void {
    const days = diffDays(anki.today, date);
    if (days < 1 || days > MAX_REVIEW_INTERVAL_DAYS) return;
    anki.selected = date;
    anki.days = days;
  }

  /** Typing a day count moves the calendar to match it. */
  function syncFromDays(): void {
    if (!Number.isFinite(anki.days) || anki.days < 1) return;
    const clamped = Math.min(Math.round(anki.days), MAX_REVIEW_INTERVAL_DAYS);
    const target = addDays(anki.today, clamped);
    anki.selected = target;
    anki.viewYear = target.getFullYear();
    anki.viewMonth = target.getMonth();
  }

  function ensureValidDays(): void {
    if (!Number.isFinite(anki.days) || anki.days < 1) {
      anki.days = diffDays(anki.today, anki.selected);
      return;
    }
    const clamped = Math.min(Math.round(anki.days), MAX_REVIEW_INTERVAL_DAYS);
    if (anki.days !== clamped) {
      anki.days = clamped;
      syncFromDays();
    }
  }

  function prevMonth(): void {
    if (!canPrev) return;
    if (anki.viewMonth === 0) {
      anki.viewMonth = 11;
      anki.viewYear--;
    } else {
      anki.viewMonth--;
    }
  }

  function nextMonth(): void {
    if (!canNext) return;
    if (anki.viewMonth === 11) {
      anki.viewMonth = 0;
      anki.viewYear++;
    } else {
      anki.viewMonth++;
    }
  }

  function cellClass(cell: (typeof cells)[number]): string {
    const base =
      "relative aspect-square rounded-md text-sm font-normal transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
    if (cell.selected) return `${base} bg-primary text-primary-foreground font-medium`;
    if (cell.disabled) return `${base} text-muted-foreground/30 line-through pointer-events-none`;
    if (cell.outside) return `${base} text-muted-foreground/40 hover:bg-muted/50`;
    return `${base} hover:bg-muted text-foreground`;
  }
</script>

<div class="space-y-4 p-4">
  <ScreenHeader {onBack} />

  <!-- Off ships the deck with no preset and Anki keeps its own scheduling.
       On expands the picker and bundles a deadline-tuned preset. -->
  <label class="flex cursor-pointer items-center justify-between gap-3">
    <span class="text-muted-foreground text-xs">Pace deck (creates FSRS preset)</span>
    <Toggle bind:checked={anki.pace} onchange={saveAnkiPace} />
  </label>

  {#if anki.pace}
    <div transition:slide={{ duration: 200 }}>
      <div class="space-y-4">
        <div class="space-y-1">
          <label class="text-muted-foreground text-xs" for="anki-days">Days</label>
          <div class={INPUT_SHELL}>
            <input
              id="anki-days"
              type="number"
              min="1"
              max={MAX_REVIEW_INTERVAL_DAYS}
              step="1"
              bind:value={anki.days}
              oninput={syncFromDays}
              onblur={ensureValidDays}
              class="h-full w-full bg-transparent px-3 py-2 text-sm tabular-nums outline-none [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
          </div>
        </div>

        <div class="border-border space-y-2 rounded-md border p-3">
          <div class="flex items-center justify-between">
            <button
              onclick={prevMonth}
              disabled={!canPrev}
              class="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex size-8 items-center justify-center rounded-md transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-30"
              aria-label="Previous month"
            >
              <Chevron direction="left" />
            </button>
            <span class="text-foreground text-sm font-medium">{monthLabel}</span>
            <button
              onclick={nextMonth}
              disabled={!canNext}
              class="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex size-8 items-center justify-center rounded-md transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-30"
              aria-label="Next month"
            >
              <Chevron direction="right" />
            </button>
          </div>

          <div class="grid grid-cols-7">
            {#each WEEKDAYS as day (day)}
              <div class="text-muted-foreground py-1 text-center text-xs font-normal">{day}</div>
            {/each}
          </div>

          <div class="grid grid-cols-7">
            {#each cells as cell (cell.date.getTime())}
              <button
                type="button"
                disabled={cell.disabled}
                onclick={() => pick(cell.date)}
                class={cellClass(cell)}
              >
                <span>{cell.day}</span>
                {#if cell.today && !cell.selected}
                  <span
                    class="bg-primary absolute top-1 left-1/2 size-1 -translate-x-1/2 rounded-full"
                  ></span>
                {/if}
              </button>
            {/each}
          </div>
        </div>

        <p class="text-muted-foreground text-center text-xs">
          Recommended pace: ~{perDay}
          {plural(perDay)}/day
        </p>
      </div>
    </div>
  {/if}

  {#if anki.error}
    <p role="alert" class={ALERT_ERROR}>
      <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
      <span class="break-words">{anki.error}</span>
    </p>
  {/if}

  {#if anki.failedUrls.length === 0}
    <button
      onclick={onDownload}
      disabled={anki.generating}
      class="ring-offset-background focus-visible:ring-ring bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 w-full items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-80"
    >
      {#if anki.generating}
        <Spinner class="h-4 w-4 animate-spin" />
      {:else}
        <Download />
      {/if}
      <span>{anki.generating ? progressLabel : "Download"}</span>
    </button>
  {:else}
    <!-- Replaces the Download slot once generation finished with at least one
         media failure. The .apkg already downloaded, since Anki tolerates
         missing media; this copies the URL list for diagnosis. -->
    <button
      onclick={onCopyLog}
      disabled={anki.failedCopied}
      class="{BTN_FAILED_MEDIA} {anki.failedCopied ? BTN_FAILED_MEDIA_DONE : BTN_FAILED_MEDIA_IDLE}"
    >
      {#if anki.failedCopied}
        <span>Log copied</span>
      {:else}
        <span class="flex w-full items-center justify-between gap-2">
          <span class="flex items-center gap-2">
            <AlertCircle class="text-destructive h-4 w-4 shrink-0" />
            <span class="text-foreground">
              <span class="tabular-nums">{anki.failedUrls.length}</span> media left out
            </span>
          </span>
          <span class="text-muted-foreground text-xs">Copy log</span>
        </span>
      {/if}
    </button>
  {/if}
</div>
