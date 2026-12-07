// Analytics buckets, shared so both surfaces label the same thing the same way.
//
// These feed one Plausible property each. A drift between the surfaces would
// not error, it would quietly split a single dashboard metric into two label
// sets, which is why the copies had to go.

/** Bucket Anki deadline days so the analytics dashboard stays readable. */
export function bucketDays(days: number): string {
  if (days <= 3) return "1-3 days";
  if (days <= 7) return "4-7 days";
  if (days <= 14) return "8-14 days";
  if (days <= 30) return "15-30 days";
  if (days <= 60) return "31-60 days";
  return "60+ days";
}

/** Bucket how many sets a merge combined. */
export function bucketSets(n: number): string {
  if (n <= 2) return "2";
  if (n === 3) return "3";
  return "4+";
}
