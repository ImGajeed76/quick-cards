<script lang="ts">
  // The visible track and knob. The real checkbox stays in the DOM and only
  // visually hidden, so the control keeps its keyboard and screen-reader
  // behaviour instead of being rebuilt out of divs.
  let {
    checked = $bindable(),
    onchange,
    label,
  }: {
    checked: boolean;
    onchange?: () => void;
    /** Only needed when no enclosing <label> already names the control. */
    label?: string;
  } = $props();
</script>

<input type="checkbox" bind:checked {onchange} aria-label={label} class="sr-only" />
<div
  class="relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors duration-200 {checked
    ? 'bg-primary'
    : 'bg-muted'}"
>
  <span
    class="inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform duration-200 {checked
      ? 'translate-x-3.5'
      : 'translate-x-0.5'}"
  ></span>
</div>
