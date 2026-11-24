import { parseEventTitle } from "@/lib/events/title-format";

/**
 * An event's name, with any part of it that is marked printing in regular
 * weight instead of bold.
 *
 * Use this wherever a title is DISPLAYED. Anywhere a title is needed as a
 * plain string instead -- a search box, a sort key, an alt attribute, a
 * tooltip, a page title, a spreadsheet cell, a confirmation dialog -- use
 * `plainEventTitle` from lib/events/title-format, or the markers will show.
 *
 * This only ever removes weight: the surrounding element decides how bold
 * the title is in the first place, and a marked stretch steps down from it.
 * That way one component serves the calendar square, the events list and the
 * event page without knowing what any of them look like.
 */
export function EventTitle({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const runs = parseEventTitle(name);
  // Nothing marked is the overwhelmingly common case, and it should render
  // exactly the text node it used to -- no wrapper, nothing for a layout to
  // trip over.
  //
  // The run's own text, NOT `name`: an escaped tilde is two characters in
  // the stored name and one on screen, so returning the raw string here
  // showed "Doors ~~6pm". A test caught that.
  if (runs.length <= 1 && (runs[0]?.bold ?? true)) {
    return <>{runs[0]?.text ?? ""}</>;
  }
  return (
    <span className={className}>
      {runs.map((run, index) =>
        run.bold ? (
          <span key={index}>{run.text}</span>
        ) : (
          <span key={index} className="font-normal">
            {run.text}
          </span>
        )
      )}
    </span>
  );
}
