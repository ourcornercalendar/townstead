import { describe, it, expect, vi } from "vitest";
import { generateCalendarPdf } from "./calendar-grid";
import {
  EVENT_DESCRIPTION_PT,
  EVENT_TITLE_PT,
} from "@/lib/events/print-priority";
import type { Doc } from "../../../convex/_generated/dataModel";

/**
 * Part of an event's title printing in regular weight.
 *
 * Joyce asked for "Event Day - Thanksgiving" with only "Event Day" bold.
 * These render a real PDF and read the font weight back out of it, because
 * the one thing that matters is what reaches the paper -- a component tree
 * that looks right can still draw a single bold string.
 *
 * THE FAILURE THAT WOULD MATTER: a tilde printing on the calendar. It goes
 * to several thousand homes and cannot be taken back. Every test here checks
 * the drawn text for markers, and the last block is about nothing else.
 */

vi.setConfig({ testTimeout: 60_000 });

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

const render = (events: Doc<"events">[]) =>
  generateCalendarPdf({
    year: 2027,
    events,
    editionLabel: "Community Calendar",
    calendarEditionId: null,
  });

type Span = { text: string; bold: boolean; size: number; y: number };

async function pdfSpans(buffer: Buffer): Promise<Span[]> {
  const { execFileSync } = await import("node:child_process");
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");

  const dir = mkdtempSync(join(tmpdir(), "title-"));
  const file = join(dir, "cal.pdf");
  writeFileSync(file, buffer);

  const script = `
import json, pymupdf
doc = pymupdf.open(${JSON.stringify(file)})
spans = []
for block in doc[0].get_text("dict")["blocks"]:
    for line in block.get("lines", []):
        for s in line["spans"]:
            spans.append({
                "text": s["text"],
                "bold": "Bold" in s["font"],
                "size": round(s["size"], 2),
                "y": round(s["bbox"][1], 2),
            })
print(json.dumps(spans))
`;
  return JSON.parse(execFileSync("python3", ["-c", script], { encoding: "utf8" }));
}

/** The spans making up one event's title, in the order they are drawn. */
const titleSpans = (spans: Span[], words: string[]) =>
  spans
    .filter((span) => words.some((word) => span.text.includes(word)))
    .map((span) => ({ text: span.text.trim(), bold: span.bold }));

describe("a title that is part bold, part regular", () => {
  it("draws the marked part in regular weight and the rest in bold", async () => {
    const pdf = await render([
      event({
        name: "Event Day - ~Thanksgiving~",
        date: day(2027, 0, 14),
      }),
    ]);
    const spans = await pdfSpans(pdf);

    expect(titleSpans(spans, ["Event Day", "Thanksgiving"])).toEqual([
      { text: "Event Day -", bold: true },
      { text: "Thanksgiving", bold: false },
    ]);
  });

  it("draws both parts at the same size, so the line does not step", async () => {
    const pdf = await render([
      event({ name: "Event Day - ~Thanksgiving~", date: day(2027, 0, 14) }),
    ]);
    const spans = await pdfSpans(pdf);
    const sizes = spans
      .filter((span) => /Event Day|Thanksgiving/.test(span.text))
      .map((span) => span.size);

    expect(new Set(sizes).size).toBe(1);
    // And it is the title size, not the description's.
    expect(sizes[0]).toBe(EVENT_TITLE_PT);
  });

  it("marks the middle of a title", async () => {
    const pdf = await render([
      event({ name: "Market ~and~ Fair", date: day(2027, 0, 14) }),
    ]);
    const spans = await pdfSpans(pdf);

    expect(titleSpans(spans, ["Market", "and", "Fair"])).toEqual([
      { text: "Market", bold: true },
      { text: "and", bold: false },
      { text: "Fair", bold: true },
    ]);
  });

  it("marks the start of a title", async () => {
    const pdf = await render([
      event({ name: "~Annual~ Tree Lighting", date: day(2027, 0, 14) }),
    ]);
    const spans = await pdfSpans(pdf);

    expect(titleSpans(spans, ["Annual", "Tree Lighting"])).toEqual([
      { text: "Annual", bold: false },
      { text: "Tree Lighting", bold: true },
    ]);
  });

  it("still prints the description in regular underneath", async () => {
    const pdf = await render([
      event({
        name: "Event Day - ~Thanksgiving~",
        description: "Old Town Plaza",
        date: day(2027, 0, 14),
      }),
    ]);
    const spans = await pdfSpans(pdf);
    const description = spans.find((span) =>
      span.text.includes("Old Town Plaza")
    );

    expect(description).toBeDefined();
    expect(description?.bold).toBe(false);
    // Still the smaller description size: a regular-weight part of the
    // title must not be mistaken for one.
    expect(description?.size).toBe(EVENT_DESCRIPTION_PT);
    expect(EVENT_DESCRIPTION_PT).toBeLessThan(EVENT_TITLE_PT);
  });

  it("works on a month that needs six week-rows", async () => {
    // January 2027 runs to six rows, so its squares are shorter than a
    // five-row month's. That used to be a separate, half-height rendering
    // path with styles of its own; it is an ordinary square now, and this
    // is here so a title on one of those months is never left behind again.
    const pdf = await render([
      event({ name: "Event Day - ~Thanksgiving~", date: day(2027, 0, 31) }),
    ]);
    const spans = await pdfSpans(pdf);

    expect(titleSpans(spans, ["Event Day", "Thanksgiving"])).toEqual([
      { text: "Event Day -", bold: true },
      { text: "Thanksgiving", bold: false },
    ]);
    // The ordinary title size, which is what a six-row month uses now.
    expect(
      spans.find((span) => span.text.includes("Thanksgiving"))?.size
    ).toBe(EVENT_TITLE_PT);
  });

  it("leaves the other titles on a busy day alone", async () => {
    const pdf = await render([
      event({ name: "Event Day - ~Thanksgiving~", date: day(2027, 0, 14) }),
      event({ name: "Council Meeting", date: day(2027, 0, 14) }),
      event({ name: "Book Club", date: day(2027, 0, 14) }),
    ]);
    const spans = await pdfSpans(pdf);

    expect(
      spans.find((span) => span.text.includes("Council Meeting"))?.bold
    ).toBe(true);
    expect(spans.find((span) => span.text.includes("Book Club"))?.bold).toBe(
      true
    );
  });
});

describe("a long title that has to wrap", () => {
  it("wraps across lines without losing a word or colliding", async () => {
    // The description is nested inside the title's Text precisely because
    // a sibling would be laid out under the FIRST line of a wrapping name.
    // The regular run is nested the same way, so this checks the same trap
    // has not been reopened: a title long enough to take three lines, with
    // the weight changing in the middle of the second.
    const pdf = await render([
      event({
        name: "Elk Grove Community Harvest Festival - ~free admission all weekend~",
        date: day(2027, 0, 28),
      }),
    ]);
    const spans = await pdfSpans(pdf);
    const drawn = spans.map((span) => span.text).join(" ");

    for (const word of [
      "Elk",
      "Grove",
      "Community",
      "Harvest",
      "Festival",
      "free",
      "admission",
      "weekend",
    ]) {
      expect(drawn, word).toContain(word);
    }
    expect(drawn).not.toContain("~");

    // The lines are on separate baselines rather than drawn over one
    // another, which is what the collision would look like.
    const lines = spans
      .filter((span) => /Elk|Festival|weekend|admission/.test(span.text))
      .map((span) => span.y);
    expect(new Set(lines.map((y) => Math.round(y))).size).toBeGreaterThan(1);
  });
});

describe("titles already in the calendar print as they always did", () => {
  it("an ordinary title is still one bold run", async () => {
    const pdf = await render([
      event({ name: "Farmers Market", date: day(2027, 0, 9) }),
    ]);
    const spans = await pdfSpans(pdf);
    const title = spans.filter((span) => span.text.includes("Farmers Market"));

    expect(title).toHaveLength(1);
    expect(title[0].bold).toBe(true);
  });

  it("a title with one stray tilde prints bold, tilde and all", async () => {
    const pdf = await render([
      event({ name: "Soup ~ Salad Night", date: day(2027, 0, 9) }),
    ]);
    const spans = await pdfSpans(pdf);
    const drawn = spans.filter((span) => span.text.includes("Salad"));

    expect(drawn).toHaveLength(1);
    expect(drawn[0].bold).toBe(true);
    expect(drawn[0].text).toContain("Soup ~ Salad Night");
  });
});

describe("no markers reach the paper", () => {
  it("the tildes are not printed", async () => {
    const pdf = await render([
      event({ name: "Event Day - ~Thanksgiving~", date: day(2027, 0, 14) }),
    ]);
    const spans = await pdfSpans(pdf);
    const drawn = spans.map((span) => span.text).join("");

    expect(drawn).toContain("Event Day");
    expect(drawn).toContain("Thanksgiving");
    expect(drawn).not.toContain("~");
  });

  it("an escaped tilde prints as one tilde, not two", async () => {
    const pdf = await render([
      event({ name: "Doors ~~6pm", date: day(2027, 0, 9) }),
    ]);
    const spans = await pdfSpans(pdf);
    const drawn = spans.map((span) => span.text).join("");

    expect(drawn).toContain("Doors ~6pm");
    expect(drawn).not.toContain("~~");
  });
});
