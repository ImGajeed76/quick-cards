<script lang="ts">
  // Stroke weight varies by context: the Knowt error and empty states draw it
  // lighter than the inline "media failed" badge.
  let {
    class: cls = "h-4 w-4",
    strokeWidth = 2,
  }: { class?: string; strokeWidth?: number } = $props();
</script>

<svg
  class={cls}
  aria-hidden="true"
  xmlns="http://www.w3.org/2000/svg"
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={strokeWidth}
  stroke-linecap="round"
  stroke-linejoin="round"
>
  <circle cx="12" cy="12" r="10" />
  <line x1="12" y1="8" x2="12" y2="12" />
  <line x1="12" y1="16" x2="12.01" y2="16" />
</svg>
