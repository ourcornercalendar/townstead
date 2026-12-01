/**
 * Part of an event's title printed in regular weight instead of bold.
 *
 * WHY. The name prints bold on the calendar square so the eye finds it first
 * in an inch of paper. But the house style of Joyce's printed calendar sets
 * the address that follows a name in regular weight:
 *
 *     Elk Grove Chamber Business Mixer -        (bold)
 *     elkgroveca.com                            (regular)
 *
 * TWO WAYS A PART OF A TITLE TURNS REGULAR.
 *
 * 1. AUTOMATICALLY, after " - ". Everything following the first space-dash-
 *    space in a name prints regular, which is the convention almost every
 *    entry in this calendar already follows. The dash itself stays bold, on
 *    the end of the name, exactly as it does on the printed page.
 *
 *    The spaces matter: "Trunk-or-Treat" and "EGUSD Min Day Trad & Mod T"
 *    have no space-dash-space in them and stay bold throughout.
 *
 * 2. BY HAND, wrapped in tildes, for anything that does not follow that
 *    convention:
 *
 *        Event Day - ~Thanksgiving~
 *
 *    Joyce never types those. She highlights the words and clicks "Regular"
 *    on the event form, and the square preview shows the result straight
 *    away. Marking a title by hand turns the automatic rule off for it, so
 *    what she marked is what she gets.
 *
 * A tilde only opens a run when there is another one after it, so a title
 * holding a single stray tilde reads as punctuation. A doubled `~~` is a
 * literal tilde and opens nothing, which is the way out for the one title in
 * a thousand that really does contain a pair of them.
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
 *
 * This is the RENDERING view, and the only one that applies the automatic
 * " - " rule. The editing helpers below work on the explicit markers alone,
 * because they have to put characters back in the right place in the box
 * Joyce is typing into -- a run the renderer invented has no markers to move.
 */
export const parseEventTitle = (name: string): TitleRun[] => {
  const explicit = parseRuns(name).map(({ text, bold }) => ({ text, bold }));
  if (explicit.some((run) => !run.bold)) return explicit;
  // Nothing marked by hand, so fall back to the convention. The runs are
  // joined first, which resolves any `~~` escapes.
  return splitOnDash(explicit.map((run) => run.text).join(""));
};

/** Space, dash, space. An en or em dash counts; a hyphen inside a word does
 *  not, which is what keeps "Trunk-or-Treat" bold. */
const DASH = /\s[-\u2013\u2014]\s/;

/**
 * "Name - address" split into a bold name and a regular address.
 *
 * The dash stays with the BOLD part, which is how the printed calendar sets
 * it: the line ends "Business Mixer -" and the address begins the next one.
 */
const splitOnDash = (text: string): TitleRun[] => {
  if (!text) return [];
  const match = DASH.exec(text);
  if (!match || match.index === 0) return [{ text, bold: true }];

  const dashEnd = match.index + match[0].length;
  const name = text.slice(0, match.index);
  const dash = match[0].trim();
  const tail = text.slice(dashEnd);
  if (!tail.trim()) return [{ text, bold: true }];

  // A NON-BREAKING space before the dash, so the line breaks after it and
  // not before. The printed calendar reads
  //
  //     Elk Grove Chamber Business Mixer -
  //     elkgroveca.com
  //
  // and without this the dash goes down to the second line with the
  // address, which looks like a stray mark at the start of a line.
  //
  // It is presentational only: `plainEventTitle` is built from the stored
  // text, not from these runs, so no non-breaking space reaches a search
  // box, a sort key or a spreadsheet.
  return [
    { text: `${name}\u00a0${dash} `, bold: true },
    { text: tail, bold: false },
  ];
};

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
  parseRuns(name)
    .map((run) => run.text)
    .join("");

/**
 * Whether somebody marked part of this title by hand.
 *
 * Deliberately NOT true for a title that merely follows the " - "
 * convention: the form uses this to say "you have set part of this name to
 * print regular", and saying that about every name in the calendar would be
 * noise.
 */
export const hasTitleMarkup = (name: string): boolean =>
  parseRuns(name).some((run) => !run.bold);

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
