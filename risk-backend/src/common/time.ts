/**
 * Returns YYYY-MM-DD for `instant` in the given IANA timezone.
 */
export function getLocalDateKey(instant: Date, timezone: string): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(instant);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) throw new Error(`Unable to format date for timezone ${timezone}`);
  return `${year}-${month}-${day}`;
}

/**
 * Computes the UTC instant corresponding to 00:00:00.000 of the current local day
 * in `timezone`. Handles DST transitions accurately by converging on offset.
 */
export function getStartOfLocalDay(instant: Date, timezone: string): Date {
  const dateKey = getLocalDateKey(instant, timezone);
  const [y, m, d] = dateKey.split('-').map(Number);
  const naiveUtc = Date.UTC(y, m - 1, d, 0, 0, 0, 0);

  const offsetAt = (ts: number): number => {
    const dt = new Date(ts);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(dt);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'), 0);
    return asUtc - Math.floor(ts / 1000) * 1000;
  };

  const firstGuess = naiveUtc - offsetAt(naiveUtc);
  const secondGuess = naiveUtc - offsetAt(firstGuess);
  return new Date(secondGuess);
}
