import { describe, expect, it } from "vitest";
import { describeCrowding, summariseCrowding } from "./crowding";
import type { RecurringEventLike } from "./recurrence";

const ts = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day).getTime();

const single = (year: number, month: number, day: number): RecurringEventLike =>
  ({
    date: ts(year, month, day),
    startsOn: ts(year, month, day),
    scheduleType: "SINGLE_DAY",
  });

/** Eight events on one day, which is exactly what a printed square holds. */
const eightOn = (year: number, month: number, day: number) =>
  Array.from({ length: 8 }, () => single(year, month, day));

describe("counting what a repeat adds", () => {
  it("counts the dates and groups them by month", () => {
    const summary = summariseCrowding({
      draft: {
        date: ts(2026, 3, 2),
        startsOn: ts(2026, 3, 2),
        endsOn: ts(2026, 4, 30),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
      },
      existing: [],
      year: 2026,
    });
    expect(summary.total).toBe(9);
    expect(summary.byMonth).toEqual([
      { month: 2, count: 5 }, // March
      { month: 3, count: 4 }, // April
    ]);
  });

  it("counts a date once even if the pattern lands on it twice", () => {
    const summary = summariseCrowding({
      draft: {
        date: ts(2026, 3, 2),
        startsOn: ts(2026, 3, 2),
        endsOn: ts(2026, 3, 2),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY", "MONDAY"],
      },
      existing: [],
      year: 2026,
    });
    expect(summary.total).toBe(1);
  });

  it("only counts the year being asked about", () => {
    const draft: RecurringEventLike = {
      date: ts(2026, 12, 28),
      startsOn: ts(2026, 12, 28),
      endsOn: ts(2027, 1, 11),
      scheduleType: "WEEKLY_DAYS",
      repeatWeekdays: ["MONDAY"],
    };
    expect(summariseCrowding({ draft, existing: [], year: 2026 }).total).toBe(1);
    expect(summariseCrowding({ draft, existing: [], year: 2027 }).total).toBe(2);
  });
});

describe("days that are already full", () => {
  it("flags a day that cannot print one more event", () => {
    const summary = summariseCrowding({
      draft: single(2026, 3, 17),
      existing: eightOn(2026, 3, 17),
      year: 2026,
    });
    expect(summary.crowdedDays.map((day) => day.existing)).toEqual([8]);
  });

  it("says nothing about a day with room for one more", () => {
    const summary = summariseCrowding({
      draft: single(2026, 3, 17),
      existing: eightOn(2026, 3, 17).slice(0, 7),
      year: 2026,
    });
    expect(summary.crowdedDays).toEqual([]);
  });

  it("counts the dates an existing REPEAT lands on, not just its first", () => {
    // The case a glance at the events list misses: eight weekly series, so
    // every Tuesday of the year is full even though no single event looks it.
    const weekly = Array.from({ length: 8 }, () => ({
      date: ts(2026, 1, 6),
      startsOn: ts(2026, 1, 6),
      endsOn: ts(2026, 12, 29),
      scheduleType: "WEEKLY_DAYS" as const,
      repeatWeekdays: ["TUESDAY" as const],
    }));
    const summary = summariseCrowding({
      draft: single(2026, 6, 16), // a Tuesday
      existing: weekly,
      year: 2026,
    });
    expect(summary.crowdedDays.length).toBe(1);
    expect(new Date(summary.crowdedDays[0].date).getDate()).toBe(16);
  });

  it("matches the day whatever time of day the events are stored at", () => {
    const evening = {
      date: new Date(2026, 2, 17, 19, 30).getTime(),
      startsOn: new Date(2026, 2, 17, 19, 30).getTime(),
      scheduleType: "SINGLE_DAY" as const,
    };
    const summary = summariseCrowding({
      draft: single(2026, 3, 17),
      existing: Array.from({ length: 8 }, () => evening),
      year: 2026,
    });
    expect(summary.crowdedDays.length).toBe(1);
  });

  it("lists every crowded date a repeat lands on, in order", () => {
    const summary = summariseCrowding({
      draft: {
        date: ts(2026, 3, 2),
        startsOn: ts(2026, 3, 2),
        endsOn: ts(2026, 3, 31),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
      },
      existing: [...eightOn(2026, 3, 16), ...eightOn(2026, 3, 9)],
      year: 2026,
    });
    expect(
      summary.crowdedDays.map((day) => new Date(day.date).getDate())
    ).toEqual([9, 16]);
  });
});

describe("months whose squares hold less", () => {
  // May 2026 runs to six week-rows, so on paper it prints in six shorter
  // squares holding six lines rather than eight. A day there is full two
  // events sooner, and the warning has to know that -- otherwise it stays
  // quiet about exactly the month most likely to overflow.
  const manyOn = (count: number, month: number, day: number) =>
    Array.from({ length: count }, () => single(2026, month, day));

  it("six events fill a day in May but not one in June", () => {
    // May 2026 needs six rows; June 2026 fits in five.
    const may = summariseCrowding({
      draft: single(2026, 5, 12),
      existing: manyOn(6, 5, 12),
      year: 2026,
    });
    const june = summariseCrowding({
      draft: single(2026, 6, 10),
      existing: manyOn(6, 6, 10),
      year: 2026,
    });

    expect(may.crowdedDays.length).toBe(1);
    expect(june.crowdedDays).toEqual([]);
  });

  it("five events fill neither", () => {
    // The other side of the line, so the test above cannot pass by calling
    // every May day full.
    const may = summariseCrowding({
      draft: single(2026, 5, 12),
      existing: manyOn(5, 5, 12),
      year: 2026,
    });
    expect(may.crowdedDays).toEqual([]);
  });

  it("a five-row month still takes eight before it is full", () => {
    const march = summariseCrowding({
      draft: single(2026, 3, 15),
      existing: manyOn(7, 3, 15),
      year: 2026,
    });
    const full = summariseCrowding({
      draft: single(2026, 3, 15),
      existing: manyOn(8, 3, 15),
      year: 2026,
    });

    expect(march.crowdedDays).toEqual([]);
    expect(full.crowdedDays.length).toBe(1);
  });
});

describe("the warning Joyce reads", () => {
  it("says nothing for a one-off on a quiet day", () => {
    const summary = summariseCrowding({
      draft: single(2026, 3, 17),
      existing: [],
      year: 2026,
    });
    expect(describeCrowding(summary, { year: 2026 })).toBeNull();
  });

  it("counts the dates by month", () => {
    const summary = summariseCrowding({
      draft: {
        date: ts(2026, 3, 2),
        startsOn: ts(2026, 3, 2),
        endsOn: ts(2026, 4, 30),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
      },
      existing: [],
      year: 2026,
    });
    expect(describeCrowding(summary, { year: 2026 })).toBe(
      "This adds 9 dates to 2026, 5 in March, 4 in April."
    );
  });

  it("warns about the full days by name", () => {
    const summary = summariseCrowding({
      draft: {
        date: ts(2026, 3, 2),
        startsOn: ts(2026, 3, 2),
        endsOn: ts(2026, 3, 31),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
      },
      existing: [...eightOn(2026, 3, 9), ...eightOn(2026, 3, 23)],
      year: 2026,
    });
    expect(describeCrowding(summary, { year: 2026 })).toBe(
      "This adds 5 dates to 2026, all in March. 2 of those days are already " +
        "full (Mar 9, Mar 23), so something will be left off the printed square."
    );
  });

  it("warns about a full day even for a single date", () => {
    const summary = summariseCrowding({
      draft: single(2026, 3, 17),
      existing: eightOn(2026, 3, 17),
      year: 2026,
    });
    expect(describeCrowding(summary, { year: 2026 })).toBe(
      "1 of those day is already full (Mar 17), so something will be left " +
        "off the printed square."
    );
  });

  it("says the span rather than listing ten months", () => {
    const summary = summariseCrowding({
      draft: {
        date: ts(2026, 1, 5),
        startsOn: ts(2026, 1, 5),
        endsOn: ts(2026, 12, 31),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
      },
      existing: [],
      year: 2026,
    });
    const warning = describeCrowding(summary, { year: 2026 }) ?? "";
    expect(warning).toContain("spread from January to December");
    expect(warning).not.toContain("in February,");
  });

  it("does not list dozens of dates", () => {
    const summary = summariseCrowding({
      draft: {
        date: ts(2026, 1, 5),
        startsOn: ts(2026, 1, 5),
        endsOn: ts(2026, 12, 31),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
      },
      existing: Array.from({ length: 8 }, () => ({
        date: ts(2026, 1, 5),
        startsOn: ts(2026, 1, 5),
        endsOn: ts(2026, 12, 31),
        scheduleType: "WEEKLY_DAYS" as const,
        repeatWeekdays: ["MONDAY" as const],
      })),
      year: 2026,
    });
    const warning = describeCrowding(summary, { year: 2026 }) ?? "";
    expect(warning).toContain("and 48 more");
    // Four abbreviated dates named, not fifty-two. The full month names in
    // the by-month sentence are deliberately not matched by this.
    const named = warning.match(/\b[A-Z][a-z]{2} \d{1,2}\b/g) ?? [];
    expect(named.length).toBe(4);
  });
});
