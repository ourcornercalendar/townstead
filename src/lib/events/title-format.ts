/**
 * Part of an event's title printed in regular weight instead of bold.
 *
 * WHY. The name prints bold on the calendar square so the eye finds it first
 * in an inch of paper. Joyce asked for part of a title to drop out of that:
 * "Event Day - Thanksgiving", with only "Event Day" bold. Splitting it into
 * two fields would have made every title two boxes, and treating a dash as a
 * marker would have silently restyled years of existing titles the next time
 * the calendar printed. So the marking is explicit and lives in the title
 * itself.
 *
 * THE FORMAT. A stretch wrapped in tildes prints regular:
 *
 *     Event Day - ~Thanksgiving~
 *
 * Joyce never types those. She highlights the words and clicks "Regular" on
 * the event form, and the square preview beside the box shows the result
 * straight away.
 *
 * WHAT HAPPENS TO TITLES THAT ALREADY EXIST. Nothing. A tilde only opens a
 * run when there is another one after it, so a title holding a single stray
 * tilde reads exactly as it always did. A doubled `~~` is a literal tilde and
 * opens nothing, which is the way out for the one title in a thousand that
 * really does contain a pair of them.
 *
 * EVERYWHERE ELSE. Anything that is not drawing the title -- searching,
 * sorting, a CSV, a file name, the alt text on an image, a confirmation
 * dialog -- wants `plainEventTitle`, which gives back the words with no
 * markers in them. A marker leaking into an export is the obvious way for
 * this to go wrong, so prefer that helper over touching `event.name`.
 */

/** One stretch of a title, and whether it prints bold. */
export interface TitleRun {
  text: string;
  bold: boolean;
}

const MARKER = "~";
/** A literal tilde, which opens nothing. */
const ESCAPED = "~~";

/** A run, plus where it sits in the raw title. Used by the editing helpers,
 *  which have to put markers back in the right place. */
interface RawRun extends TitleRun {
  /** Offsets into the RAW title, markers included. */
  from: number;
  to: number;
}

const parseRuns = (name: string): RawRun[] => {
  const runs: RawRun[] = [];
  let buffer = "";
  let bold = true;
  let index = 0;
  let runFrom = 0;

  const flush = (to: number) => {
    if (buffer) runs.push({ text: buffer, bold, from: runFrom, to });
    buffer = "";
  };

  while (index < name.length) {
    const character = name[index];
    if (character === MARKER && name.startsWith(ESCAPED, index)) {
      buffer += MARKER;
      index += 2;
      continue;
    }
    if (character === MARKER) {
      // Only a marker if it closes. An unmatched tilde is somebody's
      // punctuation, and reading it as markup would eat the rest of the
      // title's weight.
      const closes = bold ? findClosingMarker(name, index + 1) !== -1 : true;
      if (!closes) {
        buffer += MARKER;
        index += 1;
        continue;
      }
      flush(index);
      bold = !bold;
      index += 1;
      runFrom = index;
      continue;
    }
    buffer += character;
    index += 1;
  }
  flush(name.length);
  return runs;
};

/**
 * A title split into the stretches that print bold and the ones that do not.
 *
 * Always at least one run for a non-empty title, and the runs always join
 * back up to the plain text in order, so a renderer can map straight over
 * them without worrying about gaps.
 */
export const parseEventTitle = (name: string): TitleRun[] =>
  parseRuns(name).map(({ text, bold }) => ({ text, bold }));

/** The index of the next real (unescaped) marker, or -1. */
const findClosingMarker = (name: string, from: number) => {
  for (let index = from; index < name.length; index += 1) {
    if (name[index] !== MARKER) continue;
    if (name.startsWith(ESCAPED, index)) {
      index += 1; // skip the pair
      continue;
    }
    return index;
  }
  return -1;
};

/**
 * The title as words, with no markers in it.
 *
 * This is what belongs in a search box, a sort key, a spreadsheet cell, a
 * file name, a page title or a confirmation dialog.
 */
export const plainEventTitle = (name: string): string =>
  parseEventTitle(name)
    .map((run) => run.text)
    .join("");

/** Whether any part of this title is marked to print regular. */
export const hasTitleMarkup = (name: string): boolean =>
  parseEventTitle(name).some((run) => !run.bold);

export interface TitleSelection {
  name: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * What the "Regular" button does to the text in the box.
 *
 * Marks the highlighted words to print regular -- or unmarks them, if they
 * are already regular, so the same button puts them back. Returns where the
 * selection should sit afterwards, so the words stay highlighted and she can
 * see what she just changed.
 *
 * Nothing is highlighted, or only whitespace is? Then nothing happens.
 * Silently wrapping an empty selection would leave a stray pair of markers
 * in the title with no visible cause.
 */
export const toggleRegular = (
  name: string,
  selectionStart: number,
  selectionEnd: number
): TitleSelection => {
  const start = Math.max(0, Math.min(selectionStart, selectionEnd));
  const end = Math.min(name.length, Math.max(selectionStart, selectionEnd));
  const unchanged = { name, selectionStart, selectionEnd };
  if (start >= end) return unchanged;

  const before = name.slice(0, start);
  const selected = name.slice(start, end);
  const after = name.slice(end);
  if (!selected.trim()) return unchanged;

  // Whitespace at the edges of a selection is a double-click's doing, not a
  // choice. Marking it would put the markers a space away from the words and
  // read as a mistake on the printed square.
  const leading = selected.length - selected.trimStart().length;
  const trailing = selected.length - selected.trimEnd().length;
  const core = selected.slice(leading, selected.length - trailing);
  const head = before + selected.slice(0, leading);
  const tail = selected.slice(selected.length - trailing) + after;

  // Already regular? Then this is the undo. Judged on the parsed title
  // rather than on the characters, so it is right whether the markers sit
  // inside the selection or around it.
  if (isAllRegular(name, head.length, head.length + core.length)) {
    const cleaned = stripMarkersAround(name, head.length);
    return {
      name: cleaned.name,
      selectionStart: cleaned.start,
      selectionEnd: cleaned.start + core.length,
    };
  }

  // Any markers inside the selection go: the stretch becomes one regular
  // run rather than a weave of them.
  const inner = core.split(MARKER).join("");
  return {
    name: `${head}${MARKER}${inner}${MARKER}${tail}`,
    selectionStart: head.length + MARKER.length,
    selectionEnd: head.length + MARKER.length + inner.length,
  };
};

/** Whether every character in this range of the raw title prints regular. */
const isAllRegular = (name: string, start: number, end: number) => {
  let sawText = false;
  for (const run of parseRuns(name)) {
    if (run.from >= end || run.to <= start) continue;
    sawText = true;
    if (run.bold) return false;
  }
  return sawText;
};

/**
 * Takes the markers off the regular run the selection sits in.
 *
 * She can select the middle of a marked stretch and press the button again,
 * so the run is found by its own boundaries in the raw string and both of
 * its markers come off together.
 */
const stripMarkersAround = (
  name: string,
  start: number
): { name: string; start: number } => {
  const run = parseRuns(name).find(
    (candidate) => !candidate.bold && candidate.from <= start && candidate.to > start
  );
  if (!run) return { name, start };

  const open = run.from - 1;
  const close = run.to;
  if (name[open] !== MARKER || name[close] !== MARKER) return { name, start };

  const stripped =
    name.slice(0, open) + name.slice(open + 1, close) + name.slice(close + 1);
  // Everything after the opening marker shifted one character left.
  return { name: stripped, start: Math.max(0, start - 1) };
};
