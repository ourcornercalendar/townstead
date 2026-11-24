import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { Doc } from "../../../../convex/_generated/dataModel";

/**
 * The "Regular" button on the event form.
 *
 * Joyce highlights the part of a title that should not be bold and clicks
 * it. These are about the button doing to the text box what she expects,
 * and about the result reaching the server unchanged -- the parsing itself
 * is tested in lib/events/title-format.
 */

const { createMock, updateMock, otherMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
  updateMock: vi.fn(),
  otherMock: vi.fn(),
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
    useQuery: () => [],
  };
});

vi.mock("@/hooks/use-org", () => ({
  useOrg: () => ({ orgId: "org_1", isReady: true }),
}));

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: toastError },
}));

const { EventForm } = await import("./event-form");

const EVENT = {
  _id: "event_1" as Doc<"events">["_id"],
  _creationTime: 0,
  orgId: "org_1",
  name: "Event Day - Thanksgiving",
  date: new Date(2027, 10, 25).getTime(),
  startsOn: new Date(2027, 10, 25).getTime(),
  scheduleType: "SINGLE_DAY",
  isDeleted: false,
  isApproved: true,
  printPriority: 1,
} as unknown as Doc<"events">;

const open = (event: Doc<"events"> = EVENT) =>
  render(
    <EventForm
      open
      onOpenChange={() => {}}
      editing={event}
      calendarEditions={[]}
      orgId="org_1"
    />
  );

const nameBox = () =>
  screen.getByPlaceholderText("Event name") as HTMLInputElement;

const regularButton = () => screen.getByTestId("title-regular-button");

/** Highlights a stretch of the name box, as a drag would. */
const highlight = (word: string) => {
  const box = nameBox();
  const start = box.value.indexOf(word);
  box.setSelectionRange(start, start + word.length);
};

beforeEach(() => {
  createMock.mockReset().mockResolvedValue("new_id");
  updateMock.mockReset().mockResolvedValue(undefined);
  otherMock.mockReset().mockResolvedValue(undefined);
  toastError.mockReset();
});

describe("marking part of a title regular", () => {
  it("wraps the highlighted words", () => {
    open();
    highlight("Thanksgiving");
    fireEvent.click(regularButton());

    expect(nameBox().value).toBe("Event Day - ~Thanksgiving~");
  });

  it("clicking again puts them back", () => {
    open();
    highlight("Thanksgiving");
    fireEvent.click(regularButton());
    // Checked in the middle, so this cannot pass by the button doing
    // nothing at all in either direction.
    expect(nameBox().value).toBe("Event Day - ~Thanksgiving~");

    highlight("Thanksgiving");
    fireEvent.click(regularButton());
    expect(nameBox().value).toBe("Event Day - Thanksgiving");
  });

  it("says what to do when nothing is highlighted", () => {
    // Otherwise the button looks broken: she clicks it, nothing visible
    // happens, and there is no way to find out why.
    open();
    nameBox().setSelectionRange(0, 0);
    fireEvent.click(regularButton());

    expect(nameBox().value).toBe("Event Day - Thanksgiving");
    expect(toastError).toHaveBeenCalled();
    expect(String(toastError.mock.calls[0][0])).toMatch(/highlight/i);
  });

  it("saves the marked title", async () => {
    open();
    highlight("Thanksgiving");
    fireEvent.click(regularButton());
    fireEvent.click(screen.getByRole("button", { name: /Save Event/i }));

    await waitFor(() => expect(updateMock).toHaveBeenCalled());
    expect(updateMock.mock.calls[0][0].name).toBe(
      "Event Day - ~Thanksgiving~"
    );
  });

  it("says when part of a name is already marked", () => {
    open({ ...EVENT, name: "Event Day - ~Thanksgiving~" } as Doc<"events">);
    expect(screen.getByTestId("title-markup-note")).toBeDefined();
  });

  it("says nothing when no part of the name is marked", () => {
    open();
    expect(screen.queryByTestId("title-markup-note")).toBeNull();
  });

  it("does not say so for a name that merely contains a tilde", () => {
    // "Soup ~ Salad Night" is punctuation, not markup, and telling her the
    // name is part-regular when it prints entirely bold would be a lie.
    open({ ...EVENT, name: "Soup ~ Salad Night" } as Doc<"events">);
    expect(screen.queryByTestId("title-markup-note")).toBeNull();
  });
});

describe("the square preview shows the result", () => {
  it("draws the marked part without its markers", () => {
    open({ ...EVENT, name: "Event Day - ~Thanksgiving~" } as Doc<"events">);
    const draft = screen.getByTestId("preview-draft");

    expect(draft.textContent).toContain("Event Day - Thanksgiving");
    expect(draft.textContent).not.toContain("~");
  });

  it("the marked part is not bold, and the rest is", () => {
    open({ ...EVENT, name: "Event Day - ~Thanksgiving~" } as Doc<"events">);
    const draft = screen.getByTestId("preview-draft");
    const regular = [...draft.querySelectorAll("span")].find(
      (span) => span.textContent === "Thanksgiving"
    );
    const bold = [...draft.querySelectorAll("span")].find(
      (span) => span.textContent === "Event Day - "
    );

    expect(regular?.style.fontWeight).toBe("400");
    expect(bold?.style.fontWeight).toBe("");
  });
});
