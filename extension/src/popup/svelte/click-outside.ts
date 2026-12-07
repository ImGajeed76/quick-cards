/**
 * Close-on-click-outside, as a Svelte action.
 *
 * Listens on the capture phase so it still fires when an inner handler stops
 * propagation, and unbinds when the element goes away, which is what makes it
 * safe to attach per dropdown.
 */
export function clickOutside(node: HTMLElement, onOutside: () => void): { destroy: () => void } {
  function handle(event: MouseEvent): void {
    if (!node.contains(event.target as Node)) onOutside();
  }
  document.addEventListener("click", handle, true);
  return {
    destroy(): void {
      document.removeEventListener("click", handle, true);
    },
  };
}
