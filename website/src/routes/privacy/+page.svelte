<script lang="ts">
  import { onMount } from "svelte";
  import { DESTINATIONS } from "@qcards/core";
  import { Button } from "$lib/components/ui/button";
  import Github from "$lib/components/icons/Github.svelte";
  import SiteFooter from "$lib/components/SiteFooter.svelte";
  import { ArrowRight, ArrowUpRight, Trash2 } from "@lucide/svelte";
  import { resolve } from "$app/paths";
  import { track } from "$lib/analytics";
  import { allowedMediaHosts, forgetMediaHost } from "$lib/allowed-media-hosts";
  import { SITE_NAME, SITE_AUTHOR, CWS_URL } from "$lib/site";

  const title = `Privacy Policy | ${SITE_NAME}`;
  const description = `What data ${SITE_NAME} touches and what we do (and don't do) with it.`;

  const LAST_UPDATED = "2026-12-06";

  // Verify these stay current. Knowt has moved its policy URL before.
  const QUIZLET_PRIVACY = "https://quizlet.com/privacy";
  const KNOWT_PRIVACY = "https://knowt.com/privacy";
  const VERCEL_PRIVACY = "https://vercel.com/legal/privacy-policy";
  const GITHUB_PRIVACY =
    "https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement";
  const PLAUSIBLE_HOME = "https://plausible.io/privacy-focused-web-analytics";

  const CONTACT_EMAIL = "quickcards@alias.oseifert.ch";

  let rememberedHosts = $state<string[]>([]);

  onMount(() => {
    rememberedHosts = allowedMediaHosts();
  });

  function removeMediaHost(host: string): void {
    forgetMediaHost(host);
    rememberedHosts = allowedMediaHosts();
  }

  function trackInstallClick(source: string): void {
    track("Install CTA click", { source });
  }
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={description} />
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
  <meta name="twitter:title" content={title} />
  <meta name="twitter:description" content={description} />
</svelte:head>

<div class="bg-background text-foreground flex min-h-screen flex-col">
  <header
    class="border-foreground/10 supports-[backdrop-filter]:bg-background/70 sticky top-0 z-30 border-b backdrop-blur-md"
  >
    <nav class="mx-auto flex max-w-6xl items-center justify-between px-6 py-4 sm:px-8">
      <a href={resolve("/")} class="flex items-center gap-2 text-base font-semibold tracking-tight">
        <span>{SITE_NAME}</span>
      </a>
      <div class="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          href="https://github.com/ImGajeed76/quick-cards"
          aria-label="GitHub repository"
          class="gap-2"
        >
          <Github class="size-4" />
          <span class="hidden sm:inline">GitHub</span>
        </Button>
        <Button
          size="sm"
          href={CWS_URL}
          onclick={() => trackInstallClick("privacy-header")}
          class="gap-2"
        >
          Add to Chrome
          <ArrowRight class="size-4" />
        </Button>
      </div>
    </nav>
  </header>

  <main class="mx-auto w-full max-w-[640px] flex-grow px-6 py-16 sm:py-20">
    <h1 class="text-3xl font-semibold tracking-tight">Privacy Policy</h1>
    <p class="text-muted-foreground mt-3 text-sm">Last updated: {LAST_UPDATED}</p>

    <p class="text-muted-foreground mt-8 text-[15px] leading-7">
      {SITE_NAME} is a browser extension and a companion website that export Quizlet flashcards or vocab
      lists to formats like PDF, Anki, TXT, CSV, JSON, or directly into Knowt. This page explains what
      data
      {SITE_NAME} touches and what we do (and don't do) with it.
    </p>

    <div class="border-border mt-6 rounded-lg border p-5">
      <p class="text-foreground text-[15px] leading-7">
        <span class="font-medium">Short version.</span>
        {SITE_NAME} runs in your browser. We have no user accounts. We don't store your flashcards, your
        IP, or anything that identifies you. We collect a handful of anonymous usage counts so we know
        which features are worth keeping. The full list is below.
      </p>
    </div>

    <h2 class="mt-16 text-2xl font-semibold tracking-tight">Every server we contact</h2>
    <p class="text-muted-foreground mt-3 text-[15px] leading-7">
      This list is not written by hand. It is the same allowlist the code enforces for app and API
      requests, so it cannot quietly fall out of date: any non-media request to a host that is not
      here is refused rather than sent. Images and audio linked inside a flashcard set follow the
      separate media rules right below.
    </p>

    <ul class="mt-6 space-y-4">
      {#each DESTINATIONS as destination (destination.host)}
        <li class="border-border rounded-lg border p-4">
          <div class="flex flex-wrap items-center gap-2">
            <code class="text-foreground text-sm break-all">{destination.host}</code>
            {#if destination.buildTimeOnly}
              <span class="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[11px]">
                never from your browser
              </span>
            {:else if destination.credentials === "include" && destination.surfaces.includes("website") && destination.surfaces.includes("extension")}
              <span class="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[11px]">
                extension session only (website sends no cookies)
              </span>
            {:else if destination.credentials === "include"}
              <span class="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[11px]">
                uses your own session
              </span>
            {:else}
              <span class="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[11px]">
                no cookies sent
              </span>
            {/if}
          </div>
          <p class="text-muted-foreground mt-2 text-[15px] leading-7">{destination.why}</p>
          <p class="text-muted-foreground/70 mt-1 text-xs">
            Used by the {destination.surfaces.join(" and ")}.
          </p>
        </li>
      {/each}
    </ul>

    <h3 class="text-foreground mt-8 text-lg font-medium">Media referenced by a set</h3>
    <p class="text-muted-foreground mt-2 text-[15px] leading-7">
      A flashcard set can link images or audio hosted on other domains. On the
      <strong class="text-foreground font-medium">website</strong>, media is loaded automatically
      only from Quizlet hosts (without cookies); any other host is blocked and shown to you so you
      can choose whether to allow it. On the
      <strong class="text-foreground font-medium">extension</strong>, HTTPS media URLs from the open
      set are fetched so exports work if Quizlet changes CDNs, with your Quizlet cookies sent only
      to Quizlet hosts and omitted everywhere else.
    </p>

    <div class="border-border mt-4 rounded-lg border p-4">
      <div class="text-foreground text-sm font-medium">Allowed media hosts (this browser)</div>
      {#if rememberedHosts.length === 0}
        <p class="text-muted-foreground mt-1 text-xs leading-5">
          You haven't allowed any extra media hosts on this browser.
        </p>
      {:else}
        <p class="text-muted-foreground mt-1 text-xs leading-5">
          Hosts you chose "Allow and remember" for on the website. Remove any host to block it again
          on future exports.
        </p>
        <ul class="mt-3 space-y-2">
          {#each rememberedHosts as host (host)}
            <li
              class="border-border flex items-center justify-between gap-3 rounded-md border px-3 py-2"
            >
              <code class="text-foreground text-xs break-all">{host}</code>
              <Button
                variant="ghost"
                size="sm"
                onclick={() => removeMediaHost(host)}
                aria-label={`Remove ${host}`}
                class="h-8 px-2.5 text-xs"
              >
                <Trash2 class="size-3.5" />
                Remove
              </Button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    <h2 class="mt-16 text-2xl font-semibold tracking-tight">Maintainer</h2>
    <p class="text-muted-foreground mt-3 text-[15px] leading-7">
      {SITE_NAME} is built by {SITE_AUTHOR} in Switzerland. For privacy questions, write to
      <a href="mailto:{CONTACT_EMAIL}" class="text-primary hover:underline">{CONTACT_EMAIL}</a>.
    </p>

    <h2 class="mt-12 text-2xl font-semibold tracking-tight">The browser extension</h2>

    <h3 class="text-foreground mt-8 text-lg font-medium">What stays on your machine</h3>
    <p class="text-muted-foreground mt-2 text-[15px] leading-7">
      The extension stores your separator preferences, Anki pacing preference, and anonymous
      analytics opt-out choice in
      <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
        >chrome.storage.sync</code
      >. If you're signed into your browser profile, that bucket may be synced by your browser
      itself, the same way bookmarks are. We don't see it and we don't run a server. A short-lived
      flag in
      <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
        >chrome.storage.local</code
      >
      tells the popup which screen to open, and fetched sets and downloaded media are cached locally in
      the extension's IndexedDB so repeat exports don't re-download them.
    </p>

    <h3 class="text-foreground mt-8 text-lg font-medium">Quizlet</h3>
    <p class="text-muted-foreground mt-2 text-[15px] leading-7">
      When you open a Quizlet set page, the extension fetches the set's cards from
      <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
        >quizlet.com</code
      >
      directly from your browser. The request goes out the same way it would if you loaded the page yourself,
      using whatever Quizlet cookies your browser already holds. If you're signed into Quizlet, Quizlet
      sees that account; if you're not, Quizlet sees an anonymous visitor. Either way, we never see those
      cookies and we never proxy the request through a server of ours. The cards land in your browser
      and don't leave it unless you explicitly export them. See
      <a
        href={QUIZLET_PRIVACY}
        class="text-primary inline-flex items-center gap-1 hover:underline"
        rel="noopener"
      >
        Quizlet's privacy policy
        <ArrowUpRight class="size-3.5" />
      </a>.
    </p>

    <h3 class="text-foreground mt-8 text-lg font-medium">Knowt import</h3>
    <p class="text-muted-foreground mt-2 text-[15px] leading-7">
      The Knowt import is opt-in: it only runs when you click the Knowt button. When you do, the
      extension reads the session cookie that Knowt has already set on your browser (so we don't ask
      you for any credentials), takes the session token out of it, and sends your set straight to
      Knowt's own GraphQL API on AWS AppSync. If your set includes images, the extension also
      exchanges that token with Knowt's AWS Cognito Identity Pool for short-lived upload credentials
      and uploads the images straight to Knowt's S3 attachment bucket so they render on Knowt. The
      token, cards, and images go to Knowt's AWS backend and nowhere else. We don't proxy, log, or
      store any of them. If you're not signed into Knowt, the extension shows a sign-in prompt and
      stops there. See
      <a
        href={KNOWT_PRIVACY}
        class="text-primary inline-flex items-center gap-1 hover:underline"
        rel="noopener"
      >
        Knowt's privacy policy
        <ArrowUpRight class="size-3.5" />
      </a>.
    </p>

    <h3 class="text-foreground mt-8 text-lg font-medium">Other exports</h3>
    <p class="text-muted-foreground mt-2 text-[15px] leading-7">
      PDF, Anki <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
        >.apkg</code
      >, TXT, CSV, and JSON exports are generated locally and saved straight to your downloads
      folder. They never touch a server we control.
    </p>

    <h3 class="text-foreground mt-8 text-lg font-medium">Permissions</h3>
    <p class="text-muted-foreground mt-2 text-[15px] leading-7">
      Each permission the extension requests, and what it's used for:
    </p>
    <ul class="text-muted-foreground mt-4 space-y-3 text-[15px] leading-7">
      <li>
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >activeTab</code
        >
        and
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >tabs</code
        >: see the current Quizlet tab, and find any other Quizlet tabs you have open if you want to
        merge sets across them.
      </li>
      <li>
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >storage</code
        >: remember your separator preferences, Anki pacing setting, and analytics preference.
      </li>
      <li>
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >downloads</code
        >: save the export files you generate.
      </li>
      <li>
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >clipboardWrite</code
        >: copy cards to the clipboard when you click Copy.
      </li>
      <li>
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >cookies</code
        >: read Knowt's own session cookie when you trigger the Knowt import. Limited to
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >knowt.com</code
        >.
      </li>
      <li>
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >declarativeNetRequestWithHostAccess</code
        >: used only when a PDF, Anki, or Knowt export downloads card media (images or audio) from a
        Quizlet host that blocks background fetches behind your Quizlet session cookie. For the
        duration of that export, the extension installs a temporary session rule scoped to the open
        Quizlet tab and the failing Quizlet host so the content script can read the media bytes,
        then removes the rule as soon as the export finishes.
      </li>
      <li>
        Host access for <code
          class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >quizlet.com</code
        >,
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >knowt.com</code
        >, and Knowt's AWS endpoints (AppSync GraphQL API, Cognito Identity Pool, and S3 attachment
        bucket).
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >knowt.com</code
        > access is used only to read your existing session cookie locally; the others are the extension's
        entries in the server list at the top of this page (alongside the anonymous usage counter and
        embedded set media described above).
      </li>
    </ul>

    <h2 class="mt-16 text-2xl font-semibold tracking-tight">The website</h2>
    <p class="text-muted-foreground mt-3 text-[15px] leading-7">
      The website does the same things as the extension, but for vocab lists you paste in. All
      parsing and exporting happens in your browser. Nothing you paste is sent anywhere. The site is
      statically prerendered, has no login, and sets no tracking cookies. It's hosted on Vercel, see
      <a
        href={VERCEL_PRIVACY}
        class="text-primary inline-flex items-center gap-1 hover:underline"
        rel="noopener"
      >
        Vercel's privacy policy
        <ArrowUpRight class="size-3.5" />
      </a>
      for what their CDN does at the network layer.
    </p>

    <h3 class="text-foreground mt-8 text-lg font-medium">Share links and saved sets</h3>
    <p class="text-muted-foreground mt-2 text-[15px] leading-7">
      Sets you create on the website are saved in your browser's IndexedDB and addressed by a short
      ID in the URL fragment, like
      <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
        >/process#d=abc123</code
      >. The Share button compresses the cards into the same fragment, like
      <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
        >/process#s=…</code
      >. Anything after
      <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]">#</code>
      is, by browser design, never sent over the network. Vercel only sees the path,
      <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
        >/process</code
      >, never the ID or the cards. Whoever opens the link decodes it locally.
    </p>

    <h2 class="mt-16 text-2xl font-semibold tracking-tight">Anonymous usage analytics</h2>
    <p class="text-muted-foreground mt-3 text-[15px] leading-7">
      We run a self-hosted
      <a
        href={PLAUSIBLE_HOME}
        class="text-primary inline-flex items-center gap-1 hover:underline"
        rel="noopener"
      >
        Plausible
        <ArrowUpRight class="size-3.5" />
      </a>
      instance. Plausible does not use cookies, does not track users across sites, and does not store
      IP addresses or device fingerprints. The full list of events the extension and website send:
    </p>
    <ul class="text-muted-foreground mt-4 space-y-2 text-[15px] leading-7">
      <li>
        Which export format was used (one of <code
          class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]">txt</code
        >,
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >csv</code
        >,
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >json</code
        >,
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >pdf-list</code
        >,
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >pdf-cards</code
        >,
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >anki</code
        >,
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >anki-no-preset</code
        >,
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >copy</code
        >,
        <code class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >knowt</code
        >).
      </li>
      <li>Whether the merge feature was used and roughly how many sets were combined.</li>
      <li>
        The Anki deadline range (e.g. <code
          class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          >8-14 days</code
        >).
      </li>
      <li>The outcome of a Knowt import (success, sign-in needed, or error).</li>
      <li>Page views and install-CTA clicks on the website.</li>
      <li>
        Which built-in example was loaded on the paste page, and what format your pasted data was
        detected as when you continue.
      </li>
      <li>
        That a share link was created, and the size in bytes of the encoded link (or, when a set is
        too big to share, its uncompressed size). Never what it encodes.
      </li>
      <li>Clicks on links leaving the site, and file downloads. Both record the link target.</li>
    </ul>
    <p class="text-muted-foreground mt-4 text-[15px] leading-7">
      That is the full list. We do not log card contents, set IDs, your browsing history away from
      this site, search terms, or anything that identifies you. The data is used to decide which
      features are worth keeping. We don't sell it, share it, or use it for ads. In the extension
      you can turn these events off anytime from the Privacy screen in the popup; on Firefox they
      also require optional browser permission and stay off until you grant consent (during install
      or from the Privacy screen). Any standard ad blocker that recognises Plausible will silently
      drop the requests; the extension and website work normally either way.
    </p>

    <h2 class="mt-16 text-2xl font-semibold tracking-tight">GitHub</h2>
    <p class="text-muted-foreground mt-3 text-[15px] leading-7">
      The source code, releases, and bug tracker live on GitHub. Visiting the repository, filing an
      issue, or downloading a release zip from there results in a direct request from your browser
      to GitHub. GitHub may log your IP for their own security purposes. See
      <a
        href={GITHUB_PRIVACY}
        class="text-primary inline-flex items-center gap-1 hover:underline"
        rel="noopener"
      >
        GitHub's privacy statement
        <ArrowUpRight class="size-3.5" />
      </a>. We don't proxy the request and we don't see your IP.
    </p>

    <h2 class="mt-16 text-2xl font-semibold tracking-tight">Your rights</h2>
    <p class="text-muted-foreground mt-3 text-[15px] leading-7">
      Under Swiss data protection law (FADP) and the EU GDPR you have the right to access, correct,
      or delete personal data we hold about you. We don't hold any. If you have a question about
      data we might have collected anyway, write to
      <a href="mailto:{CONTACT_EMAIL}" class="text-primary hover:underline">{CONTACT_EMAIL}</a> and we'll
      sort it out within 30 days.
    </p>

    <h2 class="mt-16 text-2xl font-semibold tracking-tight">Changes</h2>
    <p class="text-muted-foreground mt-3 text-[15px] leading-7">
      If this policy changes in any meaningful way, the date at the top of this page will move and
      the change will be visible in the public Git history of this site.
    </p>
  </main>

  <SiteFooter />
</div>
