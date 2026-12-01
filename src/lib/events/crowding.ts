/**
 * Whether a repeating event is about to crowd the printed calendar.
 *
 * A repeat that reads innocently in the form -- "every Tuesday" -- lands
 * fifty-two times on paper, and a printed square only holds so much before
 * entries start being left off. Joyce asked to be told at the point of
 * saving rather than to find out from a finished calendar, so this works out
 * what the draft adds and which days it lands on that are already full.
 *
 * It answers about ONE YEAR, the year being worked on, because that is what
 * gets printed and what the form shows.
 */
import { lineBudgetForRows } from "./print-priority";
import { expandEventOccurrences, type RecurringEventLike } from "./recurrence";

export interface CrowdingSummary {
  /** How many dates the draft lands on in this year. */
  total: number;
  /** Per month, in calendar order, only the months it touches. */
  byMonth: { month: number; count: number }[];
  /**
   * Days where this event is the one that pushes the square past what it
   * prints. Local-midnight timestamps, in date order.
   */
  crowdedDays: { date: number; existing: number }[];
}

/**
 * @param draft     the event as the form currently has it
 * @param existing  everything already on this calendar. The event being
 *                  edited must be left out, or it counts itself as a rival
 *                  for its own square and every date looks crowded.
 * @param year      the year to look at
 */
export const summariseCrowding = ({
  draft,
  existing,
  year,
}: {
  draft: RecurringEventLike;
  existing: readonly RecurringEventLike[];
  year: number;
}): CrowdingSummary => {
  // Every occurrence the recurrence engine returns is already local
  // midnight, whatever time of day the event itself is stored at, so days
  // can be compared and counted by that timestamp directly. There is a test
  // in recurrence.test.ts that pins this for every schedule type; without
  // it, two events on the same evening would count as different days.
  const unique = expandEventOccurrences(draft, year)
    .map((occurrence) => occurrence.date)
    .sort((a, b) => a - b);

  const perMonth = new Map<number, number>();
  for (const day of unique) {
    const month = new Date(day).getMonth();
    perMonth.set(month, (perMonth.get(month) ?? 0) + 1);
  }

  // How many events each day already holds. Every existing event is
  // expanded, because a day is filled by repeats just as much as by
  // one-off events -- which is exactly the case a glance at the list misses.
  const taken = new Map<number, number>();
  for (const event of existing) {
    for (const occurrence of expandEventOccurrences(event, year)) {
      taken.set(occurrence.date, (taken.get(occurrence.date) ?? 0) + 1);
    }
  }

  const crowdedDays = unique
    .map((day) => ({ date: day, existing: taken.get(day) ?? 0 }))
    // Full means the square can no longer print everything on it: this one
    // would be the entry that tips it over.
    //
    // How much a square holds depends on its own month. A month whose days
    // spill into a sixth week is printed in six shorter rows, and its
    // squares hold six lines rather than eight -- so a day in March can be
    // full at six while a day in April is not full until eight. Working
    // this out per month is the difference between the warning being right
    // and being right most of the time.
    .filter((day) => day.existing + 1 > budgetForMonth(day.date, year));

  return {
    total: unique.length,
    byMonth: [...perMonth.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([month, count]) => ({ month, count })),
    crowdedDays,
  };
};

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * What one square holds on the month this date falls in.
 *
 * Five week-rows is the usual case and gives eight lines. A month that runs
 * to six weeks is printed in six shorter rows and gives six.
 */
const budgetForMonth = (date: number, year: number) => {
  const month = new Date(date).getMonth();
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const rows = Math.ceil((firstDayOfWeek + daysInMonth) / 7);
  return lineBudgetForRows(rows);
};

/**
 * Where the dates fall, in as few words as will do.
 *
 * A month-by-month list is useful for a repeat that touches two or three
 * months. For one that runs all year it is ten clauses of noise that hides
 * the number the reader actually wanted, so past four months this says the
 * span instead.
 */
const describeMonths = (byMonth: { month: number; count: number }[]) => {
  if (byMonth.length === 0) return "none of them in this year";
  if (byMonth.length === 1) return `all in ${MONTH_NAMES[byMonth[0].month]}`;
  if (byMonth.length > 4) {
    const first = MONTH_NAMES[byMonth[0].month];
    const last = MONTH_NAMES[byMonth[byMonth.length - 1].month];
    const busiest = byMonth.reduce((a, b) => (b.count > a.count ? b : a));
    return `spread from ${first} to ${last}, most of them (${busiest.count}) in ${MONTH_NAMES[busiest.month]}`;
  }
  return byMonth
    .map(({ month, count }) => `${count} in ${MONTH_NAMES[month]}`)
    .join(", ");
};

/**
 * The warning in Joyce's words, or null when there is nothing to say.
 *
 * Nothing is said about a single date, or about two or three: the point is
 * to catch the repeat that quietly fills a page, not to nag.
 */
export const describeCrowding = (
  summary: CrowdingSummary,
  { year }: { year: number }
): string | null => {
  if (summary.total <= 3 && summary.crowdedDays.length === 0) return null;

  const parts: string[] = [];
  if (summary.total > 3) {
    parts.push(
      `This adds ${summary.total} date${
        summary.total === 1 ? "" : "s"
      } to ${year}, ${describeMonths(summary.byMonth)}.`
    );
  }
  if (summary.crowdedDays.length > 0) {
    const listed = summary.crowdedDays
      .slice(0, 4)
      .map(({ date }) => {
        const day = new Date(date);
        return `${MONTH_NAMES[day.getMonth()].slice(0, 3)} ${day.getDate()}`;
      })
      .join(", ");
    const more =
      summary.crowdedDays.length > 4
        ? ` and ${summary.crowdedDays.length - 4} more`
        : "";
    parts.push(
      `${summary.crowdedDays.length} of those day${
        summary.crowdedDays.length === 1 ? " is" : "s are"
      } already full (${listed}${more}), so something will be left off the printed square.`
    );
  }
  return parts.join(" ");
};
