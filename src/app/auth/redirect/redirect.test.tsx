import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

/**
 * Signing in has to land somewhere.
 *
 * THE FAILURE THIS IS ABOUT: Joyce signed in and got the public "Find Your
 * Community" page instead of her own calendar. She owns the organisation.
 * The cause was a race -- Clerk reports the membership list as loaded before
 * the memberships themselves arrive -- and the old code decided on the empty
 * list and redirected home.
 *
 * The first block below is that race, and nothing else. The verdict tested
 * is "did this page decide anything at all": a page that reaches no verdict
 * while the memberships are still coming is a page that cannot redirect
 * wrongly.
 */

const { replaceMock, refreshMock, setActiveMock, authState, orgListState, queryResults } =
  vi.hoisted(() => ({
    replaceMock: vi.fn(),
    refreshMock: vi.fn(),
    setActiveMock: vi.fn(),
    authState: { current: {} as Record<string, unknown> },
    orgListState: { current: {} as Record<string, unknown> },
    queryResults: { current: {} as Record<string, unknown> },
  }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, refresh: refreshMock }),
}));

vi.mock("@clerk/nextjs", () => ({
  useAuth: () => authState.current,
  useOrganizationList: () => orgListState.current,
}));

// Which query is which is read from the Convex function reference, not from
// the order the hooks run in. `api.x.y.z` mints a fresh object on every
// access, so comparing references by identity is always false -- a mock that
// did that would make every query look unresolved and the page would look
// patient when it was simply never deciding.
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: Parameters<typeof getFunctionName>[0], args: unknown) => {
      if (args === "skip") return undefined;
      const name = getFunctionName(ref);
      if (name.includes("getMyGrant")) return queryResults.current.grant;
      if (name.includes("myWorkspace")) return queryResults.current.teamLanding;
      return undefined;
    },
  };
});

const { default: AuthRedirectPage } = await import("./page");

const ADMIN_MEMBERSHIP = {
  role: "org:admin",
  organization: { id: "org_joyce" },
};

const setup = ({
  orgRole = undefined as string | undefined,
  memberships = [] as unknown[],
  membershipsLoading = false,
  hasNextPage = false,
  grant = null as unknown,
  teamLanding = null as unknown,
}) => {
  authState.current = { isLoaded: true, isSignedIn: true, orgRole };
  orgListState.current = {
    isLoaded: true,
    setActive: setActiveMock,
    userMemberships: {
      data: memberships,
      isLoading: membershipsLoading,
      hasNextPage,
      fetchNext: vi.fn(),
    },
  };
  queryResults.current = { grant, teamLanding };
  return render(<AuthRedirectPage />);
};

beforeEach(() => {
  replaceMock.mockReset();
  refreshMock.mockReset();
  setActiveMock.mockReset().mockResolvedValue(undefined);
});

describe("the memberships are not in yet", () => {
  it("decides nothing while the membership list is still loading", () => {
    // The exact state Joyce hit: the hook says loaded, the list is empty,
    // and the memberships are still on their way.
    setup({ memberships: [], membershipsLoading: true });

    expect(replaceMock).not.toHaveBeenCalled();
    // And no verdict either: a page that has not decided cannot have decided
    // wrongly. Asserting only "did not navigate" would keep passing if the
    // page started rendering "nowhere to send you" in this state.
    expect(screen.queryByTestId("no-destination")).toBeNull();
  });

  it("decides nothing while there are more pages of memberships to come", () => {
    // A multi-organisation account keeps the admin membership on a later
    // page. Deciding on the first page is the same bug one step along.
    setup({ memberships: [{ role: "org:member", organization: { id: "a" } }], hasNextPage: true });

    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("no-destination")).toBeNull();
  });

  it("opens the admin organisation once the memberships arrive", async () => {
    setup({ memberships: [ADMIN_MEMBERSHIP] });

    await waitFor(() => expect(setActiveMock).toHaveBeenCalled());
    expect(setActiveMock.mock.calls[0][0]).toEqual({
      organization: "org_joyce",
    });
    expect(replaceMock).not.toHaveBeenCalledWith("/");
  });
});

describe("where each kind of account lands", () => {
  it("an active admin goes to the calendar", async () => {
    setup({ orgRole: "org:admin" });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/admin"));
  });

  it("a business contact goes to the portal", async () => {
    setup({ grant: { role: "contact", isActive: true } });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/portal"));
  });

  it("an invited helper goes to the events desk", async () => {
    setup({ teamLanding: { orgId: "org_joyce" } });
    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/event-desk")
    );
  });

  it("waits for the grant queries rather than guessing", () => {
    // Set straight on the mock: passing undefined through setup() would hit
    // its default of null, which means "resolved to nothing" rather than
    // "not resolved yet" -- and this test is about the second one.
    authState.current = { isLoaded: true, isSignedIn: true, orgRole: undefined };
    orgListState.current = {
      isLoaded: true,
      setActive: setActiveMock,
      userMemberships: {
        data: [],
        isLoading: false,
        hasNextPage: false,
        fetchNext: vi.fn(),
      },
    };
    queryResults.current = { grant: undefined, teamLanding: undefined };
    render(<AuthRedirectPage />);
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("no-destination")).toBeNull();
  });
});

describe("when there is genuinely nowhere to go", () => {
  it("says so instead of dropping the person on the public site", async () => {
    // This is the change of behaviour. The old page redirected to "/", which
    // is indistinguishable from a bug and is what made the original fault
    // take so long to find.
    setup({ memberships: [] });

    await waitFor(() =>
      expect(screen.getByTestId("no-destination")).toBeDefined()
    );
    expect(replaceMock).not.toHaveBeenCalledWith("/");
    expect(screen.getByTestId("no-destination").textContent).toContain(
      "not a member of any organisation"
    );
  });

  it("says something different when the account is in an org but not an admin", async () => {
    setup({ memberships: [{ role: "org:member", organization: { id: "a" } }] });

    await waitFor(() =>
      expect(screen.getByTestId("no-destination")).toBeDefined()
    );
    expect(screen.getByTestId("no-destination").textContent).toContain(
      "not as an administrator"
    );
  });

  it("says so when the organisation was found but would not open", async () => {
    setActiveMock.mockRejectedValue(new Error("nope"));
    setup({ memberships: [ADMIN_MEMBERSHIP] });

    await waitFor(() =>
      expect(screen.getByTestId("no-destination")).toBeDefined()
    );
    expect(screen.getByTestId("no-destination").textContent).toContain(
      "could not open it"
    );
  });

  it("still offers the public site as a choice, rather than forcing it", async () => {
    setup({ memberships: [] });
    await waitFor(() =>
      expect(screen.getByTestId("no-destination")).toBeDefined()
    );
    expect(
      screen.getByRole("button", { name: /Go to the public site/i })
    ).toBeDefined();
  });
});

describe("not signed in", () => {
  it("goes to the login page", async () => {
    authState.current = { isLoaded: true, isSignedIn: false };
    orgListState.current = { isLoaded: false };
    queryResults.current = {};
    render(<AuthRedirectPage />);
    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/auth/login")
    );
  });

  it("decides nothing before Clerk has loaded", () => {
    authState.current = { isLoaded: false, isSignedIn: false };
    orgListState.current = { isLoaded: false };
    queryResults.current = {};
    render(<AuthRedirectPage />);
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("no-destination")).toBeNull();
  });
});
