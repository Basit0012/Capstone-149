/**
 * Daily schedule in India Standard Time. IST is a fixed UTC+05:30 offset
 * (no daylight saving), so the arithmetic needs no time-zone database.
 */
const IST_OFFSET_MINUTES = 5 * 60 + 30;

export function parseDailyTime(hhmm: string): { hour: number; minute: number } {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!m) throw new Error(`Invalid daily time "${hhmm}"`);
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

/** Next occurrence of HH:MM IST strictly after `now`. */
export function nextDailyRun(now: Date, hhmm: string): Date {
  const { hour, minute } = parseDailyTime(hhmm);
  const istNow = new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000);
  const candidate = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), hour, minute) -
    IST_OFFSET_MINUTES * 60_000;
  return new Date(candidate > now.getTime() ? candidate : candidate + 86_400_000);
}

/** True when today's (IST) scheduled time has passed but the job has not run since. */
export function isRunOverdue(now: Date, hhmm: string, lastRunAt: Date | null): boolean {
  const todaysRun = new Date(nextDailyRun(now, hhmm).getTime() - 86_400_000);
  if (todaysRun.getTime() > now.getTime()) return false;
  return lastRunAt === null || lastRunAt.getTime() < todaysRun.getTime();
}
