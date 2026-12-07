import { loadStars } from "$lib/github";

export const load = async ({
  fetch,
}: {
  fetch: typeof globalThis.fetch;
}): Promise<{ stars: number | null }> => loadStars(fetch);
