<script lang="ts">
  import { ui } from "./state.svelte";

  // Naming the opted-out state here means the switch is verifiable without
  // opening the screen, which is the opposite of burying it.
  let { onOpen }: { onOpen: () => void } = $props();
</script>

<div class="flex justify-center pt-1">
  <button
    onclick={onOpen}
    class="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm text-xs transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
  >
    {ui.analytics ? "Privacy" : "Privacy · analytics off"}
  </button>
</div>
