<script lang="ts">
  import Spinner from "../icons/Spinner.svelte";
</script>

<div class="p-4">
  <div class="flex items-center justify-center gap-2 py-8">
    <Spinner class="text-primary h-4 w-4 animate-spin" />
    <span class="text-muted-foreground text-sm">Scanning cards...</span>
  </div>
</div>
