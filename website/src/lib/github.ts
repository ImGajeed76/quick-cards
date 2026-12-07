import { buildTimeFetch } from "@qcards/core";

const REPO = "https://api.github.com/repos/ImGajeed76/quick-cards";

/**
 * The repository's star count, for the site header.
 *
 * Called from a `+page.server.ts` load, so it runs at prerender and the number
 * is baked in. That placement is load-bearing: a universal load re-runs in the
 * browser on client-side navigation, which would contact GitHub from the
 * visitor's IP and make the disclosure false. `buildTimeFetch` refuses to run
 * in a browser as the backstop.
 *
 * A failure is not an error. The header simply renders without a count.
 */
export async function loadStars(
  fetchImpl: typeof globalThis.fetch,
): Promise<{ stars: number | null }> {
  try {
    const res = await buildTimeFetch(REPO, {}, fetchImpl);
    if (!res.ok) return { stars: null };
    const data = (await res.json()) as { stargazers_count: number };
    return { stars: data.stargazers_count };
  } catch {
    return { stars: null };
  }
}
