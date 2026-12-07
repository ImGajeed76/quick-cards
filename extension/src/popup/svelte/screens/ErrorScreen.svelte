<script lang="ts">
  import PrivacyLink from "../PrivacyLink.svelte";
  import AlertCircle from "../icons/AlertCircle.svelte";

  let { onPrivacy }: { onPrivacy: () => void } = $props();
</script>

<div class="p-4">
  <div class="flex flex-col items-center gap-3 py-8">
    <AlertCircle class="text-muted-foreground h-6 w-6" strokeWidth={1.5} />
    <p class="text-muted-foreground text-sm">Open a Quizlet set to get started</p>
  </div>
  <!-- Also here, not just on Main: opening the popup on any other tab lands
       on this screen, and the opt-out has to stay reachable from it. -->
  <PrivacyLink onOpen={onPrivacy} />
</div>
