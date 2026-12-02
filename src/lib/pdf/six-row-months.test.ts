import { describe, it, expect, vi } from "vitest";
import { generateCalendarPdf } from "./calendar-grid";
import {
  DAY_NUMBER_CLEARANCE,
  EVENT_DESCRIPTION_PT,
  EVENT_TITLE_PT,
} from "@/lib/events/print-priority";
import { lineBudgetForDate } from "@/lib/events/print-month";
import { SQUARE_LINE_BUDGET } from "@/lib/events/print-priority";
import type { Doc } from "../../../convex/_generated/dataModel";

/**
 * Months that run to six week-rows.
 *
 * WHAT WENT WRONG. The printed page was always drawn in exactly five rows.
 * A month whose days spill into a sixth week had its last two weeks squeezed
 * into the final row as two half-height halves. Joyce reported it as the
 * fifth week "breaking apart", with its events "floating" and splitting
 * between the fourth and fifth weeks -- which is what a 56pt square looks
 * like sitting under a 113pt one, with its day number and its first event
 * drawn on the same line.
 *
 * Those months are now drawn in six equal rows. The squares are shorter, so
 * each holds six lines instead of eight; the five-row months are untouched.
 *
 * Everything here is measured off a real rendered PDF, because the fault was
 * geometry and nothing else would have caught it.
 */

vi.setConfig({ testTimeout: 120_000 });

/** 2027: January, May and October need six rows; the rest need five. */
const SIX_ROW = { year: 2027, month: 0, label: "January 2027" };
const FIVE_ROW = { year: 2027, month: 1, label: "February 2027" };

const day = (y: number, m: number, d: number) => new Date(y, m, d).getTime();

let seq = 0;
const event = (
  fields: Partial<Doc<"events">> & { name: string; date: number }
): Doc<"events"> => {
  seq += 1;
  return {
    _id: `event_${seq}` as Doc<"events">["_id"],
    _creationTime: 0,
    orgId: "org_1",
    scheduleType: "SINGLE_DAY",
    isDeleted: false,
    ...fields,
  } as Doc<"events">;
};

const render = (events: Doc<"events">[], year = 2027) =>
  generateCalendarPdf({
    year,
    events,
    editionLabel: "Community Calendar",
    calendarEditionId: null,
  });

type Span = {
  text: string;
  x: number;
  right: number;
  y: number;
  bottom: number;
  size: number;
  bold: boolean;
  red: boolean;
};

/** The vertical rules of one band of the page, by the band's top edge. */
type ColumnRow = { y: number; xs: number[] };

type PageShapes = { spans: Span[]; rules: number[]; columns: ColumnRow[] };

/** The text and the horizontal rules of one page of the PDF. */
async function pageShapes(buffer: Buffer, pageIndex: number): Promise<PageShapes> {
  const { execFileSync } = await import("node:child_process");
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");

  const dir = mkdtempSync(join(tmpdir(), "rows-"));
  const file = join(dir, "cal.pdf");
  writeFileSync(file, buffer);

  const script = `
import json, pymupdf
doc = pymupdf.open(${JSON.stringify(file)})
page = doc[${pageIndex}]
spans = []
for block in page.get_text("dict")["blocks"]:
    for line in block.get("lines", []):
        for s in line["spans"]:
            spans.append({
                "text": s["text"],
                "x": round(s["bbox"][0], 2),
                "right": round(s["bbox"][2], 2),
                "y": round(s["bbox"][1], 2),
                "bottom": round(s["bbox"][3], 2),
                "size": round(s["size"], 2),
                "bold": "Bold" in s["font"],
                "red": s["color"] != 0 and (s["color"] >> 16 & 255) > 120 and (s["color"] & 255) < 120,
            })
# The full-width horizontal rules are the week-row boundaries.
rules = sorted({
    round(d["rect"][1], 1)
    for d in page.get_drawings()
    if d["rect"][3] - d["rect"][1] < 2 and d["rect"][2] - d["rect"][0] > 400
})
# The vertical rules, gathered per band of the page: the day-name row and
# then each week row. These are the column boundaries, and in the row that
# carries two dates per square they are what proves a split column is still
# as wide as every other one.
columns = {}
for d in page.get_drawings():
    x0, y0, x1, y1 = d["rect"]
    if x1 - x0 < 2 and y1 - y0 > 10:
        columns.setdefault(round(y0, 1), set()).add(round(x0, 2))
bands = [
    {"y": y, "xs": sorted(xs)}
    for y, xs in sorted(columns.items())
    if len(xs) >= 6
]
print(json.dumps({"spans": spans, "rules": rules, "columns": bands}))
`;
  return JSON.parse(execFileSync("python3", ["-c", script], { encoding: "utf8" }));
}

/** Where each day number sits, by the day it shows. */
const dayNumbers = (shapes: PageShapes) => {
  const found = new Map<number, Span>();
  for (const span of shapes.spans) {
    const text = span.text.trim();
    if (!/^\d{1,2}$/.test(text)) continue;
    if (span.size < 10) continue; // the day number is 11pt; events are 8 and under
    found.set(Number(text), span);
  }
  return found;
};

/**
 * How many lines of text a set of spans occupies.
 *
 * Clustered with a tolerance rather than rounded: two spans set side by
 * side on the same line can differ by a few hundredths of a point, and
 * rounding to the nearest integer put them either side of a boundary and
 * counted one line as two.
 */
const lineCount = (spans: { y: number }[]) => {
  const sorted = spans.map((span) => span.y).sort((a, b) => a - b);
  let lines = 0;
  let previous = -Infinity;
  for (const y of sorted) {
    if (y - previous > 2) lines += 1;
    previous = y;
  }
  return lines;
};

/** The gaps between consecutive week-row rules. */
const rowHeights = (shapes: PageShapes) => {
  // The first rule is the top of the day-name row; every one after it is
  // the top edge of a week row. The last row has no rule of its own at the
  // bottom -- it ends at the page edge.
  const weekRules = shapes.rules.slice(1);
  return weekRules
    .slice(1)
    .map((rule, index) => Number((rule - weekRules[index]).toFixed(1)));
};

describe("a month that needs six week-rows", () => {
  it("is drawn in five equal rows, like every other month", async () => {
    // Measured off Joyce's printed August 2026 (Saturday column, which
    // avoids the fold): day numbers 1, 8, 15, 22, 29 at y 1022, 1213,
    // 1405, 1606, 1819 -- five rows, all the same height. A six-week month
    // does NOT get a sixth row.
    const pdf = await render([]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const heights = rowHeights(shapes);

    expect(heights).toHaveLength(4);
    for (const height of heights) {
      expect(Math.abs(height - heights[0])).toBeLessThan(0.5);
    }
  });

  it("its rows are the same height as a five-week month's", async () => {
    // The grid is identical on every page of the calendar.
    const pdf = await render([]);
    const six = rowHeights(await pageShapes(pdf, SIX_ROW.month));
    const five = rowHeights(await pageShapes(pdf, FIVE_ROW.month));

    expect(six[0]).toBeCloseTo(five[0], 0);
  });

  it("gives every week its own full-width row", async () => {
    // The squeeze put two weeks in one row, so the 24th and the 31st shared
    // a square. They must be a row apart.
    const pdf = await render([]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const numbers = dayNumbers(shapes);

    const twentyFourth = numbers.get(24);
    const thirtyFirst = numbers.get(31);
    expect(twentyFourth).toBeDefined();
    expect(thirtyFirst).toBeDefined();
    expect(thirtyFirst!.y).toBeGreaterThan(twentyFourth!.y);
    // Same column: both are Sundays.
    expect(thirtyFirst!.x).toBeCloseTo(twentyFourth!.x, 0);
  });

  it("the last row reaches the bottom of the page", async () => {
    const pdf = await render([]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const lastRule = shapes.rules[shapes.rules.length - 1];
    const heights = rowHeights(shapes);

    // Letter landscape is 612pt tall, and the final row is a full one.
    expect(612 - lastRule).toBeCloseTo(heights[0], 0);
  });

  it("an event's text never runs into the day number", async () => {
    const pdf = await render([
      event({
        name: "Elk Grove Community Chorus Winter Concert",
        description: "Doors at six",
        date: day(2027, 0, 24),
      }),
      event({ name: "Late Night Skate", date: day(2027, 0, 31) }),
    ]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const numbers = dayNumbers(shapes);

    for (const [dayOfMonth, title] of [
      [24, "Elk Grove"],
      [31, "Late Night Skate"],
    ] as const) {
      const number = numbers.get(dayOfMonth)!;
      const text = shapes.spans.filter((span) => span.text.includes(title));
      expect(text.length, title).toBeGreaterThan(0);
      for (const span of text) {
        const sameBand = span.y < number.bottom && span.bottom > number.y;
        const overlapsSideways = span.x < number.right && span.right > number.x;
        expect(sameBand && overlapsSideways, `${title}`).toBe(false);
      }
    }
  });
});

describe("the two dates stacked in one square", () => {
  // August 2026, the month on Joyce's printed page: the 30th sits under
  // the 23rd and the 31st under the 24th, while the 25th to the 29th are
  // full boxes beside them.
  const AUG = { year: 2026, month: 7 };
  const augustPdf = () =>
    generateCalendarPdf({
      year: AUG.year,
      events: [],
      editionLabel: "Elk Grove",
      calendarEditionId: null,
    });

  it("puts the overflow days under the right dates, in the right columns", async () => {
    const shapes = await pageShapes(await augustPdf(), AUG.month);
    const numbers = dayNumbers(shapes);

    // 30 under 23, 31 under 24, same columns.
    for (const [above, below] of [
      [23, 30],
      [24, 31],
    ] as const) {
      expect(numbers.get(below)!.x).toBeCloseTo(numbers.get(above)!.x, 0);
      expect(numbers.get(below)!.y).toBeGreaterThan(numbers.get(above)!.y);
    }
  });

  it("leaves the columns with nothing beneath them as whole boxes", async () => {
    // THE FAULT THIS IS ABOUT. These five used to be drawn as half cells
    // with an empty half underneath, so their events sat in the top half
    // with a gap below -- the fifth week "breaking apart" and its events
    // "floating" that Joyce reported.
    const shapes = await pageShapes(await augustPdf(), AUG.month);
    const numbers = dayNumbers(shapes);

    // The 25th-29th share a baseline with the 23rd and 24th: one row.
    for (const day of [25, 26, 27, 28, 29]) {
      expect(numbers.get(day)!.y, `day ${day}`).toBeCloseTo(
        numbers.get(23)!.y,
        0
      );
    }

    // And nothing is drawn level with the 30th in those columns, which is
    // what an empty lower half would leave room for.
    const bottomRowY = numbers.get(30)!.y;
    for (const day of [25, 26, 27, 28, 29]) {
      expect(numbers.get(day)!.y, `day ${day}`).toBeLessThan(bottomRowY);
    }
  });

  it("a split column is exactly as wide as every other column", async () => {
    // "Why are they thinner width wise? They should be the same width just
    // shorter in height." The two stacked columns came out 107.5pt wide in
    // a row of 115.5pt ones, so the last row's rules did not line up with
    // the four rows above it.
    //
    // The cause was `flex: 1`, which sizes a square's CONTENT box and adds
    // padding outside it. A plain square has 4pt of padding and a stacked
    // one has none, so the same `flex: 1` gave them outer widths 8pt apart.
    const shapes = await pageShapes(await augustPdf(), AUG.month);
    const bands = shapes.columns;
    expect(bands.length).toBe(6); // day names, then five week rows

    const reference = bands[0].xs;
    for (const band of bands) {
      for (const [index, x] of band.xs.entries()) {
        expect(x, `rule ${index} at y ${band.y}`).toBeCloseTo(
          reference[index],
          1
        );
      }
    }

    // And the columns are genuinely even, not merely consistent.
    const widths = reference
      .slice(1)
      .map((x, index) => x - reference[index])
      .concat(reference[0]);
    for (const width of widths) {
      expect(width).toBeCloseTo(widths[0], 1);
    }
  });

  it("a column with nothing beneath it holds a WHOLE box of events", async () => {
    // The position tests above cannot see this: a half cell and a whole
    // box both put their day number at the top. What separates them is how
    // much they hold. The 25th has no 6th-week date beneath it, so it must
    // take a full square's worth -- under the old code it was a half cell
    // and would trim at three lines.
    const whole = lineBudgetForDate(2026, 7, 25);
    const events = Array.from({ length: whole }, (_, index) => ({
      _id: `whole_${index}`,
      _creationTime: 0,
      orgId: "org_1",
      scheduleType: "SINGLE_DAY",
      isDeleted: false,
      name: `Whole Box ${index + 1}`,
      date: day(2026, 7, 25),
      startsOn: day(2026, 7, 25),
      printPriority: index + 1,
    })) as unknown as Doc<"events">[];

    const pdf = await generateCalendarPdf({
      year: 2026,
      events,
      editionLabel: "Elk Grove",
      calendarEditionId: null,
    });
    const shapes = await pageShapes(pdf, AUG.month);
    const text = shapes.spans.map((span) => span.text).join(" ");

    for (let index = 1; index <= whole; index += 1) {
      expect(text, `Whole Box ${index}`).toContain(`Whole Box ${index}`);
    }
    expect(text).not.toMatch(/\+\d more/);
  });

  it("a whole box holds more than a stacked half", async () => {
    // The 25th is a full box; the 23rd is the top half of a stacked one.
    expect(lineBudgetForDate(2026, 7, 25)).toBeGreaterThan(
      lineBudgetForDate(2026, 7, 23)
    );
    expect(lineBudgetForDate(2026, 7, 23)).toBe(lineBudgetForDate(2026, 7, 30));
    // And a day in an ordinary week is a whole box too.
    expect(lineBudgetForDate(2026, 7, 12)).toBe(lineBudgetForDate(2026, 7, 25));
  });

  it("a five-week month stacks nothing", async () => {
    for (const day of [1, 15, 28, 30]) {
      expect(lineBudgetForDate(2027, 1, 1)).toBe(
        lineBudgetForDate(2027, 1, Math.min(day, 28))
      );
    }
  });
});

describe("what each kind of square holds", () => {
  const PART_WEEK = lineBudgetForDate(2027, 0, 31);

  it("a part-week square holds less than a full week's", () => {
    // The 17th is in one of the three full weeks; the 24th is NOT -- it is
    // the second-to-last row, which is short even though it is a complete
    // week. That is the part people get wrong.
    expect(PART_WEEK).toBeLessThan(lineBudgetForDate(2027, 0, 17));
    expect(lineBudgetForDate(2027, 0, 24)).toBe(PART_WEEK);
  });

  it("prints what fits on the last row and counts the rest", async () => {
    const pdf = await render(
      Array.from({ length: 9 }, (_, index) =>
        event({
          name: `Event Number ${index + 1}`,
          date: day(2027, 0, 31),
          printPriority: index + 1,
        })
      )
    );
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const text = shapes.spans.map((span) => span.text).join(" ");

    // One line of the budget goes to the marker; nothing is dropped
    // silently, which the old squeezed row did past the third event.
    const printed = PART_WEEK - 1;
    expect(text).toContain(`Event Number ${printed}`);
    expect(text).toContain(`+${9 - printed} more`);
  });

  it("a full week in the same month still holds the full budget", async () => {
    const budget = lineBudgetForDate(2027, 0, 17);
    const pdf = await render(
      Array.from({ length: budget }, (_, index) =>
        event({
          name: `Full Week ${index + 1}`,
          date: day(2027, 0, 17),
          printPriority: index + 1,
        })
      )
    );
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const text = shapes.spans.map((span) => span.text).join(" ");

    for (let index = 1; index <= budget; index += 1) {
      expect(text, `Full Week ${index}`).toContain(`Full Week ${index}`);
    }
    expect(text).not.toMatch(/\+\d more/);
  });

  it("nothing is drawn over the row below it", async () => {
    const pdf = await render(
      Array.from({ length: 12 }, (_, index) =>
        event({
          name: `Crowded ${index + 1}`,
          description: "with a description as well",
          date: day(2027, 0, 17),
          printPriority: index + 1,
        })
      )
    );
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const nextRow = dayNumbers(shapes).get(24)!;

    for (const span of shapes.spans.filter((s) => s.text.includes("Crowded"))) {
      expect(span.bottom, span.text).toBeLessThan(nextRow.y);
    }
  });
});

describe("months that fit in five rows are untouched", () => {
  it("is still drawn in five rows", async () => {
    const pdf = await render([]);
    const shapes = await pageShapes(pdf, FIVE_ROW.month);
    expect(rowHeights(shapes)).toHaveLength(4);
  });

  it("all five of its rows are equal", async () => {
    const pdf = await render([]);
    const heights = rowHeights(await pageShapes(pdf, FIVE_ROW.month));
    for (const height of heights) {
      expect(Math.abs(height - heights[0])).toBeLessThan(0.5);
    }
  });

  it("still holds the full budget of events on one day", async () => {
    const pdf = await render(
      Array.from({ length: SQUARE_LINE_BUDGET }, (_, index) =>
        event({
          name: `Full Budget ${index + 1}`,
          date: day(2027, 1, 10),
          printPriority: index + 1,
        })
      )
    );
    const shapes = await pageShapes(pdf, FIVE_ROW.month);
    const text = shapes.spans.map((span) => span.text).join(" ");

    for (let index = 1; index <= SQUARE_LINE_BUDGET; index += 1) {
      expect(text, `Full Budget ${index}`).toContain(`Full Budget ${index}`);
    }
    expect(text).not.toMatch(/\+\d more/);
  });
});

describe("how much of a name fits on a line", () => {
  it("sets the events smaller than the day number, and the description smaller again", async () => {
    const pdf = await render([
      event({
        name: "Elk Grove Chamber Coffee & Commerce - elkgroveca.com",
        description: "Every second Tuesday",
        date: day(2027, 0, 25),
      }),
    ]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const title = shapes.spans.find((s) => s.text.includes("Elk Grove"))!;
    const description = shapes.spans.find((s) =>
      s.text.includes("Every second")
    )!;
    const number = dayNumbers(shapes).get(25)!;

    expect(title.size).toBe(EVENT_TITLE_PT);
    expect(description.size).toBe(EVENT_DESCRIPTION_PT);
    expect(title.size).toBeLessThan(number.size);
    expect(description.size).toBeLessThan(title.size);
  });

  it("fits the kind of name that was being cut off, address and all", async () => {
    // The name from Joyce's calendar that prompted the smaller type. At the
    // old size it took three lines of the square and was still truncated.
    const pdf = await render([
      event({
        name: "Elk Grove Chamber Coffee & Commerce - elkgroveca.com",
        date: day(2027, 0, 25),
      }),
    ]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const drawn = shapes.spans
      .filter((s) => s.size === EVENT_TITLE_PT)
      .map((s) => s.text)
      .join("");

    expect(drawn).toContain("Elk Grove Chamber Coffee");
    // The whole address reaches the paper, with no ellipsis where the end
    // of it should be.
    expect(drawn).toContain("elkgroveca.com");
    expect(drawn).not.toContain("\u2026");
    expect(drawn).not.toContain("...");

    // Two lines, counted by baseline rather than by span: the name and the
    // address are separate spans now, because they are set in different
    // weights.
    expect(
      lineCount(shapes.spans.filter((span) => span.size === EVENT_TITLE_PT))
    ).toBe(2);
  });

  it("sets the address after the dash in regular weight", async () => {
    // The house style of the printed calendar: the name is bold and the
    // address that follows it is not.
    const pdf = await render([
      event({
        name: "Elk Grove Chamber Business Mixer - elkgroveca.com",
        date: day(2027, 0, 25),
      }),
    ]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    // Matched on one word, not a phrase: how much of the name lands on a
    // line moves with the type size, and a two-word matcher broke the
    // moment the title went from 6pt to 6.5pt and "Business Mixer" was
    // split across two lines. What is being tested is weight and size, not
    // where the line happens to break.
    const name = shapes.spans.find((s) => s.text.includes("Mixer"))!;
    const address = shapes.spans.find((s) => s.text.includes("elkgroveca"))!;
    expect(name, "the name").toBeDefined();
    expect(address, "the address").toBeDefined();

    expect(name.bold).toBe(true);
    expect(address.bold).toBe(false);
    // Same size, so the line does not step mid-entry.
    expect(address.size).toBe(name.size);
  });

  it("leaves a school date red, dash and address included", async () => {
    // The red is what marks a school listing out on the printed page, and
    // it has to carry across the weight change -- a half-red entry would
    // look like a mistake.
    const pdf = await render([
      event({
        name: "EGUSD Min Day Track A - egusd.net",
        date: day(2027, 0, 25),
        isScusd: true,
      }),
    ]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const name = shapes.spans.find((s) => s.text.includes("EGUSD"))!;
    const address = shapes.spans.find((s) => s.text.includes("egusd.net"))!;

    expect(name.red, "the name should be red").toBe(true);
    expect(address.red, "the address should be red too").toBe(true);
    expect(address.bold).toBe(false);
  });

  it("leaves an ordinary event black", async () => {
    const pdf = await render([
      event({ name: "Zoo After Hours - saczoo.org", date: day(2027, 0, 25) }),
    ]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    for (const span of shapes.spans.filter((s) => /Zoo|saczoo/.test(s.text))) {
      expect(span.red, span.text).toBe(false);
    }
  });

  it("leaves room for the whole day number, measured from the square's top", async () => {
    // The clearance below the day number is derived from the number's own
    // size, and this is why. It was once a flat 13pt against a 15pt number,
    // which only showed up when the type got small enough for a first line
    // to reach that corner.
    //
    // Measured rather than inferred from a wrap: the number's box is
    // compared against the top of its own square, so the test says what it
    // means whatever the type size does to where lines break.
    const pdf = await render([]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const number = dayNumbers(shapes).get(25)!;

    // The rule immediately above this number is the top of its square.
    const squareTop = Math.max(
      ...shapes.rules.filter((rule) => rule < number.y)
    );
    const numberReaches = number.bottom - squareTop;

    expect(numberReaches).toBeGreaterThan(0);
    expect(DAY_NUMBER_CLEARANCE).toBeGreaterThanOrEqual(numberReaches);
  });

  it("starts the first line of text below the day number", async () => {
    const pdf = await render([
      event({
        name: "Elk Grove Chamber Coffee & Commerce - elkgroveca.com",
        date: day(2027, 0, 25),
      }),
    ]);
    const shapes = await pageShapes(pdf, SIX_ROW.month);
    const number = dayNumbers(shapes).get(25)!;
    const first = shapes.spans.find((s) => s.text.includes("Elk Grove"))!;

    expect(first.y).toBeGreaterThanOrEqual(number.bottom);
  });
});
