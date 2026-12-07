<script lang="ts">
  import { ui } from "./state.svelte";
  import {
    openMerge,
    mergeAndExport,
    openExport,
    closeExport,
    copyFromMain,
    copyFromExport,
    download,
    copyPdfFailedLog,
    openAnki,
    closeAnki,
    downloadAnki,
    copyFailedLog,
    openKnowt,
    runKnowtImport,
    openKnowtLogin,
    openKnowtSet,
    knowtTryAgain,
    closePopup,
    openPrivacy,
  } from "./actions";
  import Loading from "./screens/Loading.svelte";
  import ErrorScreen from "./screens/ErrorScreen.svelte";
  import Main from "./screens/Main.svelte";
  import Merge from "./screens/Merge.svelte";
  import Export from "./screens/Export.svelte";
  import Anki from "./screens/Anki.svelte";
  import Knowt from "./screens/Knowt.svelte";
  import Privacy from "./screens/Privacy.svelte";

  // Privacy is reachable from Main and from the error screen, so Back returns
  // to whichever one opened it rather than a fixed screen.
  let privacyReturn: "main" | "error" = $state("main");

  function showPrivacy(): void {
    privacyReturn = ui.screen === "error" ? "error" : "main";
    openPrivacy();
  }
</script>

{#if ui.screen === "loading"}
  <Loading />
{:else if ui.screen === "error"}
  <ErrorScreen onPrivacy={showPrivacy} />
{:else if ui.screen === "main"}
  <Main
    onExport={openExport}
    onMerge={openMerge}
    onCopy={copyFromMain}
    onPrivacy={showPrivacy}
  />
{:else if ui.screen === "merge"}
  <Merge onBack={() => (ui.screen = "main")} onMerge={mergeAndExport} />
{:else if ui.screen === "export"}
  <Export
    onBack={closeExport}
    onCopy={copyFromExport}
    onKnowt={openKnowt}
    onAnki={openAnki}
    onDownload={download}
    onCopyPdfLog={copyPdfFailedLog}
  />
{:else if ui.screen === "anki"}
  <Anki onBack={closeAnki} onDownload={downloadAnki} onCopyLog={copyFailedLog} />
{:else if ui.screen === "knowt"}
  <Knowt
    onBack={() => (ui.screen = "export")}
    onImport={runKnowtImport}
    onLogin={openKnowtLogin}
    onOpenSet={openKnowtSet}
    onDone={closePopup}
    onRetry={knowtTryAgain}
  />
{:else if ui.screen === "privacy"}
  <Privacy onBack={() => (ui.screen = privacyReturn)} />
{/if}
