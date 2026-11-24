import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  EVENT_SCHEDULE_TYPES,
  expandEventOccurrences,
  formatEventSchedule,
  type RecurringEventLike,
} from "./recurrence";

const ts = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day).getTime();

/** Local calendar dates, not ISO/UTC: an occurrence is a day on Joyce's
 *  calendar, and toISOString() in a negative-offset zone reports the day
 *  before for anything at local midnight. */
const dates = (event: RecurringEventLike, year = 2026) =>
  expandEventOccurrences(event, year).map((occurrence) => {
    const date = new Date(occurrence.date);
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
      date.getDate()
    )}`;
  });

describe("every N days", () => {
  it("every day between two dates", () => {
    expect(
      dates({
        date: ts(2026, 3, 1),
        startsOn: ts(2026, 3, 1),
        endsOn: ts(2026, 3, 5),
        scheduleType: "EVERY_N_DAYS",
      })
    ).toEqual([
      "2026-03-01",
      "2026-03-02",
      "2026-03-03",
      "2026-03-04",
      "2026-03-05",
    ]);
  });

  it("every other day skips the days in between", () => {
    expect(
      dates({
        date: ts(2026, 3, 1),
        startsOn: ts(2026, 3, 1),
        endsOn: ts(2026, 3, 9),
        scheduleType: "EVERY_N_DAYS",
        repeatInterval: 2,
      })
    ).toEqual([
      "2026-03-01",
      "2026-03-03",
      "2026-03-05",
      "2026-03-07",
      "2026-03-09",
    ]);
  });

  it("every third day", () => {
    expect(
      dates({
        date: ts(2026, 6, 1),
        startsOn: ts(2026, 6, 1),
        endsOn: ts(2026, 6, 10),
        scheduleType: "EVERY_N_DAYS",
        repeatInterval: 3,
      })
    ).toEqual(["2026-06-01", "2026-06-04", "2026-06-07", "2026-06-10"]);
  });

  it("keeps the every-other-day rhythm across the new year", () => {
    // The 2026 series ends on an odd beat (31 Dec), so 2027 must open on
    // 2 Jan. An expander that restarts each year from 1 January would put
    // every date in 2027 on the wrong day.
    const event: RecurringEventLike = {
      date: ts(2026, 12, 29),
      startsOn: ts(2026, 12, 29),
      endsOn: ts(2027, 1, 6),
      scheduleType: "EVERY_N_DAYS",
      repeatInterval: 2,
    };
    expect(dates(event, 2026)).toEqual(["2026-12-29", "2026-12-31"]);
    expect(dates(event, 2027)).toEqual([
      "2027-01-02",
      "2027-01-04",
      "2027-01-06",
    ]);
  });

  it("every occurrence lands at local midnight", () => {
    const occurrences = expandEventOccurrences(
      {
        date: new Date(2026, 2, 1, 18, 30).getTime(),
        startsOn: new Date(2026, 2, 1, 18, 30).getTime(),
        endsOn: ts(2026, 3, 5),
        scheduleType: "EVERY_N_DAYS",
      },
      2026
    );
    expect(occurrences.length).toBe(5);
    for (const occurrence of occurrences) {
      const date = new Date(occurrence.date);
      expect([date.getHours(), date.getMinutes()]).toEqual([0, 0]);
    }
  });

  it("an open-ended series runs to the end of the year asked for", () => {
    const run = dates({
      date: ts(2026, 12, 25),
      startsOn: ts(2026, 12, 25),
      scheduleType: "EVERY_N_DAYS",
      repeatInterval: 3,
    });
    expect(run[0]).toBe("2026-12-25");
    expect(run[run.length - 1]).toBe("2026-12-31");
  });

  it("nothing before the series starts", () => {
    expect(
      dates(
        {
          date: ts(2026, 5, 1),
          startsOn: ts(2026, 5, 1),
          endsOn: ts(2026, 5, 10),
          scheduleType: "EVERY_N_DAYS",
        },
        2025
      )
    ).toEqual([]);
  });
});

describe("chosen weekdays", () => {
  it("several weekdays in the same week", () => {
    expect(
      dates({
        date: ts(2026, 3, 2), // a Monday
        startsOn: ts(2026, 3, 2),
        endsOn: ts(2026, 3, 15),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY", "WEDNESDAY", "FRIDAY"],
      })
    ).toEqual([
      "2026-03-02",
      "2026-03-04",
      "2026-03-06",
      "2026-03-09",
      "2026-03-11",
      "2026-03-13",
    ]);
  });

  it("every other week counts from the week it starts in", () => {
    expect(
      dates({
        date: ts(2026, 3, 3), // Tuesday
        startsOn: ts(2026, 3, 3),
        endsOn: ts(2026, 4, 30),
        scheduleType: "WEEKLY_DAYS",
        repeatInterval: 2,
        repeatWeekdays: ["TUESDAY"],
      })
    ).toEqual([
      "2026-03-03",
      "2026-03-17",
      "2026-03-31",
      "2026-04-14",
      "2026-04-28",
    ]);
  });

  it("a fortnightly series does not reset at the month boundary", () => {
    // "Second and fourth Tuesday" would give 14 April here; a true
    // fortnightly cadence from 31 March gives 14 April as well, but 28 April
    // instead of the month pattern's 28th-only-if-it-is-the-fourth.
    const fortnightly = dates({
      date: ts(2026, 3, 3),
      startsOn: ts(2026, 3, 3),
      endsOn: ts(2026, 12, 31),
      scheduleType: "WEEKLY_DAYS",
      repeatInterval: 2,
      repeatWeekdays: ["TUESDAY"],
    });
    // Every gap is exactly 14 days, all year.
    for (let index = 1; index < fortnightly.length; index += 1) {
      const previous = new Date(`${fortnightly[index - 1]}T12:00:00`);
      const current = new Date(`${fortnightly[index]}T12:00:00`);
      const gap = Math.round(
        (current.getTime() - previous.getTime()) / 86_400_000
      );
      expect(gap).toBe(14);
    }
  });

  it("keeps the fortnightly beat across the new year", () => {
    const event: RecurringEventLike = {
      date: ts(2026, 12, 22), // Tuesday
      startsOn: ts(2026, 12, 22),
      endsOn: ts(2027, 2, 28),
      scheduleType: "WEEKLY_DAYS",
      repeatInterval: 2,
      repeatWeekdays: ["TUESDAY"],
    };
    expect(dates(event, 2026)).toEqual(["2026-12-22"]);
    expect(dates(event, 2027).slice(0, 3)).toEqual([
      "2027-01-05",
      "2027-01-19",
      "2027-02-02",
    ]);
  });

  it("does not start before the start date, even mid-week", () => {
    // Starts on a Wednesday but Monday is chosen too: the Monday of that
    // same week is before the start and must not appear.
    expect(
      dates({
        date: ts(2026, 3, 4), // Wednesday
        startsOn: ts(2026, 3, 4),
        endsOn: ts(2026, 3, 10),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY", "WEDNESDAY"],
      })
    ).toEqual(["2026-03-04", "2026-03-09"]);
  });

  it("no weekdays chosen means no dates, not every day", () => {
    expect(
      dates({
        date: ts(2026, 3, 2),
        startsOn: ts(2026, 3, 2),
        endsOn: ts(2026, 3, 31),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: [],
      })
    ).toEqual([]);
  });

});

describe("stopping after a number of times", () => {
  it("stops after the given count", () => {
    expect(
      dates({
        date: ts(2026, 3, 2),
        startsOn: ts(2026, 3, 2),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
        repeatCount: 3,
      })
    ).toEqual(["2026-03-02", "2026-03-09", "2026-03-16"]);
  });

  it("counts occurrences across years, not per year", () => {
    const event: RecurringEventLike = {
      date: ts(2026, 12, 21), // Monday
      startsOn: ts(2026, 12, 21),
      scheduleType: "WEEKLY_DAYS",
      repeatWeekdays: ["MONDAY"],
      repeatCount: 3,
    };
    expect(dates(event, 2026)).toEqual(["2026-12-21", "2026-12-28"]);
    // Only one of the three is left for 2027.
    expect(dates(event, 2027)).toEqual(["2027-01-04"]);
    expect(dates(event, 2028)).toEqual([]);
  });

  it("works for every-other-day too", () => {
    expect(
      dates({
        date: ts(2026, 3, 1),
        startsOn: ts(2026, 3, 1),
        scheduleType: "EVERY_N_DAYS",
        repeatInterval: 2,
        repeatCount: 4,
      })
    ).toEqual(["2026-03-01", "2026-03-03", "2026-03-05", "2026-03-07"]);
  });

  it("a skipped date does not use up one of the times", () => {
    // Three Mondays were asked for, so three Mondays should appear even
    // though the second one is cancelled.
    expect(
      dates({
        date: ts(2026, 3, 2),
        startsOn: ts(2026, 3, 2),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
        repeatCount: 3,
        skipDates: [ts(2026, 3, 9)],
      })
    ).toEqual(["2026-03-02", "2026-03-16", "2026-03-23"]);
  });
});

describe("skipped dates", () => {
  it("drops a cancelled date from a daily repeat", () => {
    expect(
      dates({
        date: ts(2026, 3, 1),
        startsOn: ts(2026, 3, 1),
        endsOn: ts(2026, 3, 5),
        scheduleType: "EVERY_N_DAYS",
        skipDates: [ts(2026, 3, 3)],
      })
    ).toEqual(["2026-03-01", "2026-03-02", "2026-03-04", "2026-03-05"]);
  });

  it("matches the day, not the exact time", () => {
    expect(
      dates({
        date: ts(2026, 3, 1),
        startsOn: ts(2026, 3, 1),
        endsOn: ts(2026, 3, 3),
        scheduleType: "EVERY_N_DAYS",
        skipDates: [new Date(2026, 2, 2, 19, 45).getTime()],
      })
    ).toEqual(["2026-03-01", "2026-03-03"]);
  });

  it("applies to the patterns that already existed", () => {
    expect(
      dates({
        date: ts(2026, 5, 10),
        startsOn: ts(2026, 5, 10),
        endsOn: ts(2026, 5, 13),
        scheduleType: "DAILY_RANGE",
        skipDates: [ts(2026, 5, 11)],
      })
    ).toEqual(["2026-05-10", "2026-05-12", "2026-05-13"]);
  });

  it("a skip date outside the series changes nothing", () => {
    expect(
      dates({
        date: ts(2026, 3, 1),
        startsOn: ts(2026, 3, 1),
        endsOn: ts(2026, 3, 3),
        scheduleType: "EVERY_N_DAYS",
        skipDates: [ts(2026, 9, 9)],
      })
    ).toEqual(["2026-03-01", "2026-03-02", "2026-03-03"]);
  });
});

describe("how the schedule reads", () => {
  it("describes the daily patterns in words", () => {
    const base = {
      date: ts(2026, 3, 1),
      startsOn: ts(2026, 3, 1),
      endsOn: ts(2026, 3, 31),
      scheduleType: "EVERY_N_DAYS",
    } as const;
    expect(formatEventSchedule(base, 2026)).toBe("Every day, until 03/31/2026");
    expect(formatEventSchedule({ ...base, repeatInterval: 2 }, 2026)).toBe(
      "Every other day, until 03/31/2026"
    );
    expect(formatEventSchedule({ ...base, repeatInterval: 3 }, 2026)).toBe(
      "Every 3 days, until 03/31/2026"
    );
  });

  it("names the weekdays", () => {
    expect(
      formatEventSchedule(
        {
          date: ts(2026, 3, 2),
          startsOn: ts(2026, 3, 2),
          scheduleType: "WEEKLY_DAYS",
          repeatWeekdays: ["MONDAY", "WEDNESDAY", "FRIDAY"],
        },
        2026
      )
    ).toBe("Every Monday, Wednesday and Friday");
  });

  it("says when a repeat stops after a number of times", () => {
    expect(
      formatEventSchedule(
        {
          date: ts(2026, 3, 2),
          startsOn: ts(2026, 3, 2),
          endsOn: ts(2026, 12, 31),
          scheduleType: "WEEKLY_DAYS",
          repeatInterval: 2,
          repeatWeekdays: ["TUESDAY"],
          repeatCount: 6,
        },
        2026
      )
    ).toBe("Every other Tuesday, 6 times");
  });

  it("mentions skipped dates", () => {
    expect(
      formatEventSchedule(
        {
          date: ts(2026, 3, 2),
          startsOn: ts(2026, 3, 2),
          scheduleType: "WEEKLY_DAYS",
          repeatWeekdays: ["MONDAY"],
          skipDates: [ts(2026, 3, 9), ts(2026, 3, 16)],
        },
        2026
      )
    ).toBe("Every Monday, 2 dates skipped");
  });

  it("leaves the patterns that already existed worded as they were", () => {
    expect(
      formatEventSchedule(
        {
          date: ts(2026, 1, 1),
          startsOn: ts(2026, 1, 1),
          endsOn: ts(2026, 12, 31),
          scheduleType: "MONTHLY_ORDINAL_WEEKDAY",
          monthlyOrdinal: "FIRST",
          monthlyWeekday: "SATURDAY",
          monthlyMonthSelector: "EVERY",
        },
        2026
      )
    ).toBe("Every first Saturday of every month");
  });
});

/** The clock-change cases only mean something in a zone that changes its
 *  clocks. The test container runs on UTC, which has no daylight saving, so
 *  without this the assertions below pass whatever the arithmetic does.
 *  Pacific is the zone Joyce's calendar actually runs in. */
describe("clock changes (Pacific)", () => {
  const originalZone = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "America/Los_Angeles";
  });
  afterAll(() => {
    process.env.TZ = originalZone;
  });

  it("the zone really does change its clocks", () => {
    // Guards the guard: if this is ever 48, the two tests below are empty.
    const before = new Date(2026, 2, 7);
    const after = new Date(2026, 2, 9);
    expect((after.getTime() - before.getTime()) / 3_600_000).toBe(47);
  });

  it("keeps every-other-day through the spring change", () => {
    // Daylight saving starts 8 March 2026: the local midnights either side
    // are 23 hours apart, which is where a hours/24 expander loses a day.
    expect(
      dates({
        date: ts(2026, 3, 6),
        startsOn: ts(2026, 3, 6),
        endsOn: ts(2026, 3, 12),
        scheduleType: "EVERY_N_DAYS",
        repeatInterval: 2,
      })
    ).toEqual(["2026-03-06", "2026-03-08", "2026-03-10", "2026-03-12"]);
  });

  it("keeps a weekly repeat through the autumn change", () => {
    // Daylight saving ends 1 November 2026.
    expect(
      dates({
        date: ts(2026, 10, 26), // Monday
        startsOn: ts(2026, 10, 26),
        endsOn: ts(2026, 11, 9),
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
      })
    ).toEqual(["2026-10-26", "2026-11-02", "2026-11-09"]);
  });

  it("holds the every-other-day phase into a later year", () => {
    // 1 Jan 2026 to 1 Jan 2027 is 365 local days, but 364 days and 23 hours
    // of elapsed time, because the clocks went forward in between. An
    // expander that truncates that to 364 whole days thinks 2027 opens on an
    // even beat, and puts every date in 2027 one day out.
    const event: RecurringEventLike = {
      date: ts(2026, 1, 1),
      startsOn: ts(2026, 1, 1),
      endsOn: ts(2027, 12, 31),
      scheduleType: "EVERY_N_DAYS",
      repeatInterval: 2,
    };
    expect(dates(event, 2026).slice(-1)).toEqual(["2026-12-31"]);
    expect(dates(event, 2027).slice(0, 2)).toEqual([
      "2027-01-02",
      "2027-01-04",
    ]);
  });

  it("every other week stays fortnightly through the spring change", () => {
    expect(
      dates({
        date: ts(2026, 2, 24), // Tuesday
        startsOn: ts(2026, 2, 24),
        endsOn: ts(2026, 4, 7),
        scheduleType: "WEEKLY_DAYS",
        repeatInterval: 2,
        repeatWeekdays: ["TUESDAY"],
      })
    ).toEqual(["2026-02-24", "2026-03-10", "2026-03-24", "2026-04-07"]);
  });
});

describe("what every schedule type guarantees", () => {
  it("returns local midnight, whatever time of day the event is stored at", () => {
    // The crowding warning counts how many events share a day by comparing
    // these timestamps directly. If any schedule type ever returned the
    // event's own time of day instead, two events on the same evening would
    // land on different days and a full square would stop being noticed.
    const evening = (month: number, day: number) =>
      new Date(2026, month - 1, day, 19, 45).getTime();
    for (const { value } of EVENT_SCHEDULE_TYPES) {
      const occurrences = expandEventOccurrences(
        {
          date: evening(3, 2),
          startsOn: evening(3, 2),
          endsOn: evening(4, 30),
          scheduleType: value,
          monthlyOrdinal: "FIRST",
          monthlyWeekday: "MONDAY",
          monthlyMonthSelector: "EVERY",
          repeatWeekdays: ["MONDAY"],
        },
        2026
      );
      expect(occurrences.length, value).toBeGreaterThan(0);
      for (const occurrence of occurrences) {
        const date = new Date(occurrence.date);
        expect(
          [date.getHours(), date.getMinutes(), date.getSeconds()],
          `${value} ${date}`
        ).toEqual([0, 0, 0]);
      }
    }
  });
});
