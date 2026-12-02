/**
 * Where an event sits inside its square on the printed calendar.
 *
 * WHAT CHANGED. This used to be three named bands — TOP, MIDDLE, BOTTOM —
 * which meant a day could hold three ranked events and no more. Joyce asked
 * for numbered positions instead: 1 prints at the top, 2 under it, and so on
 * down to the floor of the square.
 *
 * IT IS A NUMBER, NOT A LIST OF FIVE. Five is what a square comfortably holds
 * and what the buttons offer, but a busy day can go past it: set something to
 * 7 and that square simply divides into seven slots. A fixed list would have
 * meant telling her "no" on exactly the days that need the most arranging.
 *
 * THE POSITIONS ARE PINNED, not merely ordered. Joyce chose this deliberately:
 * position 5 means the bottom of the square, and an event at 5 stays at the
 * bottom even when nothing is above it. That is how the three bands behaved
 * and it is what makes a printed month look like a grid rather than a list.
 *
 * The old values still read correctly, so nothing has to be migrated before
 * this ships and the next calendar prints exactly as the last one did:
 *
 *     TOP → 1        (the top of the square)
 *     MIDDLE → 3     (the middle of five slots)
 *     BOTTOM → 5     (the floor)
 *
 * Five evenly-spaced slots put 1, 3 and 5 in the same places the three bands
 * put TOP, MIDDLE and BOTTOM. The change is invisible on paper until somebody
 * uses it.
 */

/** The smallest position. Below this is not a position. */
export const MIN_PRIORITY = 1;

/**
 * How many slots a square is divided into before anyone asks for more.
 *
 * Five because that is what Joyce asked for and about what an inch of paper
 * holds. A day whose highest position is larger gets that many instead.
 */
export const BASE_SLOTS = 5;

/**
 * A ceiling, so a typo cannot slice a square into four hundred invisible
 * strips. High enough that nobody filing real events will meet it.
 */
export const MAX_PRIORITY = 20;

/** The positions offered as buttons. Anything beyond is typed in. */
export const QUICK_PRIORITIES = [1, 2, 3, 4, 5] as const;

/** What the old three-band values mean as numbers. */
const LEGACY: Record<string, number> = { TOP: 1, MIDDLE: 3, BOTTOM: 5 };

/**
 * The default for an event that has never been given one.
 *
 * 1, not 3, and that matters: an event with no placement already printed at
 * the top, because TOP was what the form filled in and what the printed grid
 * assumed. Defaulting to the middle would have quietly rearranged every
 * event in the calendar the day this shipped.
 */
export const DEFAULT_PRIORITY = 1;

/** A number that is actually usable as a position, or null. */
export function cleanPriority(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < MIN_PRIORITY || rounded > MAX_PRIORITY) return null;
  return rounded;
}

/** Force a number into range, for a field someone is typing into. */
export function clampPriority(value: unknown): number {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_PRIORITY;
  return Math.min(MAX_PRIORITY, Math.max(MIN_PRIORITY, Math.round(n)));
}

/**
 * The position of one event: its own number, else its old band, else the top.
 */
export function priorityOf(event: {
  printPriority?: number | null;
  printPlacement?: string | null;
}): number {
  const own = cleanPriority(event?.printPriority);
  if (own !== null) return own;
  const legacy = event?.printPlacement;
  if (typeof legacy === "string" && legacy in LEGACY) return LEGACY[legacy];
  return DEFAULT_PRIORITY;
}

/**
 * How many slots one square is divided into.
 *
 * Five normally; more when something on that day asks for more. Worked out
 * per day rather than for the whole month, so one crowded Saturday does not
 * shrink the type on every other square of the page.
 */
export function slotsForDay(priorities: readonly number[]): number {
  let highest = BASE_SLOTS;
  for (const p of priorities) if (p > highest) highest = p;
  return Math.min(MAX_PRIORITY, highest);
}

/**
 * Events in printing order: by position, and within a position in the order
 * they were added — which is what two events sharing a number did before and
 * still do.
 *
 * A stable sort, so "the order they were added" is a promise and not an
 * accident of the sort algorithm. Array.prototype.sort is specified stable in
 * modern JavaScript, but the index tiebreak says so out loud and survives
 * anyone reaching for a different sort later.
 */
export function inPrintOrder<T extends { priority: number }>(
  events: readonly T[]
): T[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) =>
      a.event.priority !== b.event.priority
        ? a.event.priority - b.event.priority
        : a.index - b.index
    )
    .map((x) => x.event);
}

/**
 * The events of one day grouped into their slots, slot 1 first.
 *
 * Every slot is returned, empty ones included. That is the whole point of
 * pinning: the empty slots are what hold an event at position 5 down at the
 * floor instead of letting it float up under the one above.
 */
export function bySlot<T extends { priority: number }>(
  events: readonly T[]
): T[][] {
  const slots = slotsForDay(events.map((e) => e.priority));
  const out: T[][] = Array.from({ length: slots }, () => []);
  for (const event of inPrintOrder(events)) {
    // Anything past the last slot joins it rather than disappearing. Nothing
    // is ever dropped off the printed calendar.
    const index = Math.min(slots, Math.max(MIN_PRIORITY, event.priority)) - 1;
    out[index].push(event);
  }
  return out;
}

/**
 * The page geometry the squares are worked out from.
 *
 * Measured off a rendered page rather than guessed: the grid is 564.25pt of
 * letter-landscape page below the headers, a square takes 13pt of clearance
 * for the day number in its corner and 8pt of padding. If the page geometry
 * ever changes, re-measure rather than nudging these.
 */
export const GRID_HEIGHT = 564.25;
const SQUARE_PADDING = 8;

/**
 * The day number in the corner, and the room the events have to leave it.
 *
 * DERIVED, not chosen. It used to be a flat 13pt, which was a point and a
 * half short of the 11pt number's own glyph box -- and at 8pt type nobody
 * noticed, because a title wrapped before its first line reached the
 * corner. At 7pt more characters fit on that line, it reached across, and
 * the two boxes touched. Working the clearance out from the number's size
 * means it cannot fall behind it again.
 */
export const DAY_NUMBER_PT = 11;
export const DAY_NUMBER_TOP = 3;
export const DAY_NUMBER_CLEARANCE = Math.ceil(
  DAY_NUMBER_TOP + DAY_NUMBER_PT * 1.4
);

/**
 * The type the squares are set in.
 *
 * These live here, beside the arithmetic that depends on them, rather than
 * in the stylesheet -- a square's line budget is worked out FROM the type
 * size, so the two must not be allowed to drift apart. The PDF styles and
 * the on-screen previews all read them from here.
 *
 * Joyce asked for them smaller so longer names fit. An event called "Elk
 * Grove Chamber Coffee & Commerce - elkgroveca.com" was taking three lines
 * of an eight-line square at the original 8pt and still being cut off. It
 * went to 7pt, then to 6pt, and back up to 6.5pt once a page had been
 * rendered and looked at. The description stayed at 5.5pt, so the address
 * after the dash is still set a little under the name it belongs to.
 *
 * THIS IS ABOUT THE FLOOR. 6pt Helvetica is small but holds up in print;
 * much below it the calendar stops being readable on a wall at arm's
 * length, which is what it is for. If it is ever asked to go smaller again,
 * print a page and look at it on paper before agreeing.
 *
 * The title size is also the LINE HEIGHT for everything in a square, so
 * raising it lowers what a square holds: ten lines at 6pt, nine at 6.5pt.
 * Nothing needs changing for that -- the budget below is worked out from
 * this number, and the PDF, both previews and the crowding warning all read
 * it from here.
 */
export const EVENT_TITLE_PT = 6.5;
export const EVENT_DESCRIPTION_PT = 5.5;

/**
 * 1.4, not 1.2. Helvetica's glyph box measures about 1.38 of the font size,
 * so tighter leading draws each line into the one above it and the words
 * look bruised.
 */
export const EVENT_LEADING = 1.4;

const LINE_HEIGHT = EVENT_TITLE_PT * EVENT_LEADING;

/** How many lines of event text a square of this height holds. */
function lineBudgetFor(squareHeight: number): number {
  return Math.max(
    1,
    Math.floor(
      (squareHeight - DAY_NUMBER_CLEARANCE - SQUARE_PADDING) / LINE_HEIGHT
    )
  );
}

/**
 * How much an ordinary printed square holds -- the five-row case.
 *
 * At 7pt type that is nine lines; it was eight when the type was 8pt.
 */
export const SQUARE_LINE_BUDGET = lineBudgetFor(GRID_HEIGHT / 5);

/**
 * THE LAST ROW OF A SIX-WEEK MONTH.
 *
 * The grid is ALWAYS five rows of equal height, on every page of the
 * calendar. A month whose days run into a sixth week does not get a sixth
 * row: the two or three days left over are stacked INSIDE the last row, in
 * their own columns only.
 *
 * August 2026 on Joyce's printed calendar:
 *
 *     Sun    Mon    Tue  Wed  Thu  Fri  Sat
 *     +----+ +----+ +--+ +--+ +--+ +--+ +--+
 *     | 23 | | 24 | |25| |26| |27| |28| |29|   <- 25-29 are FULL boxes
 *     +----+ +----+ |  | |  | |  | |  | |  |
 *     | 30 | | 31 | |  | |  | |  | |  | |  |
 *     +----+ +----+ +--+ +--+ +--+ +--+ +--+
 *
 * Only the columns that actually hold a second date are split. A column
 * with nothing in the sixth week is one full-height box.
 *
 * MEASURED, not inferred. Saturday column of her August page, which avoids
 * the fold down the middle: day numbers 1, 8, 15, 22, 29 at y = 1022, 1213,
 * 1405, 1606, 1819 -- rows of 191, 192, 201, 213 (the slight growth is
 * perspective). Five rows, all the same height.
 *
 * WHAT WENT WRONG BEFORE. This was the original design, and it had one
 * fault: a column with no sixth-week date was still drawn as a half cell
 * with an empty half beneath it. So the 25th to the 29th sat in the top
 * half of their boxes with a gap underneath, which is what Joyce reported
 * as the fifth week "breaking apart" and its events "floating". Three
 * attempts at re-laying-out the whole grid followed, all of them wrong,
 * because the actual fault was one empty half-cell.
 */

/** Whether a given day is drawn in a half-height cell. */
export function isStackedDay(
  firstDayOfWeek: number,
  daysInMonth: number,
  dayOfMonth: number
): boolean {
  const lastIndex = firstDayOfWeek + daysInMonth - 1;
  if (lastIndex < 35) return false; // five weeks: nothing is stacked
  const index = firstDayOfWeek + dayOfMonth - 1;
  const week = Math.floor(index / 7);
  if (week === 5) return true; // the overflow days themselves
  // A fifth-week day is halved only if the column beneath it is occupied.
  return week === 4 && index + 7 <= lastIndex;
}

/** What one square holds: a full-height cell, or one half of a split one. */
export function lineBudgetForCell(stacked: boolean): number {
  const row = GRID_HEIGHT / 5;
  return lineBudgetFor(stacked ? row / 2 : row);
}

/**
 * How many lines each event on a day may use.
 *
 * The budget is shared out evenly, which gives descriptions room on a quiet
 * day and drops them on a busy one without anybody having to decide:
 *
 *   1 event   → 8 lines  (name and a full description)
 *   2 events  → 4 each
 *   3-4       → 2 each   (name, and a line of description if it fits)
 *   5-8       → 1 each   (names only)
 *
 * The name always comes first inside that allowance, so what gets dropped
 * is the description — which is the right thing to lose. An allowance is
 * never less than one line: an event that cannot show its name may as well
 * not be on the calendar.
 */
export function linesPerEvent(
  count: number,
  budget: number = SQUARE_LINE_BUDGET
): number {
  if (count <= 0) return budget;
  return Math.max(1, Math.floor(budget / count));
}

/**
 * What actually prints in one square, and how many events did not fit.
 *
 * Past eight events even one line each is too many, so the last line is
 * given over to saying how many were left off. A designer laying out a
 * printed calendar needs to know that a day was trimmed; finding out from
 * the finished calendar is too late.
 */
export function fitToSquare<T>(
  events: readonly T[],
  budget: number = SQUARE_LINE_BUDGET
): {
  shown: T[];
  hidden: number;
  linesEach: number;
} {
  if (events.length <= budget) {
    return {
      shown: [...events],
      hidden: 0,
      linesEach: linesPerEvent(events.length, budget),
    };
  }
  // One line kept back for the "+N more" marker.
  const room = budget - 1;
  return {
    shown: events.slice(0, room),
    hidden: events.length - room,
    linesEach: 1,
  };
}
