<script lang="ts">
  import { TERM_SEP_PRESETS, CARD_SEP_PRESETS } from "@qcards/core";
  import { pdf, ui } from "../state.svelte";
  import { saveSeparators } from "../actions";
  import ScreenHeader from "../ScreenHeader.svelte";
  import Combobox from "../Combobox.svelte";
  import UploadCloud from "../icons/UploadCloud.svelte";
  import Spinner from "../icons/Spinner.svelte";
  import AlertCircle from "../icons/AlertCircle.svelte";
  import {
    ALERT_ERROR,
    BTN_COPY,
    BTN_COPY_DONE,
    BTN_COPY_IDLE,
    BTN_FAILED_MEDIA,
    BTN_FAILED_MEDIA_DONE,
    BTN_FAILED_MEDIA_IDLE,
    BTN_OUTLINE,
    BTN_OUTLINE_ICON,
  } from "../ui-classes";

  let {
    onBack,
    onCopy,
    onKnowt,
    onAnki,
    onDownload,
    onCopyPdfLog,
  }: {
    onBack: () => void;
    onCopy: () => void;
    onKnowt: () => void;
    onAnki: () => void;
    onDownload: (kind: "txt" | "csv" | "json" | "pdf-list" | "pdf-cards") => void;
    onCopyPdfLog: () => void;
  } = $props();

  // One entry each, so the five buttons cannot drift apart.
  const downloads = [
    { kind: "txt", label: "TXT", isPdf: false },
    { kind: "csv", label: "CSV", isPdf: false },
    { kind: "json", label: "JSON", isPdf: false },
    { kind: "pdf-list", label: "PDF - Vocab list", isPdf: true },
    { kind: "pdf-cards", label: "PDF - Flashcards", isPdf: true },
  ] as const;
</script>

<div class="space-y-4 p-4">
  <ScreenHeader {onBack} />

  <div>
    <div class="flex gap-2">
      <Combobox
        label="Term-Def separator"
        bind:value={ui.termSep}
        presets={TERM_SEP_PRESETS}
        onchange={saveSeparators}
      />
      <Combobox
        label="Card separator"
        bind:value={ui.cardSep}
        presets={CARD_SEP_PRESETS}
        placeholder="e.g. --"
        onchange={saveSeparators}
      />
    </div>
  </div>

  <div class="space-y-2">
    <button
      onclick={onCopy}
      disabled={ui.exportCopied}
      class="{BTN_COPY} {ui.exportCopied ? BTN_COPY_DONE : BTN_COPY_IDLE}"
    >
      {ui.exportCopied ? "Copied" : "Copy to clipboard"}
    </button>

    <button onclick={onKnowt} class={BTN_OUTLINE_ICON}>
      <UploadCloud />
      Import to Knowt
    </button>

    <div class="flex items-center gap-3 py-1">
      <div class="bg-border h-px flex-1"></div>
      <span class="text-muted-foreground text-xs">Download as file</span>
      <div class="bg-border h-px flex-1"></div>
    </div>

    <button onclick={onAnki} class={BTN_OUTLINE}>Anki (.apkg)</button>
    {#each downloads as item (item.kind)}
      <button
        onclick={() => onDownload(item.kind)}
        disabled={item.isPdf && pdf.busy !== ""}
        class="{BTN_OUTLINE} gap-2 disabled:pointer-events-none disabled:opacity-60"
      >
        {#if pdf.busy === item.kind}
          <Spinner class="h-4 w-4 animate-spin" />
          <span>Generating...</span>
        {:else}
          {item.label}
        {/if}
      </button>
    {/each}

    {#if pdf.error}
      <p role="alert" class={ALERT_ERROR}>
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <span class="break-words">{pdf.error}</span>
      </p>
    {:else if pdf.failedUrls.length > 0}
      <button
        onclick={onCopyPdfLog}
        disabled={pdf.failedCopied}
        class="{BTN_FAILED_MEDIA} {pdf.failedCopied ? BTN_FAILED_MEDIA_DONE : BTN_FAILED_MEDIA_IDLE}"
      >
        {#if pdf.failedCopied}
          <span>Log copied</span>
        {:else}
          <span class="flex w-full items-center justify-between gap-2">
            <span class="flex items-center gap-2">
              <AlertCircle class="text-destructive h-4 w-4 shrink-0" />
              <span class="text-foreground">
                <span class="tabular-nums">{pdf.failedUrls.length}</span>
                {pdf.failedUrls.length === 1 ? "image" : "images"} left out
              </span>
            </span>
            <span class="text-muted-foreground text-xs">Copy log</span>
          </span>
        {/if}
      </button>
    {/if}
  </div>
</div>
