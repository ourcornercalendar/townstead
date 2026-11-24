import { describe, expect, it } from "vitest";
import {
  hasTitleMarkup,
  parseEventTitle,
  plainEventTitle,
  toggleRegular,
} from "./title-format";

/**
 * Part of a title printing in regular weight instead of bold.
 *
 * THE FAILURE THAT WOULD MATTER MOST is not a title rendering wrongly -- it
 * is a marker reaching paper. A stray tilde printed on a calendar that went
 * to several thousand homes cannot be taken back, and the same goes for one
 * in a spreadsheet or a page title. The "nothing leaks" block is that.
 *
 * The second is titles that already exist changing appearance on their own.
 * Years of events are in this calendar; none of them were written with this
 * feature in mind.
 */

describe("splitting a title into bold and regular", () => {
  it("the whole title is bold when nothing is marked", () => {
    expect(parseEventTitle("Farmers Market")).toEqual([
      { text: "Farmers Market", bold: true },
    ]);
  });

  it("marks the tail regular", () => {
    expect(parseEventTitle("Event Day - ~Thanksgiving~")).toEqual([
      { text: "Event Day - ", bold: true },
      { text: "Thanksgiving", bold: false },
    ]);
  });

  it("marks the middle regular", () => {
    expect(parseEventTitle("Market ~and~ Fair")).toEqual([
      { text: "Market ", bold: true },
      { text: "and", bold: false },
      { text: " Fair", bold: true },
    ]);
  });

  it("marks the start regular", () => {
    expect(parseEventTitle("~Annual~ Tree Lighting")).toEqual([
      { text: "Annual", bold: false },
      { text: " Tree Lighting", bold: true },
    ]);
  });

  it("handles more than one regular stretch", () => {
    expect(parseEventTitle("~a~B~c~D")).toEqual([
      { text: "a", bold: false },
      { text: "B", bold: true },
      { text: "c", bold: false },
      { text: "D", bold: true },
    ]);
  });

  it("an empty title is no runs at all", () => {
    expect(parseEventTitle("")).toEqual([]);
  });
});

describe("titles that already exist are left alone", () => {
  it("a single stray tilde is punctuation, not markup", () => {
    // The whole safety of this change rests here: nothing in the calendar
    // today was written with markers in mind, and a lone tilde must not
    // start eating the weight of the rest of the title.
    expect(parseEventTitle("Soup ~ Salad Night")).toEqual([
      { text: "Soup ~ Salad Night", bold: true },
    ]);
    expect(hasTitleMarkup("Soup ~ Salad Night")).toBe(false);
  });

  it("a tilde at the very end is punctuation too", () => {
    expect(parseEventTitle("Open Mic ~")).toEqual([
      { text: "Open Mic ~", bold: true },
    ]);
  });

  it("a doubled tilde is one literal tilde and opens nothing", () => {
    expect(parseEventTitle("Approx ~~5pm start")).toEqual([
      { text: "Approx ~5pm start", bold: true },
    ]);
  });

  it("a doubled tilde does not close a run opened before it", () => {
    expect(parseEventTitle("~about ~~5pm~ sharp")).toEqual([
      { text: "about ~5pm", bold: false },
      { text: " sharp", bold: true },
    ]);
  });

  it("an escaped tilde cannot be mistaken for a closing marker", () => {
    // The only tildes after the first one are an escaped pair, so nothing
    // closes and the first tilde is punctuation too. Counting the pair as a
    // closer would open a run that never ends, swallowing the marker and
    // printing the whole title in regular weight.
    expect(parseEventTitle("~approx ~~5pm")).toEqual([
      { text: "~approx ~5pm", bold: true },
    ]);
    expect(plainEventTitle("~approx ~~5pm")).toBe("~approx ~5pm");
  });

  it("every ordinary title is one bold run", () => {
    for (const title of [
      "Farmers Market",
      "4th of July Parade",
      "Council Meeting (rescheduled)",
      "Movie Night: Jaws",
      "Trunk-or-Treat",
      "Mom & Me Yoga",
      "Jazz @ the Plaza",
      "50% Off Day",
    ]) {
      expect(parseEventTitle(title), title).toEqual([
        { text: title, bold: true },
      ]);
    }
  });
});

describe("nothing leaks", () => {
  it("the plain title has no markers in it", () => {
    expect(plainEventTitle("Event Day - ~Thanksgiving~")).toBe(
      "Event Day - Thanksgiving"
    );
  });

  it("a doubled tilde comes back as one real tilde", () => {
    expect(plainEventTitle("Approx ~~5pm")).toBe("Approx ~5pm");
  });

  it("the plain title is unchanged for a title with no markup", () => {
    expect(plainEventTitle("Soup ~ Salad Night")).toBe("Soup ~ Salad Night");
  });

  it("the runs always add back up to the plain title", () => {
    for (const title of [
      "Event Day - ~Thanksgiving~",
      "~a~B~c~D",
      "Soup ~ Salad Night",
      "Approx ~~5pm",
      "~everything~",
      "",
    ]) {
      const joined = parseEventTitle(title)
        .map((run) => run.text)
        .join("");
      expect(joined, title).toBe(plainEventTitle(title));
    }
  });
});

describe("the Regular button", () => {
  /** Marks whatever "|...|" surrounds, and shows the result the same way. */
  const mark = (withCursor: string) => {
    const start = withCursor.indexOf("|");
    const end = withCursor.indexOf("|", start + 1) - 1;
    const name = withCursor.split("|").join("");
    const result = toggleRegular(name, start, end);
    return (
      result.name.slice(0, result.selectionStart) +
      "|" +
      result.name.slice(result.selectionStart, result.selectionEnd) +
      "|" +
      result.name.slice(result.selectionEnd)
    );
  };

  it("marks the highlighted words", () => {
    expect(mark("Event Day - |Thanksgiving|")).toBe(
      "Event Day - ~|Thanksgiving|~"
    );
  });

  it("keeps the words highlighted afterwards", () => {
    const result = toggleRegular("Event Day - Thanksgiving", 12, 24);
    expect(
      result.name.slice(result.selectionStart, result.selectionEnd)
    ).toBe("Thanksgiving");
  });

  it("pressing it again on marked words puts them back", () => {
    const once = toggleRegular("Event Day - Thanksgiving", 12, 24);
    const twice = toggleRegular(
      once.name,
      once.selectionStart,
      once.selectionEnd
    );
    expect(twice.name).toBe("Event Day - Thanksgiving");
    expect(
      twice.name.slice(twice.selectionStart, twice.selectionEnd)
    ).toBe("Thanksgiving");
  });

  it("puts them back even when only part of the marked words is selected", () => {
    // She double-clicks one word of a marked phrase and presses the button.
    const marked = "Market ~and Fair~";
    const start = marked.indexOf("Fair");
    const result = toggleRegular(marked, start, start + 4);
    expect(result.name).toBe("Market and Fair");
  });

  it("does nothing when nothing is highlighted", () => {
    expect(toggleRegular("Farmers Market", 7, 7).name).toBe("Farmers Market");
  });

  it("does nothing when only spaces are highlighted", () => {
    // Otherwise the title gains a pair of markers around a space, with no
    // visible change and no obvious cause.
    expect(toggleRegular("Farmers Market", 7, 8).name).toBe("Farmers Market");
  });

  it("leaves a space outside the markers", () => {
    // A double-click usually takes the trailing space with it. Marking that
    // space would put the marker a word away from where she thinks it is.
    expect(mark("|Annual |Tree Lighting")).toBe("~|Annual|~ Tree Lighting");
  });

  it("copes with a backwards selection", () => {
    // Dragging right-to-left gives the higher offset first.
    expect(toggleRegular("Event Day - Thanksgiving", 24, 12).name).toBe(
      "Event Day - ~Thanksgiving~"
    );
  });

  it("does not nest markers inside markers", () => {
    const marked = toggleRegular("Market and Fair", 0, 15);
    const again = toggleRegular(`${marked.name} Extra`, 0, 21);
    expect(again.name.split("~").length - 1).toBeLessThanOrEqual(2);
  });

  it("the result always parses back to the same words", () => {
    const result = toggleRegular("Event Day - Thanksgiving", 12, 24);
    expect(plainEventTitle(result.name)).toBe("Event Day - Thanksgiving");
  });
});
