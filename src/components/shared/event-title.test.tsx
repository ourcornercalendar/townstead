import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { EventTitle } from "./event-title";

/**
 * The shared way a title is shown on screen.
 *
 * The same component serves the admin table, the events list, the event
 * page and the calendar preview, so the one thing that must hold
 * everywhere is that no marker is ever visible.
 */

describe("showing a title", () => {
  it("shows an ordinary title as it was typed", () => {
    render(<EventTitle name="Farmers Market" />);
    expect(screen.getByText("Farmers Market")).toBeDefined();
  });

  it("drops the weight on the marked part and shows no markers", () => {
    const { container } = render(
      <EventTitle name="Event Day - ~Thanksgiving~" />
    );
    expect(container.textContent).toBe("Event Day - Thanksgiving");
    expect(container.textContent).not.toContain("~");
    expect(screen.getByText("Thanksgiving").className).toContain(
      "font-normal"
    );
    // Matched without whitespace trimming: the bold run really does end
    // with the space before "Thanksgiving", and that space must not end up
    // inside the regular run.
    const bold = [...container.querySelectorAll("span")].find(
      (span) => span.textContent === "Event Day - "
    );
    expect(bold).toBeDefined();
    expect(bold?.className).not.toContain("font-normal");
  });

  it("adds no wrapper at all when nothing is marked", () => {
    // The overwhelmingly common case. A stray <span> around every title in
    // the calendar would be a layout change nobody asked for.
    const { container } = render(<EventTitle name="Farmers Market" />);
    expect(container.querySelectorAll("span")).toHaveLength(0);
  });

  it("leaves a title that merely contains a tilde alone", () => {
    const { container } = render(<EventTitle name="Soup ~ Salad Night" />);
    expect(container.textContent).toBe("Soup ~ Salad Night");
    expect(container.querySelectorAll(".font-normal")).toHaveLength(0);
  });

  it("shows an escaped tilde as one tilde", () => {
    const { container } = render(<EventTitle name="Doors ~~6pm" />);
    expect(container.textContent).toBe("Doors ~6pm");
  });
});
