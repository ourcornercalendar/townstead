"use client";

import { useAuth, useOrganizationList } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

/**
 * Where signing in actually lands.
 *
 * WHAT WENT WRONG. Joyce signed in and was dropped on "Find Your Community"
 * -- the public home page -- with no way through to her own calendar. She
 * owns the organisation, so the page's own rule said /admin.
 *
 * The cause was a race, which is why it came and went and looked like a
 * Clerk problem. `useOrganizationList` reports `isLoaded: true` as soon as
 * the hook is ready, BEFORE the first page of memberships has been fetched.
 * The old code read that as "the list is in", found no admin membership in a
 * list that was merely empty-so-far, fell through every other branch and
 * sent her to "/". By the time the memberships arrived the redirect had
 * already happened.
 *
 * TWO THINGS CHANGED.
 *
 * First, the list is only believed once it has actually finished loading
 * (`userMemberships.isLoading`), and pages are followed while there are more
 * (`hasNextPage`) -- an account with several organisations keeps the admin
 * one on a later page.
 *
 * Second, and this is the part that matters for the next time: when there is
 * genuinely nowhere to send someone, this page now SAYS SO instead of
 * quietly redirecting to the public site. A silent redirect home is
 * indistinguishable from a bug, and it is what made this take so long to
 * find. Nobody should have to guess again.
 */

/** How many memberships to page through before giving up and deciding. */
const MAX_MEMBERSHIPS_SCANNED = 200;

type Stuck = "no-org" | "not-admin" | "activation-failed";

export default function AuthRedirectPage() {
  const { isLoaded, isSignedIn, orgRole } = useAuth();
  const router = useRouter();
  const [activationFailed, setActivationFailed] = useState(false);

  // Some users belong to an org but haven't had one activated on the session
  // (multi-org accounts, fresh sign-ups via invitation, etc). Pull the
  // membership list so we can auto-activate an admin org if one exists.
  const {
    isLoaded: orgListLoaded,
    userMemberships,
    setActive,
  } = useOrganizationList({ userMemberships: { infinite: true } });

  const grant = useQuery(
    api.orgPermissions.queries.getMyGrant,
    isLoaded && isSignedIn ? {} : "skip"
  );

  // Someone invited to add events is deliberately not an organisation member,
  // so /admin is closed to them and they would otherwise be dropped on the
  // public home page with no sign of what they are here to do.
  const teamLanding = useQuery(
    api.teamInvites.queries.myWorkspace,
    isLoaded && isSignedIn ? {} : "skip"
  );

  // `orgListLoaded` means the hook is ready, not that the memberships have
  // arrived. This is the distinction the bug turned on.
  const membershipsReady = orgListLoaded && !userMemberships?.isLoading;
  const memberships = userMemberships?.data;
  const adminMembership = memberships?.find((m) => m.role === "org:admin");
  const stillPaging =
    Boolean(userMemberships?.hasNextPage) &&
    (memberships?.length ?? 0) < MAX_MEMBERSHIPS_SCANNED;

  // Worked out during render rather than in an effect: a verdict set with
  // setState inside an effect renders once with the old answer first, which
  // is exactly the flicker-then-redirect this page is here to stop.
  const stuck: Stuck | null = (() => {
    if (!isLoaded || !isSignedIn) return null;
    if (orgRole === "org:admin") return null;
    if (!membershipsReady) return null;
    if (activationFailed) return "activation-failed";
    if (adminMembership) return null;
    if (stillPaging) return null;
    if (grant === undefined || teamLanding === undefined) return null;
    if (grant && grant.role === "contact" && grant.isActive) return null;
    if (teamLanding) return null;
    return memberships && memberships.length > 0 ? "not-admin" : "no-org";
  })();

  useEffect(() => {
    if (!isLoaded) return;

    if (!isSignedIn) {
      router.replace("/auth/login");
      return;
    }

    if (orgRole === "org:admin") {
      router.replace("/admin");
      return;
    }

    // Nothing is decided until the memberships are really in. Deciding on a
    // list that is still loading is the whole bug.
    if (!membershipsReady) return;

    if (!orgRole && adminMembership && setActive) {
      void setActive({ organization: adminMembership.organization.id }).catch(
        () => setActivationFailed(true)
      );
      return; // re-render once orgRole updates
    }

    // More pages to come: the admin membership may be on one of them.
    if (!orgRole && stillPaging && userMemberships?.fetchNext) {
      void userMemberships.fetchNext();
      return;
    }

    // Wait for both grant queries to resolve before deciding
    if (grant === undefined || teamLanding === undefined) return;

    if (grant && grant.role === "contact" && grant.isActive) {
      router.replace("/portal");
      return;
    }

    if (teamLanding) {
      router.replace("/event-desk");
      return;
    }

    // Deliberately no redirect here. There is nowhere to send this person,
    // and the panel below says so.
  }, [
    isLoaded,
    isSignedIn,
    orgRole,
    grant,
    teamLanding,
    router,
    membershipsReady,
    adminMembership,
    stillPaging,
    userMemberships,
    setActive,
  ]);

  if (stuck) {
    return (
      <div
        data-testid="no-destination"
        className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-6 text-center"
      >
        <h1 className="text-xl font-semibold">
          You are signed in, but this account has no calendar yet
        </h1>
        <p className="text-sm text-muted-foreground">
          {stuck === "activation-failed"
            ? "We found your organisation but could not open it. Signing out and back in usually clears this."
            : stuck === "not-admin"
              ? "This account belongs to an organisation, but not as an administrator, and it has not been invited to an events desk either."
              : "This account is not a member of any organisation yet."}
        </p>
        <p className="text-sm text-muted-foreground">
          If you expected to land on your own calendar, send this message to
          whoever set the account up — it says exactly what is missing.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            className="rounded-md border px-4 py-2 text-sm"
            onClick={() => router.refresh()}
          >
            Try again
          </button>
          <button
            type="button"
            className="rounded-md border px-4 py-2 text-sm"
            onClick={() => router.replace("/")}
          >
            Go to the public site
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
    </div>
  );
}
