<script lang="ts">
  // Honest maintenance note kept below the fold so a working tool does not look broken.
  import { Button } from "$lib/components/ui/button";
  import { reveal } from "$lib/actions/reveal";
  import { SITE_CONTACT_EMAIL, SITE_NAME, SITE_REPO } from "$lib/site";

  const issuesUrl = `${SITE_REPO}/issues/new`;
</script>

<section aria-labelledby="project-status-heading" class="px-6 pb-20 sm:pb-24">
  <div use:reveal class="border-foreground/10 mx-auto max-w-4xl border-t pt-12 sm:pt-14">
    <div class="grid items-start gap-6 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-10">
      <div class="flex flex-col gap-2 sm:pt-1">
        <span class="text-muted-foreground font-mono text-[11px] tracking-wider uppercase">
          Project status
        </span>
        <span class="text-foreground inline-flex items-center gap-2 font-mono text-xs">
          <span aria-hidden="true" class="size-2 shrink-0 rounded-full bg-emerald-500"></span>
          Working, quiet
        </span>
      </div>

      <div class="min-w-0">
        <h2 id="project-status-heading" class="text-xl font-semibold tracking-tight sm:text-2xl">
          Paused on new features, open to good reasons.
        </h2>
        <p
          class="text-muted-foreground mt-3 max-w-xl text-sm leading-relaxed sm:text-[15px] sm:leading-7"
        >
          {SITE_NAME} works as-is and bugs still get fixed. I am not actively building new features right
          now because the current features cover what I use, not because the project is dead. If something
          breaks, let me know; if you have a real use case worth building, tell me why.
        </p>
        <div class="mt-5 flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            href={issuesUrl}
            class="focus-visible:outline-foreground dark:focus-visible:border-foreground h-auto min-h-11 max-w-full shrink px-4 py-2 text-center whitespace-normal focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid pointer-fine:min-h-9 pointer-fine:px-3 pointer-fine:py-1.5"
          >
            Open a GitHub issue
          </Button>
          <a
            href="mailto:{SITE_CONTACT_EMAIL}"
            class="text-muted-foreground hover:text-foreground decoration-foreground/30 hover:decoration-foreground focus-visible:outline-foreground inline-flex min-h-11 max-w-full items-center rounded-md px-1 text-sm font-medium break-all underline underline-offset-4 transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid sm:break-normal pointer-fine:min-h-9"
          >
            {SITE_CONTACT_EMAIL}
          </a>
        </div>
      </div>
    </div>
  </div>
</section>
