import type { Doc, Id } from "../../../convex/_generated/dataModel";
import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
  renderToBuffer,
  Font,
} from "@react-pdf/renderer";
import {
  bySlot,
  inPrintOrder,
  fitToSquare,
  lineBudgetForCell,
  EVENT_TITLE_PT,
  EVENT_DESCRIPTION_PT,
  EVENT_LEADING,
  DAY_NUMBER_CLEARANCE,
  DAY_NUMBER_PT,
  DAY_NUMBER_TOP,
} from "@/lib/events/print-priority";
// The month is laid out by a function the on-screen preview also calls, so
// "preview" genuinely means "what will print" rather than a second opinion.
import {
  buildPrintMonth,
  type CalendarDayCell,
  type PrintedEvent,
} from "@/lib/events/print-month";
import { parseEventTitle } from "@/lib/events/title-format";
import React from "react";

Font.registerHyphenationCallback((word) => [word]);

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

const DAY_HEADERS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const PALETTE = {
  border: "#d6d3cd",
  monthHeaderBg: "#c8e6dc",
  dayHeaderBg: "#e9e2c0",
  ink: "#1a1a1a",
  mutedInk: "#4a4a4a",
  // School district dates. A red that still reads as red on newsprint and in
  // one-colour photocopies, rather than a bright screen red that prints muddy.
  scusd: "#c0140f",
};

/**
 * One column of the week, as a share of the grid's width.
 *
 * Carried to ten places so that seven of them come to 100% and the grid's
 * right edge lands on the page frame rather than a hair inside it.
 */
const COLUMN_WIDTH = "14.2857142857%";

const styles = StyleSheet.create({
  page: {
    padding: 0,
    fontFamily: "Helvetica",
    color: PALETTE.ink,
    fontSize: 10,
  },
  monthHeader: {
    backgroundColor: PALETTE.monthHeaderBg,
    paddingVertical: 7,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  editionInfo: {
    position: "absolute",
    left: 14,
    top: 9,
    fontSize: 9,
    fontStyle: "italic",
    color: PALETTE.mutedInk,
    // A width, because this sits absolutely positioned in a header whose
    // centred month title leaves it almost none. Without one it was
    // squeezed to about three characters wide, so "2027 Elk Grove" wrapped
    // onto three lines that were then drawn on top of each other — it read
    // as "2027 / Elk" with "Grove" hidden underneath.
    width: 190,
    maxLines: 1,
    textOverflow: "ellipsis",
  },
  monthTitle: {
    fontSize: 14,
    fontWeight: "bold",
    letterSpacing: 0.4,
  },
  grid: {
    flexGrow: 1,
    flexDirection: "column",
  },
  dayHeaderRow: {
    flexDirection: "row",
    backgroundColor: PALETTE.dayHeaderBg,
    borderTopWidth: 0.5,
    borderTopColor: PALETTE.border,
  },
  dayHeaderCell: {
    // The same seventh as the squares below, so the headings sit over their
    // own columns.
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: COLUMN_WIDTH,
    paddingVertical: 4,
    textAlign: "center",
    fontSize: 9,
    fontWeight: "bold",
    borderRightWidth: 0.5,
    borderRightColor: PALETTE.border,
  },
  dayHeaderCellLast: {
    borderRightWidth: 0,
  },
  // EVERY WEEK ROW THE SAME HEIGHT.
  //
  // `flexBasis: 0` is what forces that: it tells the layout to divide the
  // page evenly between the rows and ignore how much is in each one.
  // Without it (the default, "auto") a row grew to fit its busiest day, so
  // a month with one crowded Saturday printed with rows of three different
  // heights and a grid that does not line up.
  //
  // This calendar is sent to a designer and printed on paper, where the
  // squares have to be squares. A day holding more than fits is clipped at
  // its own border — see dayCell — rather than pushing the weeks below it
  // out of true.
  weekRow: {
    flexDirection: "row",
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    borderTopWidth: 0.5,
    borderTopColor: PALETTE.border,
  },
  dayCell: {
    // A SEVENTH OF THE WEEK, measured to the outside of the square.
    //
    // Not `flex: 1`. `flex: 1` sizes the *content* box and then adds padding
    // and border outside it, so a square with padding comes out 8pt wider
    // than one without -- which is exactly how the two stacked columns ended
    // up 107.5pt wide in a row of 115.5pt ones. A percentage basis is
    // measured to the outside of the square, so a column is a seventh of the
    // week whatever padding is inside it. Both this and `stackedCell` must
    // use the same figure; the test in six-row-months.test.ts pins it.
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: COLUMN_WIDTH,
    borderRightWidth: 0.5,
    borderRightColor: PALETTE.border,
    padding: 4,
    position: "relative",
    // Now that a row cannot stretch, this is what stops an over-full day
    // printing across the week beneath it. Clipped at the border is a
    // problem the designer can see; printed over next Tuesday is not.
    overflow: "hidden",
  },
  dayCellLast: {
    borderRightWidth: 0,
  },
  // A square inside a stacked cell: the stack draws the outer borders.
  dayCellBare: {
    borderRightWidth: 0,
    // A bare square sits inside a HALF of a stacked cell, which lays its
    // children out in a column -- so the basis it inherits from dayCell
    // would set its HEIGHT, not its width, and pin it to a fourteenth of
    // the half. It fills its half instead: the stacked cell is already a
    // seventh of the week wide.
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    width: "100%",
  },
  // The column of the last row that carries two dates.
  stackedCell: {
    // The same seventh as a plain square, by the same measurement. See
    // dayCell above for why this is not `flex: 1`.
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: COLUMN_WIDTH,
    borderRightWidth: 0.5,
    borderRightColor: PALETTE.border,
    flexDirection: "column",
    padding: 0,
  },
  stackedHalf: {
    flex: 1,
    flexDirection: "column",
    overflow: "hidden",
  },
  stackedHalfTop: {
    borderBottomWidth: 0.5,
    borderBottomColor: PALETTE.border,
  },
  dayNumber: {
    position: "absolute",
    top: DAY_NUMBER_TOP,
    right: 5,
    fontSize: DAY_NUMBER_PT,
    fontWeight: "bold",
  },
  // The three bands a square is divided into. Each takes an equal share of the
  // height, so "middle" is genuinely the middle of the square rather than
  // "after whatever happens to be above it".
  //
  // The top band is pushed down to clear the day number, which is drawn in the
  // corner over the top of everything.
  // A slot GROWS to share out spare height — that is what holds an event at
  // position 5 down on the floor — but it has to START from the size of the
  // text inside it.
  //
  // `flex: 1` is shorthand for `flexGrow:1, flexShrink:1, flexBasis:0%`, and
  // that last part is what smeared Joyce's downloaded calendar: a basis of 0
  // tells the layout to IGNORE the text when sharing out the height. Four
  // events in one square were each handed an equal 18pt while needing about
  // 55, so every one of them printed across the next three.
  //
  // "auto" starts from what the text actually needs, and flexGrow shares out
  // only what is left over.
  slotFirst: {
    flexGrow: 1,
    // Never squeezed below its own text. With the week rows now a fixed
    // height this matters: a shrunk slot does not clip, it lets its text
    // spill over whatever is underneath. The clipping happens at the cell
    // border instead, which is where it belongs.
    flexShrink: 0,
    flexBasis: "auto",
    justifyContent: "flex-start",
    // Clear of the day number in the corner. The figure comes from the
    // number's own size (see printPriority) rather than being chosen, and
    // the line budget is worked out from the same one, so the space the
    // events are given and the space they are assumed to have cannot
    // disagree.
    paddingTop: DAY_NUMBER_CLEARANCE,
  },
  slotMiddle: {
    flexGrow: 1,
    // Never squeezed below its own text. With the week rows now a fixed
    // height this matters: a shrunk slot does not clip, it lets its text
    // spill over whatever is underneath. The clipping happens at the cell
    // border instead, which is where it belongs.
    flexShrink: 0,
    flexBasis: "auto",
    justifyContent: "center",
  },
  slotLast: {
    flexGrow: 1,
    // Never squeezed below its own text. With the week rows now a fixed
    // height this matters: a shrunk slot does not clip, it lets its text
    // spill over whatever is underneath. The clipping happens at the cell
    // border instead, which is where it belongs.
    flexShrink: 0,
    flexBasis: "auto",
    justifyContent: "flex-end",
  },
  eventsList: {
    flexGrow: 1,
    flexDirection: "column",
    paddingRight: 2,
  },
  eventItem: {
    marginBottom: 1.5,
  },
  moreNote: {
    fontSize: EVENT_DESCRIPTION_PT,
    fontStyle: "italic",
    color: PALETTE.mutedInk,
  },
  eventTitle: {
    // The size and leading live in printPriority, beside the arithmetic
    // that works out how many lines a square holds -- change them there and
    // the budget follows, rather than the two drifting apart.
    fontSize: EVENT_TITLE_PT,
    fontWeight: "bold",
    lineHeight: EVENT_LEADING,
  },
  eventTitleRegular: {
    // The part of a title marked to print in regular weight. Same size and
    // leading as the title around it -- only the weight changes, or the line
    // would step up and down mid-phrase.
    fontSize: EVENT_TITLE_PT,
    lineHeight: EVENT_LEADING,
    fontWeight: "normal",
  },
  eventDescription: {
    fontSize: EVENT_DESCRIPTION_PT,
    lineHeight: EVENT_LEADING,
    // Explicit, because this renders nested inside the name's Text (see
    // EventLines) and would otherwise inherit its bold. The name is bold
    // so the eye finds it first in an inch-wide square.
    fontWeight: "normal",
  },
  scusdInk: {
    color: PALETTE.scusd,
  },
});

/**
 * How one slot divides the square.
 *
 * Each slot takes an equal share of the height; the first hugs the top, the
 * last hugs the floor and the rest sit in the middle of their share. With
 * five slots that puts positions 1, 3 and 5 exactly where the old TOP,
 * MIDDLE and BOTTOM bands put their events, which is why switching to
 * numbers changed nothing on paper until somebody used it.
 */
function slotStyle(index: number, total: number): PdfStyle {
  if (index === 0) return styles.slotFirst;
  if (index === total - 1) return styles.slotLast;
  return styles.slotMiddle;
}

/**
 * One event as it appears on a printed square.
 *
 * The name is set in bold and the description follows in regular, because
 * Joyce's designer is laying out a square about an inch across and the reader
 * needs to find the name first. The time is not here at all: it was cluttering
 * squares that have room for two lines, and where it matters it is on the
 * website.
 */

/** What react-pdf accepts as a style, without naming its internal types. */
type PdfStyle = NonNullable<React.ComponentProps<typeof View>["style"]>;

/** One event: name in bold, description beneath it in regular. */
function EventLines({
  event,
  titleStyle,
  titleRegularStyle,
  descriptionStyle,
  itemStyle,
  maxLines,
}: {
  event: PrintedEvent;
  titleStyle: PdfStyle;
  /** The same style with the weight dropped, for a marked part of a title. */
  titleRegularStyle: PdfStyle;
  descriptionStyle: PdfStyle;
  itemStyle: PdfStyle;
  /**
   * How many lines this event may use. The square is a fixed size, so the
   * budget has to be enforced here rather than hoped for — without a cap
   * the layout engine squeezes the lines together and they print over each
   * other instead of being cut.
   */
  maxLines?: number;
}) {
  const ink = event.scusd ? styles.scusdInk : {};
  return (
    <View style={itemStyle}>
      {/* The description is nested INSIDE the name's Text, not a sibling
          beside it, and that is deliberate.

          A <Text> that wraps reports a ONE-LINE height to the layout when
          the space around it is tight — which it now always is, because a
          week row is a fixed height. A sibling placed under it is therefore
          positioned under the FIRST line of the name, and the rest of the
          name prints straight through the description. One flow lays out
          correctly, because the wrapping all happens inside a single
          text node. */}
      <Text
        style={[titleStyle, ink, maxLines ? { maxLines, textOverflow: "ellipsis" } : {}]}
      >
        {/* The title is runs, not a string: a stretch of it can be marked to
            print in regular weight ("Event Day - ~Thanksgiving~"). Nested
            Texts for the same reason the description is nested -- one flow,
            so the wrapping is laid out once. A title with nothing marked is
            a single bold run and draws exactly as it always did. */}
        {parseEventTitle(event.name).map((run, index) =>
          run.bold ? (
            run.text
          ) : (
            // `ink` again, though a nested Text inherits its parent's
            // colour: it costs nothing and it means a school date stays red
            // even if these runs are ever un-nested.
            <Text key={index} style={[titleRegularStyle, ink]}>
              {run.text}
            </Text>
          )
        )}
        {event.description ? (
          <Text style={[descriptionStyle, ink]}>{"\n" + event.description}</Text>
        ) : null}
      </Text>
    </View>
  );
}

function DayCell({
  cell,
  isLast,
  lineBudget,
  bare = false,
}: {
  cell: CalendarDayCell;
  isLast: boolean;
  /** How many lines this square holds. A stacked half holds far fewer. */
  lineBudget: number;
  /** Inside a stacked cell: the surrounding box draws the borders. */
  bare?: boolean;
}) {
  // What will fit, before anything is positioned. The square cannot grow —
  // it is a printed grid — so a day with more on it than fits loses its
  // descriptions first and then its last events, rather than the layout
  // cramming everything in on top of itself.
  const { shown, hidden, linesEach } = fitToSquare(
    inPrintOrder(cell.events),
    lineBudget
  );
  // One slot per position, slot 1 at the top. Five of them normally; more if
  // something on this day is numbered past five.
  const slots = bySlot(shown);

  return (
    <View
      style={[
        styles.dayCell,
        isLast ? styles.dayCellLast : {},
        bare ? styles.dayCellBare : {},
      ]}
    >
      {cell.day !== null && (
        <>
          <Text style={styles.dayNumber}>{cell.day}</Text>
          {/* EVERY slot is drawn, empty ones included. That is what holds an
              event at position 5 down at the floor instead of letting it
              float up under the one above — the pinning Joyce asked to keep
              when the three bands became numbers. Delete the empty ones and
              the square quietly turns into a plain list. */}
          <View style={styles.eventsList}>
            {slots.map((inSlot, slotIndex) => (
              <View
                key={slotIndex}
                style={slotStyle(slotIndex, slots.length)}
              >
                {inSlot.map((event, idx) => (
                  <EventLines
                    key={idx}
                    event={event}
                    itemStyle={styles.eventItem}
                    titleStyle={styles.eventTitle}
                    titleRegularStyle={styles.eventTitleRegular}
                    descriptionStyle={styles.eventDescription}
                    maxLines={linesEach}
                  />
                ))}
              </View>
            ))}
          </View>
          {hidden > 0 && (
            /* Said out loud rather than silently cut. Whoever is laying out
               the printed calendar needs to know a day was trimmed; finding
               out from the finished article is too late. */
            <Text style={styles.moreNote}>+{hidden} more</Text>
          )}
        </>
      )}
    </View>
  );
}


/**
 * Two dates stacked in one square, each in half of it.
 *
 * Used only for the columns of the last row that carry a sixth-week date:
 * the 23rd with the 30th beneath it, the 24th with the 31st. Every other
 * column of that row is an ordinary full-height DayCell.
 *
 * Each half is a square in its own right -- its own day number in the
 * corner, its own slots, its own "+N more" when it is trimmed. The old
 * version of this dropped everything past the third event with no marker
 * at all.
 */
function StackedDayCell({
  top,
  bottom,
  isLast,
}: {
  top: CalendarDayCell;
  bottom: CalendarDayCell;
  isLast: boolean;
}) {
  return (
    <View style={[styles.stackedCell, isLast ? styles.dayCellLast : {}]}>
      <View style={[styles.stackedHalf, styles.stackedHalfTop]}>
        <DayCell
          cell={top}
          isLast
          lineBudget={lineBudgetForCell(true)}
          bare
        />
      </View>
      <View style={styles.stackedHalf}>
        <DayCell
          cell={bottom}
          isLast
          lineBudget={lineBudgetForCell(true)}
          bare
        />
      </View>
    </View>
  );
}

function MonthPage({
  year,
  monthIndex,
  editionLabel,
  events,
}: {
  year: number;
  monthIndex: number;
  editionLabel: string;
  events: Doc<"events">[];
}) {
  const { cells, needsSixRows } = buildPrintMonth(year, monthIndex, events);
  // ALWAYS FIVE ROWS, on every page of the calendar.
  //
  // A month running into a sixth week does not get a sixth row. Its two or
  // three leftover days are stacked inside the LAST row, in their own
  // columns only -- so in August 2026 the 30th sits under the 23rd and the
  // 31st under the 24th, while the 25th to the 29th are full boxes beside
  // them. That is what Joyce's printed calendar does; see isStackedDay.
  const rows: CalendarDayCell[][] = Array.from({ length: 5 }, (_, r) =>
    cells.slice(r * 7, r * 7 + 7)
  );
  // The seven cells of the sixth week, which are stacked under the fifth.
  const overflow = needsSixRows
    ? cells.slice(35, 42)
    : (Array.from({ length: 7 }, () => ({
        day: null,
        events: [],
      })) as CalendarDayCell[]);

  return (
    <Page size="LETTER" orientation="landscape" style={styles.page}>
      <View style={styles.monthHeader}>
        <Text style={styles.editionInfo}>
          {year} {editionLabel}
        </Text>
        <Text style={styles.monthTitle}>
          {MONTH_NAMES[monthIndex]} {year}
        </Text>
      </View>
      <View style={styles.grid}>
        <View style={styles.dayHeaderRow}>
          {DAY_HEADERS.map((d, idx) => (
            <Text
              key={d}
              style={[
                styles.dayHeaderCell,
                idx === 6 ? styles.dayHeaderCellLast : {},
              ]}
            >
              {d}
            </Text>
          ))}
        </View>
        {rows.map((row, rIdx) => (
          <View key={rIdx} style={styles.weekRow}>
            {row.map((cell, cIdx) => {
              const below = rIdx === 4 ? overflow[cIdx] : undefined;
              // Split only where there really is a second date. A column
              // with nothing beneath it is ONE full-height box -- drawing
              // it as a half cell with an empty half below is the fault
              // Joyce saw as the fifth week's events "floating".
              return below && below.day !== null ? (
                <StackedDayCell
                  key={cIdx}
                  top={cell}
                  bottom={below}
                  isLast={cIdx === 6}
                />
              ) : (
                <DayCell
                  key={cIdx}
                  cell={cell}
                  isLast={cIdx === 6}
                  lineBudget={lineBudgetForCell(false)}
                />
              );
            })}
          </View>
        ))}
      </View>
    </Page>
  );
}

export type CalendarPdfInput = {
  year: number;
  events: Doc<"events">[];
  editionLabel?: string;
  calendarEditionId?: Id<"calendarEditions"> | null;
};

export async function generateCalendarPdf(
  input: CalendarPdfInput
): Promise<Buffer> {
  const editionLabel = input.editionLabel ?? "Community Calendar";
  const events = input.calendarEditionId
    ? input.events.filter((e) =>
        (e.calendarEditionIds ?? []).includes(input.calendarEditionId!)
      )
    : input.events;

  const doc = (
    <Document
      title={`${editionLabel} ${input.year}`}
      author="Townstead"
      creator="Townstead"
      producer="Townstead"
    >
      {MONTH_NAMES.map((_, monthIndex) => (
        <MonthPage
          key={monthIndex}
          year={input.year}
          monthIndex={monthIndex}
          editionLabel={editionLabel}
          events={events}
        />
      ))}
    </Document>
  );

  return renderToBuffer(doc);
}
