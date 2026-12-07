<script lang="ts">
  // One component for all four directions: the four chevrons are the same path
  // rotated, so a separate file each would be four copies of one glyph.
  // Rotation rather than four paths also means the transition between states
  // (the Combobox opening, the preview expanding) can animate.
  let {
    class: cls = "h-4 w-4",
    direction = "down",
  }: { class?: string; direction?: "up" | "down" | "left" | "right" } = $props();

  const ROTATION = { down: 0, left: 90, up: 180, right: 270 } as const;
</script>

<svg
  class={cls}
  style={`transform: rotate(${ROTATION[direction]}deg)`}
  aria-hidden="true"
  xmlns="http://www.w3.org/2000/svg"
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
>
  <path d="m6 9 6 6 6-6" />
</svg>
