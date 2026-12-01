import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { Doc } from "../../../../convex/_generated/dataModel";

/**
 * The granular repeat options on the admin event form.
 *
 * Joyce asked to be able to say exactly how often an event repeats: every
 * Monday, every other day, every chosen weekday, stop after so many times,
 * and skip a date. The engine that works out the dates is tested on its own
 * in src/lib/events; this is about the form -- whether what she picks is
 * what reaches the server.
 *
 * THE FAILURE THAT WOULD MATTER: switching a repeating event back to a
 * single day, or off a weekday pattern, and having the old repeat details
 * stay behind on the record. The form would say the event happens once and
 * the calendar would go on printing it every week. Convex leaves a field
 * alone when the argument is undefined, so the form has to send an explicit
 * null -- and the last block below is entirely about that.
 */

const { createMock, updateMock, otherMock, listedEvents } = vi.hoisted(() => ({
  createMock: vi.fn(),
  updateMock: vi.fn(),
  otherMock: vi.fn(),
  listedEvents: { current: [] as unknown[] },
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useMutation: (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      if (name.endsWith(":create")) return createMock;
      if (name.endsWith(":update")) return updateMock;
      return otherMock;
    },
    // The events already on the calendar, which the crowding warning reads.
    // Keyed off the function name rather than call order, so adding a query
    // above this one cannot silently feed the wrong data in.
    useQuery: (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      if (name === "events/queries:list") return listedEvents.current;
      return [];
    },
  };
});

/**
 * The dropdowns, as a plain <select>.
 *
 * The real one is a Base UI popup that does not open under jsdom, so the
 * choice could not be made at all here. This keeps the form's own state and
 * its onValueChange wiring exactly as they are -- what is replaced is the
 * popup, not the decision -- so a change event here goes through the same
 * code path as a click in the browser. The options still come from the one
 * list in recurrence.ts, so a pattern missing from the form would still show
 * up as a missing option.
 */
vi.mock("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value?: string;
    onValueChange?: (value: string) => void;
    children?: React.ReactNode;
  }) => (
    <select
      value={value ?? ""}
      onChange={(event) => onValueChange?.(event.target.value)}
    >
      {children}
    </select>
  ),
  SelectContent: ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectItem: ({
    value,
    children,
  }: {
    value: string;
    children?: React.ReactNode;
  }) => <option value={value}>{children}</option>,
}));

vi.mock("@/hooks/use-org", () => ({
  useOrg: () => ({ orgId: "org_1", isReady: true }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { EventForm } = await import("./event-form");
const { SQUARE_LINE_BUDGET } = await import("@/lib/events/print-priority");

/** The schedule dropdown, found by the options it holds rather than by
 *  position, so adding another dropdown above it cannot silently retarget
 *  these tests. */
const scheduleSelect = () => {
  const selects = screen.getAllByRole("combobox") as HTMLSelectElement[];
  const found = selects.find((select) =>
    [...select.options].some((option) => option.value === "WEEKLY_DAYS")
  );
  if (!found) throw new Error("No schedule dropdown on the form");
  return found;
};

const chooseSchedule = (value: string) =>
  fireEvent.change(scheduleSelect(), { target: { value } });

const START = new Date(2027, 2, 1).getTime(); // Monday 1 March 2027
const END = new Date(2027, 2, 31).getTime();

const eventWith = (fields: Record<string, unknown>) =>
  ({
    _id: "event_1" as Doc<"events">["_id"],
    _creationTime: 0,
    orgId: "org_1",
    name: "Story Time",
    date: START,
    startsOn: START,
    endsOn: END,
    isDeleted: false,
    isApproved: true,
    printPriority: 1,
    ...fields,
  }) as unknown as Doc<"events">;

const openNew = () =>
  render(
    <EventForm
      open
      onOpenChange={() => {}}
      editing={null}
      calendarEditions={[]}
      orgId="org_1"
    />
  );

const openEditing = (event: Doc<"events">) =>
  render(
    <EventForm
      open
      onOpenChange={() => {}}
      editing={event}
      calendarEditions={[]}
      orgId="org_1"
    />
  );

const save = () =>
  fireEvent.click(screen.getByRole("button", { name: /Save Event/i }));

const savedPayload = async (mock: typeof createMock) => {
  await waitFor(() => expect(mock).toHaveBeenCalled());
  return mock.mock.calls[0][0];
};

beforeEach(() => {
  createMock.mockReset().mockResolvedValue("new_id");
  updateMock.mockReset().mockResolvedValue(undefined);
  otherMock.mockReset().mockResolvedValue(undefined);
  listedEvents.current = [];
});

describe("the new repeat options are offered", () => {
  it("offers every-few-days and chosen-weekdays alongside the old patterns", () => {
    openNew();
    // The schedule dropdown lists them; the labels come from the one list in
    // recurrence.ts, so the form cannot drift from the engine.
    const offered = [...scheduleSelect().options].map((option) => option.value);
    expect(offered).toContain("EVERY_N_DAYS");
    expect(offered).toContain("WEEKLY_DAYS");
    // The old patterns are still there: this adds options, it does not
    // replace any.
    expect(offered).toContain("SINGLE_DAY");
    expect(offered).toContain("DAILY_RANGE");
    expect(offered).toContain("MONTHLY_DAY");
    expect(offered).toContain("MONTHLY_ORDINAL_WEEKDAY");
  });

  it("shows the weekday checkboxes only for the weekday pattern", () => {
    openEditing(
      eventWith({ scheduleType: "WEEKLY_DAYS", repeatWeekdays: ["MONDAY"] })
    );
    expect(screen.getByRole("checkbox", { name: "Wednesday" })).toBeDefined();
  });

  it("does not show the weekday checkboxes for a single-day event", () => {
    openEditing(eventWith({ scheduleType: "SINGLE_DAY", endsOn: undefined }));
    expect(screen.queryByRole("checkbox", { name: "Wednesday" })).toBeNull();
  });

  it("does not offer skip dates on a single-day event", () => {
    openEditing(eventWith({ scheduleType: "SINGLE_DAY", endsOn: undefined }));
    expect(screen.queryByText(/Skip these dates/i)).toBeNull();
  });
});

describe("what she picks is what gets saved", () => {
  it("saves every other day", async () => {
    openEditing(
      eventWith({ scheduleType: "EVERY_N_DAYS", repeatInterval: 1 })
    );
    fireEvent.click(screen.getByRole("button", { name: "Every other day" }));
    save();

    const payload = await savedPayload(updateMock);
    expect(payload.scheduleType).toBe("EVERY_N_DAYS");
    expect(payload.repeatInterval).toBe(2);
  });

  it("saves a typed interval past the quick buttons", async () => {
    openEditing(eventWith({ scheduleType: "EVERY_N_DAYS" }));
    fireEvent.change(
      screen.getByLabelText("Repeat every this many days"),
      { target: { value: "10" } }
    );
    save();

    expect((await savedPayload(updateMock)).repeatInterval).toBe(10);
  });

  it("saves several weekdays at once", async () => {
    openEditing(
      eventWith({ scheduleType: "WEEKLY_DAYS", repeatWeekdays: ["MONDAY"] })
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Wednesday" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Friday" }));
    save();

    const payload = await savedPayload(updateMock);
    expect(payload.repeatWeekdays).toEqual(["MONDAY", "WEDNESDAY", "FRIDAY"]);
  });

  it("unticking a weekday takes it off", async () => {
    openEditing(
      eventWith({
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY", "WEDNESDAY"],
      })
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    save();

    expect((await savedPayload(updateMock)).repeatWeekdays).toEqual([
      "WEDNESDAY",
    ]);
  });

  it("saves every other week", async () => {
    openEditing(
      eventWith({ scheduleType: "WEEKLY_DAYS", repeatWeekdays: ["TUESDAY"] })
    );
    fireEvent.click(screen.getByRole("button", { name: "Every other week" }));
    save();

    expect((await savedPayload(updateMock)).repeatInterval).toBe(2);
  });

  it("saves a stop-after count", async () => {
    openEditing(
      eventWith({ scheduleType: "WEEKLY_DAYS", repeatWeekdays: ["MONDAY"] })
    );
    fireEvent.change(
      screen.getByLabelText("Stop after this many times"),
      { target: { value: "6" } }
    );
    save();

    expect((await savedPayload(updateMock)).repeatCount).toBe(6);
  });

  it("an empty stop-after count means no limit, not zero", async () => {
    openEditing(
      eventWith({
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
        repeatCount: 6,
      })
    );
    fireEvent.change(
      screen.getByLabelText("Stop after this many times"),
      { target: { value: "" } }
    );
    save();

    const payload = await savedPayload(updateMock);
    expect(payload.repeatCount).toBeNull();
  });

  it("saves a date to skip", async () => {
    openEditing(
      eventWith({ scheduleType: "WEEKLY_DAYS", repeatWeekdays: ["MONDAY"] })
    );
    // The last date box on the form is the skip-date picker; the two before
    // it are the start and end dates.
    const boxes = screen.getAllByTestId("date-input") as HTMLInputElement[];
    const skipBox = boxes[boxes.length - 1];
    fireEvent.change(skipBox, { target: { value: "3/15/2027" } });
    fireEvent.blur(skipBox);
    save();

    const payload = await savedPayload(updateMock);
    expect(payload.skipDates).toEqual([new Date(2027, 2, 15).getTime()]);
  });

  it("a skipped date can be put back", async () => {
    openEditing(
      eventWith({
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
        skipDates: [new Date(2027, 2, 15).getTime()],
      })
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Stop skipping this date/i })
    );
    save();

    expect((await savedPayload(updateMock)).skipDates).toEqual([]);
  });
});

describe("old repeat details do not linger", () => {
  it("clears the repeat details when an event goes back to a single day", async () => {
    // The failure this is here for: the form says "Single-Day Event", the
    // record still says every other day, and the calendar keeps printing it
    // every other day. undefined would not clear it -- an argument passed as
    // undefined never reaches Convex at all -- so these have to be null.
    openEditing(
      eventWith({
        scheduleType: "EVERY_N_DAYS",
        repeatInterval: 2,
        repeatCount: 10,
        skipDates: [new Date(2027, 2, 15).getTime()],
      })
    );
    chooseSchedule("SINGLE_DAY");
    save();

    const payload = await savedPayload(updateMock);
    expect(payload.scheduleType).toBe("SINGLE_DAY");
    expect(payload.repeatInterval).toBeNull();
    expect(payload.repeatCount).toBeNull();
    expect(payload.repeatWeekdays).toBeNull();
    expect(payload.skipDates).toBeNull();
  });

  it("clears the weekdays when the pattern changes to every few days", async () => {
    openEditing(
      eventWith({
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY", "FRIDAY"],
      })
    );
    chooseSchedule("EVERY_N_DAYS");
    save();

    const payload = await savedPayload(updateMock);
    expect(payload.scheduleType).toBe("EVERY_N_DAYS");
    expect(payload.repeatWeekdays).toBeNull();
  });

  it("keeps the skipped dates when one repeating pattern becomes another", async () => {
    // A week off is a week off whichever way the repeat is expressed.
    openEditing(
      eventWith({
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
        skipDates: [new Date(2027, 2, 15).getTime()],
      })
    );
    chooseSchedule("EVERY_N_DAYS");
    save();

    expect((await savedPayload(updateMock)).skipDates).toEqual([
      new Date(2027, 2, 15).getTime(),
    ]);
  });

  it("sends an interval of 1 as nothing rather than as a 1", async () => {
    // "Every day" is the absence of an interval. Storing a 1 would mean
    // every reader of this record has to know that 1 and absent are the same.
    openEditing(
      eventWith({ scheduleType: "EVERY_N_DAYS", repeatInterval: 3 })
    );
    fireEvent.click(screen.getByRole("button", { name: "Every day" }));
    save();

    expect((await savedPayload(updateMock)).repeatInterval).toBeNull();
  });
});

describe("the crowding warning", () => {
  /** As many events on 15 March 2027 as that square holds, so one more
   *  tips it over. Taken from the budget, which follows from the type size
   *  and the page geometry rather than being a number anyone chose. */
  const fillTheFifteenth = Array.from({ length: SQUARE_LINE_BUDGET }, (_, index) => ({
    _id: `filler_${index}`,
    name: `Filler ${index}`,
    date: new Date(2027, 2, 15).getTime(),
    startsOn: new Date(2027, 2, 15).getTime(),
    scheduleType: "SINGLE_DAY",
  }));

  it("says how many dates a repeat adds", async () => {
    openEditing(
      eventWith({ scheduleType: "WEEKLY_DAYS", repeatWeekdays: ["MONDAY"] })
    );
    await waitFor(() =>
      expect(screen.getByTestId("crowding-warning").textContent).toContain(
        "5 dates"
      )
    );
    expect(screen.getByTestId("crowding-warning").textContent).toContain(
      "all in March"
    );
  });

  it("warns when the repeat lands on a day that is already full", async () => {
    listedEvents.current = fillTheFifteenth;
    openEditing(
      eventWith({ scheduleType: "WEEKLY_DAYS", repeatWeekdays: ["MONDAY"] })
    );
    await waitFor(() =>
      expect(screen.getByTestId("crowding-warning").textContent).toContain(
        "already full"
      )
    );
    expect(screen.getByTestId("crowding-warning").textContent).toContain(
      "Mar 15"
    );
  });

  it("stops warning about a full day once that date is skipped", async () => {
    listedEvents.current = fillTheFifteenth;
    openEditing(
      eventWith({
        scheduleType: "WEEKLY_DAYS",
        repeatWeekdays: ["MONDAY"],
        skipDates: [new Date(2027, 2, 15).getTime()],
      })
    );
    await waitFor(() => expect(screen.getByTestId("crowding-warning")).toBeDefined());
    expect(screen.getByTestId("crowding-warning").textContent).not.toContain(
      "already full"
    );
  });

  it("says nothing for a single-day event on a quiet day", () => {
    openEditing(eventWith({ scheduleType: "SINGLE_DAY", endsOn: undefined }));
    expect(screen.queryByTestId("crowding-warning")).toBeNull();
  });

  it("does not count the event being edited against its own square", () => {
    // 15 March 2027 is a Monday, so the event being edited lands there
    // itself. Seven other events are on that day: with the edited event
    // counted as an eighth rival the square looks full, and every Monday of
    // its own repeat would be reported as crowded.
    const editing = eventWith({
      scheduleType: "WEEKLY_DAYS",
      repeatWeekdays: ["MONDAY"],
    });
    listedEvents.current = [
      editing,
      ...fillTheFifteenth.slice(0, SQUARE_LINE_BUDGET - 1),
    ];
    openEditing(editing);
    expect(screen.getByTestId("crowding-warning").textContent).not.toContain(
      "already full"
    );
  });

  it("still warns when the other events alone fill the day", () => {
    // The same test with one more rival, which is what tells the test above
    // that it is actually measuring the exclusion and not just a quiet day.
    const editing = eventWith({
      scheduleType: "WEEKLY_DAYS",
      repeatWeekdays: ["MONDAY"],
    });
    listedEvents.current = [editing, ...fillTheFifteenth];
    openEditing(editing);
    expect(screen.getByTestId("crowding-warning").textContent).toContain(
      "already full"
    );
  });
});
