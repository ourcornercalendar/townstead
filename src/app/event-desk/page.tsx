"use client";
import { EventTitle } from "@/components/shared/event-title";
import { plainEventTitle } from "@/lib/events/title-format";

import { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { useAuth, SignOutButton } from "@clerk/nextjs";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { EventForm } from "@/app/admin/events/event-form";
import { CategoriesPanel } from "./categories-panel";
import { CalendarPreview } from "@/components/shared/calendar-preview";
import {
  ALL_CATEGORIES,
  NO_CATEGORY,
  categoryFilterLabel,
  filterEvents,
} from "./filter-events";
import { DownloadEventsButton } from "@/app/admin/events/download-events-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { CalendarPlus, Pencil, Trash2, Search, ShieldAlert, Printer, List, CopyPlus } from "lucide-react";

/**
 * The events desk.
 *
 * Deliberately not part of `/admin`. Someone invited to help with the calendar
 * is not a member of the Clerk organisation, which is what keeps contacts,
 * purchases and billing closed to them at the server rather than merely hidden
 * from their screen. Putting them inside the admin shell would have meant
 * loosening that, so instead this is one page that reaches only the events
 * tables -- using Joyce's own event form, so a printed event gets its edition,
 * its placement in the square and its red-ink flag like any other.
 */

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function EventDeskPage() {
  const router = useRouter();
  const { isLoaded, isSignedIn, userId } = useAuth();

  const workspace = useQuery(
    api.teamInvites.queries.myWorkspace,
    isLoaded && isSignedIn ? {} : "skip"
  );

  useEffect(() => {
    if (isLoaded && !isSignedIn) router.replace("/auth/login");
  }, [isLoaded, isSignedIn, router]);

  const orgId = workspace?.orgId;

  const events = useQuery(
    api.events.queries.list,
    orgId ? { orgId } : "skip"
  );
  const calendarEditions = useQuery(
    api.calendarEditions.queries.list,
    orgId ? { orgId } : "skip"
  );
  // The same categories the owner sees on her own events screen. Needed here
  // whether or not this person may change them: the search box and the filter
  // work off category *names*, and an event only stores the id.
  const categories = useQuery(
    api.categories.queries.list,
    orgId ? { orgId, type: "event" as const } : "skip"
  );
  const softDelete = useMutation(api.events.mutations.softDelete);
  const setPrintPriority = useMutation(api.events.mutations.setPrintPriority);

  // Whoever may edit the event may move where it prints; the server checks
  // the same permission either way. Someone who can only add their own
  // events gets the preview to look at and no handles to drag.
  const movePriority = async (id: string, priority: number) => {
    try {
      await setPrintPriority({ id: id as Doc<"events">["_id"], priority });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't move that");
    }
  };

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Doc<"events"> | null>(null);
  // The event being copied. Only `editing` makes Save change the original.
  const [duplicating, setDuplicating] = useState<Doc<"events"> | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState(ALL_CATEGORIES);
  const [view, setView] = useState<"list" | "print">("list");
  const [deleting, setDeleting] = useState<Doc<"events"> | null>(null);

  const categoryNames = useMemo(
    () => new Map((categories ?? []).map((c) => [c._id as string, c.name])),
    [categories]
  );

  const visible = useMemo(() => {
    if (!events) return [];
    const matched = filterEvents(events, {
      search,
      categoryFilter,
      categoryNames,
    });
    return [...matched].sort((a, b) => a.date - b.date);
  }, [events, search, categoryFilter, categoryNames]);

  if (!isLoaded || workspace === undefined) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  // Not a helper: either an administrator who belongs in /admin, or somebody
  // whose access has been turned off. Saying which is not this page's job.
  if (workspace === null) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
        <ShieldAlert className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-xl font-bold tracking-tight">
          Nothing here for this account
        </h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          This page is for someone who has been given access to the calendar. If
          you run the calendar yourself, use the admin area instead.
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => router.push("/admin")}>
            Go to admin
          </Button>
          <SignOutButton redirectUrl="/">
            <Button>Sign out</Button>
          </SignOutButton>
        </div>
      </div>
    );
  }

  // Without `events:manage_all`, only what this person put in themselves. The
  // list query already filters to that, so this is belt as well as braces --
  // but a button that appears and then fails is worse than no button.
  const mine = (event: Doc<"events">) => event.submittedBy === userId;
  // Edit and delete are now separate permissions, so they are asked
  // separately: someone can be allowed to fix anyone's typo without being
  // able to remove anything.
  const canEdit = (event: Doc<"events">) =>
    workspace.canEditAny || (workspace.canEditOwn && mine(event));
  const canDelete = (event: Doc<"events">) =>
    workspace.canDeleteAny || (workspace.canDeleteOwn && mine(event));

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Events</h1>
          <p className="text-sm text-muted-foreground">
            {workspace.name ? `${workspace.name} — ` : ""}
            {workspace.orgName}
            {workspace.publishesImmediately
              ? " · what you add goes on the calendar straight away"
              : " · what you add waits for approval"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => {
              setEditing(null);
              setDuplicating(null);
              setFormOpen(true);
            }}
          >
            <CalendarPlus className="mr-2 h-4 w-4" />
            Add event
          </Button>
          {/*
            The same download the administrator has: a year of the calendar as
            a printable PDF, a month to a page, for sending to whoever sets the
            printed edition.
          */}
          {/* The printed page, on screen. Checking a change used to mean
              downloading the PDF, opening it, and coming back. */}
          <div className="flex rounded-md border">
            <Button
              variant={view === "list" ? "secondary" : "ghost"}
              size="sm"
              className="rounded-r-none"
              aria-label="Event list"
              onClick={() => setView("list")}
            >
              <List className="h-4 w-4" />
            </Button>
            <Button
              variant={view === "print" ? "secondary" : "ghost"}
              size="sm"
              className="rounded-l-none"
              aria-label="Preview calendar"
              data-testid="preview-calendar-tab"
              onClick={() => setView("print")}
            >
              <Printer className="h-4 w-4" />
            </Button>
          </div>
          <DownloadEventsButton calendarEditions={calendarEditions ?? []} />
          <SignOutButton redirectUrl="/">
            <Button variant="outline">Sign out</Button>
          </SignOutButton>
        </div>
      </div>

      {view === "print" ? (
        /* Exactly what the PDF will show: the same month builder and the
           same slotting the printed page uses. Someone who may edit an
           event may move it here; anyone else gets it to look at. */
        <CalendarPreview
          events={events ?? []}
          canEdit={workspace.canEditAny}
          onSetPriority={movePriority}
        />
      ) : (
        <>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by name, category or place"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select
            value={categoryFilter}
            // Base UI can hand back null (the item was cleared); that means
            // "no filter" here, not "events with no category".
            onValueChange={(v) => setCategoryFilter(v ?? ALL_CATEGORIES)}
          >
            <SelectTrigger
              className="w-[190px]"
              aria-label="Filter by category"
              data-testid="category-filter"
            >
              {/* Base UI renders the VALUE, not the item's text, so the label
                  is worked out here -- otherwise the trigger shows a raw
                  Convex id once a category is picked. */}
              <SelectValue placeholder="All categories">
                {categoryFilterLabel(categoryNames, categoryFilter)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_CATEGORIES}>All categories</SelectItem>
              <SelectItem value={NO_CATEGORY}>No category</SelectItem>
              {(categories ?? []).map((c) => (
                <SelectItem key={c._id} value={c._id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {(search || categoryFilter !== ALL_CATEGORIES) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch("");
                setCategoryFilter(ALL_CATEGORIES);
              }}
            >
              Clear
            </Button>
          )}
        </div>

        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Event</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Where</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {events === undefined ? (
                <TableRow>
                  <TableCell colSpan={6}>
                    <Skeleton className="h-6 w-full" />
                  </TableCell>
                </TableRow>
              ) : visible.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-10 text-center text-sm text-muted-foreground"
                  >
                    {search
                      ? "Nothing matches that."
                      : "No events yet. Add the first one."}
                  </TableCell>
                </TableRow>
              ) : (
                visible.map((event) => (
                  <TableRow key={event._id}>
                    <TableCell className="font-medium">
                      <EventTitle name={event.name} />
                    </TableCell>
                    <TableCell>{formatDate(event.date)}</TableCell>
                    <TableCell>
                      {event.categoryId && categoryNames.has(event.categoryId) ? (
                        <Badge variant="secondary" className="font-normal">
                          {categoryNames.get(event.categoryId)}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {event.location ?? "—"}
                    </TableCell>
                    <TableCell>
                      {event.isApproved === false ? (
                        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-500/20 dark:text-amber-300">
                          Waiting for approval
                        </Badge>
                      ) : (
                        <Badge className="bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-500/20 dark:text-green-300">
                          On the calendar
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {/* The same event again on another day. Offered to
                            anyone who may ADD an event, because that is all
                            it does — the original is not touched, so this
                            needs no edit rights. */}
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Repeat ${plainEventTitle(event.name)} on another date`}
                          data-testid="repeat-event"
                          onClick={() => {
                            setEditing(null);
                            setDuplicating(event);
                            setFormOpen(true);
                          }}
                        >
                          <CopyPlus className="h-4 w-4" />
                        </Button>
                        {canEdit(event) && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Edit ${plainEventTitle(event.name)}`}
                            onClick={() => {
                              setDuplicating(null);
                              setEditing(event);
                              setFormOpen(true);
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                        {canDelete(event) && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${plainEventTitle(event.name)}`}
                            onClick={() => setDeleting(event)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        </>
      )}

      {orgId && (
        <CategoriesPanel
          orgId={orgId}
          canAdd={workspace.canAddCategories}
          canEdit={workspace.canEditCategories}
          canDelete={workspace.canDeleteCategories}
        />
      )}

      {orgId && (
        <EventForm
          open={formOpen}
          onOpenChange={(next) => {
            setFormOpen(next);
            // Forget the copy when the form closes, so the next "Add event"
            // opens blank rather than holding the last thing repeated.
            if (!next) setDuplicating(null);
          }}
          editing={editing}
          duplicating={duplicating}
          calendarEditions={calendarEditions ?? []}
          orgId={orgId}
        />
      )}

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this event?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{deleting?.name}&rdquo; will come off the calendar. Ask
              whoever runs the calendar if you need it back.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!deleting) return;
                try {
                  await softDelete({ id: deleting._id });
                  toast.success("Event deleted");
                } catch (err) {
                  toast.error(
                    err instanceof Error ? err.message : "Couldn't delete it"
                  );
                } finally {
                  setDeleting(null);
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
