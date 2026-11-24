import { format } from "date-fns";

export type EventScheduleType =
  | "SINGLE_DAY"
  | "DAILY_RANGE"
  | "MONTHLY_DAY"
  | "MONTHLY_ORDINAL_WEEKDAY"
  | "EVERY_N_DAYS"
  | "WEEKLY_DAYS";

export type EventOrdinal =
  | "EVERY"
  | "EVERY_OTHER"
  | "SECOND_AND_FOURTH"
  | "FIRST_THIRD_AND_FIFTH"
  | "FIRST"
  | "SECOND"
  | "THIRD"
  | "FOURTH"
  | "LAST";

export type EventMonthSelector = "EVERY" | "EVEN" | "ODD";

export type EventWeekday =
  | "MONDAY"
  | "TUESDAY"
  | "WEDNESDAY"
  | "THURSDAY"
  | "FRIDAY"
  | "SATURDAY"
  | "SUNDAY";

export interface RecurringEventLike {
  date: number;
  endDate?: number;
  isYearly?: boolean;
  scheduleType?: EventScheduleType;
  startsOn?: number;
  endsOn?: number;
  monthlyOrdinal?: EventOrdinal;
  monthlyWeekday?: EventWeekday;
  monthlyMonthSelector?: EventMonthSelector;
  /** EVERY_N_DAYS / WEEKLY_DAYS: the gap. Absent means 1. */
  repeatInterval?: number;
  /** WEEKLY_DAYS: the weekdays it lands on. */
  repeatWeekdays?: EventWeekday[];
  /** Stop after this many occurrences, counted from the first. */
  repeatCount?: number;
  /** Dates this repeat skips. Matched by day, not by instant. */
  skipDates?: number[];
}

export interface EventOccurrence {
  date: number;
  marker?: "Start" | "End";
}

export const EVENT_SCHEDULE_TYPES: {
  value: EventScheduleType;
  label: string;
}[] = [
  { value: "SINGLE_DAY", label: "Single-Day Event" },
  { value: "DAILY_RANGE", label: "Every day between start and end" },
  { value: "MONTHLY_DAY", label: "On selected day(s) of each month" },
  {
    value: "MONTHLY_ORDINAL_WEEKDAY",
    label: "On selected weekday of selected months",
  },
  { value: "EVERY_N_DAYS", label: "Every day, or every few days" },
  { value: "WEEKLY_DAYS", label: "On chosen weekdays, every week or few weeks" },
];

/** The most-used gaps, so the common cases are one click. */
export const REPEAT_INTERVAL_OPTIONS = [1, 2, 3, 4] as const;

export const EVENT_ORDINAL_OPTIONS: { value: EventOrdinal; label: string }[] = [
  { value: "EVERY", label: "every" },
  { value: "EVERY_OTHER", label: "every other" },
  { value: "SECOND_AND_FOURTH", label: "second and fourth" },
  { value: "FIRST_THIRD_AND_FIFTH", label: "first, third and fifth" },
  { value: "FIRST", label: "first" },
  { value: "SECOND", label: "second" },
  { value: "THIRD", label: "third" },
  { value: "FOURTH", label: "fourth" },
  { value: "LAST", label: "last" },
];

export const EVENT_WEEKDAY_OPTIONS: { value: EventWeekday; label: string }[] = [
  { value: "MONDAY", label: "Monday" },
  { value: "TUESDAY", label: "Tuesday" },
  { value: "WEDNESDAY", label: "Wednesday" },
  { value: "THURSDAY", label: "Thursday" },
  { value: "FRIDAY", label: "Friday" },
  { value: "SATURDAY", label: "Saturday" },
  { value: "SUNDAY", label: "Sunday" },
];

export const EVENT_MONTH_SELECTOR_OPTIONS: {
  value: EventMonthSelector;
  label: string;
}[] = [
  { value: "EVERY", label: "every" },
  { value: "EVEN", label: "even (Feb, Apr, Jun, etc)" },
  { value: "ODD", label: "odd (Jan, Mar, May, etc)" },
];

const ORDINAL_LABELS = Object.fromEntries(
  EVENT_ORDINAL_OPTIONS.map((option) => [option.value, option.label])
) as Record<EventOrdinal, string>;

const WEEKDAY_LABELS = Object.fromEntries(
  EVENT_WEEKDAY_OPTIONS.map((option) => [option.value, option.label])
) as Record<EventWeekday, string>;

const MONTH_SELECTOR_LABELS: Record<EventMonthSelector, string> = {
  EVERY: "every month",
  EVEN: "even months",
  ODD: "odd months",
};

const WEEKDAY_TO_JS_DAY: Record<EventWeekday, number> = {
  SUNDAY: 0,
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
};

export const getEffectiveScheduleType = (
  event: RecurringEventLike
): EventScheduleType => {
  if (event.scheduleType) return event.scheduleType;
  return event.endDate && event.endDate !== event.date
    ? "DAILY_RANGE"
    : "SINGLE_DAY";
};

/**
 * Every occurrence of an event that falls in `targetYear`.
 *
 * Two things here are deliberately not done per-year, because per-year gives
 * the wrong answer:
 *
 *   - "stop after N times" counts from the FIRST occurrence of the series.
 *     Counted inside one year it would quietly mean "N times a year, for
 *     ever", which is the opposite of what it says.
 *   - every-N-days and every-N-weeks are anchored to the start date, so the
 *     cadence carries across New Year instead of restarting on 1 January.
 */
export const expandEventOccurrences = (
  event: RecurringEventLike,
  targetYear: number
): EventOccurrence[] => {
  const skips = skipSet(event.skipDates);

  // No cap: this year is all we need to look at.
  if (!event.repeatCount || event.repeatCount <= 0) {
    return dropSkipped(expandWithinYear(event, targetYear), skips);
  }

  // Capped: walk forward from the year the series starts, counting real
  // occurrences, and stop as soon as the cap is reached. A skipped date does
  // not use one up — "runs 8 times" means eight times it happens.
  const firstYear = new Date(event.startsOn ?? event.date).getFullYear();
  if (targetYear < firstYear) return [];

  let taken = 0;
  const lastYear = Math.min(targetYear, firstYear + MAX_YEARS_SCANNED);

  for (let year = firstYear; year <= lastYear; year += 1) {
    const inYear = dropSkipped(expandWithinYear(event, year), skips);
    const room = event.repeatCount - taken;
    if (room <= 0) return [];
    const kept = inYear.slice(0, room);
    if (year === targetYear) return kept;
    taken += kept.length;
  }
  return [];
};

/** A guard, not a limit anybody should reach: without it a capped series
 *  that never meets its cap would be followed forward for ever. */
const MAX_YEARS_SCANNED = 30;

const skipSet = (skipDates?: number[]) =>
  new Set((skipDates ?? []).map((value) => startOfLocalDay(value).getTime()));

/** Skips match the DAY, not the instant one happened to be recorded at. */
const dropSkipped = (occurrences: EventOccurrence[], skips: Set<number>) =>
  skips.size === 0
    ? occurrences
    : occurrences.filter(
        (occurrence) => !skips.has(startOfLocalDay(occurrence.date).getTime())
      );

const expandWithinYear = (
  event: RecurringEventLike,
  targetYear: number
): EventOccurrence[] => {
  const scheduleType = getEffectiveScheduleType(event);

  if (scheduleType === "SINGLE_DAY") {
    const occurrence = event.isYearly
      ? setYear(event.startsOn ?? event.date, targetYear)
      : event.startsOn ?? event.date;
    return new Date(occurrence).getFullYear() === targetYear
      ? [{ date: startOfLocalDay(occurrence).getTime() }]
      : [];
  }

  if (scheduleType === "DAILY_RANGE") {
    const startsOn = event.isYearly
      ? setYear(event.startsOn ?? event.date, targetYear)
      : event.startsOn ?? event.date;
    const endsOn = event.isYearly
      ? setYear(event.endsOn ?? event.endDate ?? event.date, targetYear)
      : event.endsOn ?? event.endDate ?? event.date;

    return expandDateRange(startsOn, endsOn).filter(
      (occurrence) => new Date(occurrence.date).getFullYear() === targetYear
    );
  }

  if (scheduleType === "EVERY_N_DAYS" || scheduleType === "WEEKLY_DAYS") {
    // Anchored to the start date and bounded by the year, so the rhythm is
    // the same whichever year is being drawn.
    const seriesStart = startOfLocalDay(event.startsOn ?? event.date);
    // No end date means "keep going"; the year window stops it here.
    const seriesEnd = event.endsOn
      ? startOfLocalDay(event.endsOn)
      : new Date(targetYear, 11, 31);
    const windowStart = new Date(targetYear, 0, 1);
    const windowEnd = new Date(targetYear, 11, 31);
    if (seriesEnd < windowStart || seriesStart > windowEnd) return [];

    const from = seriesStart > windowStart ? seriesStart : windowStart;
    const to = seriesEnd < windowEnd ? seriesEnd : windowEnd;

    return scheduleType === "EVERY_N_DAYS"
      ? expandEveryNDays({ seriesStart, from, to, interval: event.repeatInterval })
      : expandWeeklyDays({
          seriesStart,
          from,
          to,
          interval: event.repeatInterval,
          weekdays: event.repeatWeekdays ?? [],
        });
  }

  const startsOn = event.startsOn ?? new Date(targetYear, 0, 1).getTime();
  const endsOn = event.endsOn ?? new Date(targetYear, 11, 31).getTime();

  if (scheduleType === "MONTHLY_DAY") {
    return expandMonthlyDayOccurrences({
      startsOn,
      endsOn,
      ordinal: event.monthlyOrdinal ?? "FIRST",
      targetYear,
    });
  }

  if (!event.monthlyWeekday) return [];

  return expandMonthlyWeekdayOccurrences({
    startsOn,
    endsOn,
    ordinal: event.monthlyOrdinal ?? "FIRST",
    weekday: event.monthlyWeekday,
    monthSelector: event.monthlyMonthSelector ?? "EVERY",
    targetYear,
  });
};

export const formatEventSchedule = (
  event: RecurringEventLike,
  targetYear = new Date().getFullYear()
) => {
  const scheduleType = getEffectiveScheduleType(event);
  if (scheduleType === "SINGLE_DAY") {
    const occurrence = expandEventOccurrences(event, targetYear)[0];
    return occurrence ? format(occurrence.date, "MM/dd/yyyy") : "";
  }
  if (scheduleType === "DAILY_RANGE") {
    const occurrences = expandEventOccurrences(event, targetYear);
    if (!occurrences.length) return "";
    return `${format(occurrences[0].date, "MM/dd/yyyy")} - ${format(
      occurrences[occurrences.length - 1].date,
      "MM/dd/yyyy"
    )}`;
  }
  if (scheduleType === "MONTHLY_DAY") {
    return withLimits(
      `${capitalize(
        ORDINAL_LABELS[event.monthlyOrdinal ?? "FIRST"]
      )} day(s) of each month`,
      event
    );
  }
  if (scheduleType === "EVERY_N_DAYS") {
    return withLimits(describeEveryNDays(event.repeatInterval), event, {
      showEnd: true,
    });
  }
  if (scheduleType === "WEEKLY_DAYS") {
    return withLimits(describeWeeklyDays(event), event, { showEnd: true });
  }

  const ordinal = ORDINAL_LABELS[event.monthlyOrdinal ?? "FIRST"];
  const weekday = event.monthlyWeekday
    ? WEEKDAY_LABELS[event.monthlyWeekday]
    : "weekday";
  const months = MONTH_SELECTOR_LABELS[event.monthlyMonthSelector ?? "EVERY"];
  return withLimits(`Every ${ordinal} ${weekday} of ${months}`, event);
};

/** "Every day", "Every other day", "Every 3 days". */
const describeEveryNDays = (interval?: number) => {
  const step = cleanInterval(interval);
  if (step === 1) return "Every day";
  if (step === 2) return "Every other day";
  return `Every ${step} days`;
};

/** "Every Monday and Wednesday", "Every other Tuesday". */
const describeWeeklyDays = (event: RecurringEventLike) => {
  const step = cleanInterval(event.repeatInterval);
  const days = (event.repeatWeekdays ?? []).map((day) => WEEKDAY_LABELS[day]);
  const named = days.length ? joinWords(days) : "selected weekdays";
  if (step === 1) return `Every ${named}`;
  if (step === 2) return `Every other ${named}`;
  return `${named}, every ${step} weeks`;
};

/** "Monday, Wednesday and Friday" — the Oxford-free list Joyce would write. */
const joinWords = (words: string[]) => {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
};

/** Appends whatever stops the repeat, so the admin table shows the limit
 *  rather than implying a schedule that runs forever.
 *
 *  `showEnd` is off for the patterns that already existed: every one of them
 *  has an end date (the form has always required one), so switching it on
 *  there would re-word every schedule already in the calendar for no gain.
 */
const withLimits = (
  description: string,
  event: RecurringEventLike,
  { showEnd = false }: { showEnd?: boolean } = {}
) => {
  const parts = [description];
  if (event.repeatCount && event.repeatCount > 0) {
    parts.push(
      `${event.repeatCount} time${event.repeatCount === 1 ? "" : "s"}`
    );
  } else if (showEnd && event.endsOn) {
    parts.push(`until ${format(startOfLocalDay(event.endsOn), "MM/dd/yyyy")}`);
  }
  const skipped = event.skipDates?.length ?? 0;
  if (skipped > 0) {
    parts.push(`${skipped} date${skipped === 1 ? "" : "s"} skipped`);
  }
  return parts.join(", ");
};

const startOfLocalDay = (timestamp: number) => {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
};

const setYear = (timestamp: number, year: number) => {
  const date = new Date(timestamp);
  return new Date(year, date.getMonth(), date.getDate()).getTime();
};

const expandDateRange = (startsOn: number, endsOn: number) => {
  const start = startOfLocalDay(startsOn);
  const end = startOfLocalDay(endsOn);
  if (start > end) return [];

  const occurrences: EventOccurrence[] = [];
  for (
    const current = new Date(start);
    current <= end;
    current.setDate(current.getDate() + 1)
  ) {
    const date = current.getTime();
    occurrences.push({
      date,
      marker:
        date === start.getTime()
          ? "Start"
          : date === end.getTime()
            ? "End"
            : undefined,
    });
  }
  return occurrences;
};

const expandMonthlyDayOccurrences = ({
  startsOn,
  endsOn,
  ordinal,
  targetYear,
}: {
  startsOn: number;
  endsOn: number;
  ordinal: EventOrdinal;
  targetYear: number;
}) => {
  const start = startOfLocalDay(startsOn);
  const end = startOfLocalDay(endsOn);
  const occurrences: EventOccurrence[] = [];

  for (let month = 0; month < 12; month++) {
    const daysInMonth = new Date(targetYear, month + 1, 0).getDate();
    for (const day of getOrdinalMonthDays(ordinal, daysInMonth)) {
      const date = new Date(targetYear, month, day);
      if (date >= start && date <= end) {
        occurrences.push({ date: date.getTime() });
      }
    }
  }

  return occurrences;
};

const expandMonthlyWeekdayOccurrences = ({
  startsOn,
  endsOn,
  ordinal,
  weekday,
  monthSelector,
  targetYear,
}: {
  startsOn: number;
  endsOn: number;
  ordinal: EventOrdinal;
  weekday: EventWeekday;
  monthSelector: EventMonthSelector;
  targetYear: number;
}) => {
  const start = startOfLocalDay(startsOn);
  const end = startOfLocalDay(endsOn);
  const occurrences: EventOccurrence[] = [];

  for (let month = 0; month < 12; month++) {
    const monthNumber = month + 1;
    if (!matchesMonthSelector(monthNumber, monthSelector)) continue;

    const matchingDays = getWeekdayMonthDays(targetYear, month, weekday);
    for (const day of selectOrdinalDays(matchingDays, ordinal)) {
      const date = new Date(targetYear, month, day);
      if (date >= start && date <= end) {
        occurrences.push({ date: date.getTime() });
      }
    }
  }

  return occurrences;
};

const matchesMonthSelector = (
  month: number,
  selector: EventMonthSelector
) => {
  if (selector === "EVEN") return month % 2 === 0;
  if (selector === "ODD") return month % 2 === 1;
  return true;
};

const getOrdinalMonthDays = (ordinal: EventOrdinal, daysInMonth: number) => {
  if (ordinal === "EVERY") {
    return Array.from({ length: daysInMonth }, (_, index) => index + 1);
  }
  if (ordinal === "EVERY_OTHER") {
    return Array.from({ length: daysInMonth }, (_, index) => index + 1).filter(
      (day) => day % 2 === 1
    );
  }
  if (ordinal === "SECOND_AND_FOURTH") return [2, 4];
  if (ordinal === "FIRST_THIRD_AND_FIFTH") return [1, 3, 5];
  if (ordinal === "LAST") return [daysInMonth];

  const ordinalDayMap = {
    FIRST: 1,
    SECOND: 2,
    THIRD: 3,
    FOURTH: 4,
  } satisfies Record<
    Exclude<
      EventOrdinal,
      | "EVERY"
      | "EVERY_OTHER"
      | "SECOND_AND_FOURTH"
      | "FIRST_THIRD_AND_FIFTH"
      | "LAST"
    >,
    number
  >;
  return [ordinalDayMap[ordinal]];
};

const getWeekdayMonthDays = (
  year: number,
  month: number,
  weekday: EventWeekday
) => {
  const jsDay = WEEKDAY_TO_JS_DAY[weekday];
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const days: number[] = [];

  for (let day = 1; day <= daysInMonth; day++) {
    if (new Date(year, month, day).getDay() === jsDay) {
      days.push(day);
    }
  }

  return days;
};

const selectOrdinalDays = (days: number[], ordinal: EventOrdinal) => {
  if (ordinal === "EVERY") return days;
  if (ordinal === "EVERY_OTHER") {
    return days.filter((_, index) => index % 2 === 0);
  }
  if (ordinal === "SECOND_AND_FOURTH") {
    return [days[1], days[3]].filter((day): day is number => Boolean(day));
  }
  if (ordinal === "FIRST_THIRD_AND_FIFTH") {
    return [days[0], days[2], days[4]].filter((day): day is number =>
      Boolean(day)
    );
  }
  if (ordinal === "LAST") return days.length ? [days[days.length - 1]] : [];

  const ordinalIndexMap = {
    FIRST: 0,
    SECOND: 1,
    THIRD: 2,
    FOURTH: 3,
  } satisfies Record<
    Exclude<
      EventOrdinal,
      | "EVERY"
      | "EVERY_OTHER"
      | "SECOND_AND_FOURTH"
      | "FIRST_THIRD_AND_FIFTH"
      | "LAST"
    >,
    number
  >;
  const day = days[ordinalIndexMap[ordinal]];
  return day ? [day] : [];
};

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

/** Whole calendar days from one date to another.
 *
 *  Measured on the calendar, not on the clock: the two dates are reduced to
 *  year/month/day and compared as UTC, so a daylight-saving change in
 *  between cannot make the gap 23 or 25 hours and cost or add a day.
 */
const daysBetween = (from: Date, to: Date) =>
  (Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) -
    Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) /
  86_400_000;

/** N local days after a date, built from calendar parts so the result is
 *  always local midnight whatever the clocks did in between. */
const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** The Sunday that starts this date's week. */
const startOfWeek = (date: Date) => addDays(date, -date.getDay());

/** An interval of 1 or less means "every one"; anything else is rounded to a
 *  whole number of days or weeks, because half a week is not a schedule. */
const cleanInterval = (interval?: number) => {
  const n = Math.floor(Number(interval));
  return Number.isFinite(n) && n > 1 ? n : 1;
};

/** Every Nth day from the series start, within [from, to]. */
const expandEveryNDays = ({
  seriesStart,
  from,
  to,
  interval,
}: {
  seriesStart: Date;
  from: Date;
  to: Date;
  interval?: number;
}): EventOccurrence[] => {
  const step = cleanInterval(interval);
  // Start at the first step ON OR AFTER `from` that is in phase with the
  // series start, rather than at `from` itself — otherwise every January the
  // rhythm would silently reset to the 1st.
  const offset = daysBetween(seriesStart, from);
  const firstStep = offset <= 0 ? 0 : Math.ceil(offset / step) * step;

  const occurrences: EventOccurrence[] = [];
  for (let n = firstStep; ; n += step) {
    const day = addDays(seriesStart, n);
    if (day > to) break;
    if (day >= from) occurrences.push({ date: day.getTime() });
  }
  return occurrences;
};

/** Chosen weekdays, every Nth week counting from the series start's week. */
const expandWeeklyDays = ({
  seriesStart,
  from,
  to,
  interval,
  weekdays,
}: {
  seriesStart: Date;
  from: Date;
  to: Date;
  interval?: number;
  weekdays: EventWeekday[];
}): EventOccurrence[] => {
  const step = cleanInterval(interval);
  const wanted = new Set(weekdays.map((day) => WEEKDAY_TO_JS_DAY[day]));

  // Weeks are counted from the week the series starts in, not from the start
  // of the year. This is the whole difference between a fortnightly class
  // and "the first and third week of each month", which drift apart as soon
  // as a month has five weeks.
  const anchorWeek = startOfWeek(seriesStart);
  const firstWeek = startOfWeek(from);
  const weeksIn = Math.max(0, Math.round(daysBetween(anchorWeek, firstWeek) / 7));
  const firstOnBeat = Math.ceil(weeksIn / step) * step;

  const occurrences: EventOccurrence[] = [];
  for (let week = firstOnBeat; ; week += step) {
    const weekStart = addDays(anchorWeek, week * 7);
    if (weekStart > to) break;
    for (let offset = 0; offset < 7; offset += 1) {
      const day = addDays(weekStart, offset);
      // `from` is never earlier than the series start, so this also keeps
      // out the days of the anchor week that fall before the start date.
      if (day < from || day > to) continue;
      if (wanted.has(day.getDay())) occurrences.push({ date: day.getTime() });
    }
  }
  return occurrences.sort((a, b) => a.date - b.date);
};
