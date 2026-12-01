"use client";

import { useForm, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useOrg } from "@/hooks/use-org";
import { eventSchema, type EventFormValues } from "@/lib/validators";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetFooter,
} from "@/components/ui/sheet";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_PRIORITY,
  MAX_PRIORITY,
  MIN_PRIORITY,
  QUICK_PRIORITIES,
  clampPriority,
  priorityOf,
} from "@/lib/events/print-priority";
import { DatePicker } from "@/components/ui/date-picker";
import {
  describeCrowding,
  summariseCrowding,
} from "@/lib/events/crowding";
import { hasTitleMarkup, toggleRegular } from "@/lib/events/title-format";
import { SquarePreview } from "@/components/shared/square-preview";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ImageUpload } from "@/components/shared/image-upload";
import { toast } from "sonner";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { CircleHelp } from "lucide-react";
import {
  EVENT_MONTH_SELECTOR_OPTIONS,
  EVENT_ORDINAL_OPTIONS,
  EVENT_SCHEDULE_TYPES,
  EVENT_WEEKDAY_OPTIONS,
  REPEAT_INTERVAL_OPTIONS,
  type EventScheduleType,
} from "@/lib/events/recurrence";

/**
 * The gap between dates, as a number the schedule can actually use.
 *
 * Anything not a whole number above 1 means "every one", which is the same
 * thing as no interval at all -- so it is stored as nothing rather than as a
 * 1 that has to be read past everywhere else.
 */
function cleanRepeatInterval(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  const whole = Math.round(n);
  if (whole <= 1) return null;
  return Math.min(365, whole);
}

/** How many times to repeat, or null for "until the end date". */
function cleanRepeatCount(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  const whole = Math.round(n);
  if (whole < 1) return null;
  return Math.min(500, whole);
}

/**
 * Sentinel for the "No category" option. Radix Select reads an empty string
 * as "nothing is chosen" and will not render it as a selectable item, so a
 * clear option needs a real value; it is turned back into undefined before
 * anything is saved.
 */
const NONE_VALUE = "__none__";

/**
 * The name to show on the category dropdown for a given id.
 *
 * Exported so it can be tested on its own, and because getting it wrong is
 * invisible until someone looks at the screen: the first version left Base
 * UI to render the value itself, which put the raw Convex document id in
 * front of the user where the category name belonged.
 */
export function categoryLabel(
  categories: { _id: string; name: string }[],
  id: string | undefined | null
): string {
  if (!id || id === NONE_VALUE) return "No category";
  const match = categories.find((c) => c._id === id);
  // An id with no matching category — deleted, or from another org — must
  // still not print the id. "No category" is wrong but harmless; the id is
  // noise nobody can act on.
  return match ? match.name : "No category";
}

// Positions in a printed square are numbers now, not three named bands.
// See convex/printPriority.ts for why it is a number and not a list of five.

const SCHEDULE_HELP = [
  {
    title: "Single-Day Event",
    description:
      "Use this for an event that begins and ends on one date. It can be one-time or yearly.",
    example: "Example: July 4, 2026, or a birthday every July 4.",
    accent: "bg-emerald-50 border-emerald-200",
    icon: "bg-emerald-500 text-white",
    tag: "One date",
  },
  {
    title: "Every day between start and end",
    description:
      "Use this for an event that appears on every date between the start date and end date.",
    example: "Example: A festival from May 10 through May 12.",
    accent: "bg-sky-50 border-sky-200",
    icon: "bg-sky-500 text-white",
    tag: "Every day",
  },
  {
    title: "On selected day(s) of each month",
    description:
      "Use this for day-of-month positions: every, every other, second/fourth, first/third/fifth, first, second, third, fourth, or last.",
    example: "Example: the first day of each month, or the second and fourth day of each month.",
    accent: "bg-amber-50 border-amber-200",
    icon: "bg-amber-500 text-white",
    tag: "Monthly",
  },
  {
    title: "On selected weekday of selected months",
    description:
      "Use this for ordinal weekdays in every, even, or odd months.",
    example: "Example: the second and fourth Monday of every month, or the first Friday of odd months.",
    accent: "bg-fuchsia-50 border-fuchsia-200",
    icon: "bg-fuchsia-500 text-white",
    tag: "Pattern",
  },
  {
    title: "Every day, or every few days",
    description:
      "Use this to repeat on a rhythm of days: every day, every other day, every third day, and so on.",
    example: "Example: every other day through the fair, or every third day of a two-week clinic.",
    accent: "bg-indigo-50 border-indigo-200",
    icon: "bg-indigo-500 text-white",
    tag: "Every N days",
  },
  {
    title: "On chosen weekdays, every week or few weeks",
    description:
      "Use this to pick the days of the week it happens on, and whether it happens every week, every other week, or less often.",
    example: "Example: every Monday, Wednesday and Friday, or every other Tuesday.",
    accent: "bg-rose-50 border-rose-200",
    icon: "bg-rose-500 text-white",
    tag: "Weekdays",
  },
];

const SCHEDULE_DESCRIPTIONS: Record<EventScheduleType, string> = {
  SINGLE_DAY:
    "One date only. Turn on Recurring Yearly if it should repeat on the same month/day every year.",
  DAILY_RANGE:
    "Repeats every day between the selected start and end dates, inclusive.",
  MONTHLY_DAY:
    "Repeats on selected day-of-month positions between the start and end dates.",
  MONTHLY_ORDINAL_WEEKDAY:
    "Repeats on selected weekday positions for every, even, or odd months between the start and end dates.",
  EVERY_N_DAYS:
    "Repeats on a rhythm of days -- every day, every other day, every third day -- counted from the start date.",
  WEEKLY_DAYS:
    "Repeats on the days of the week you choose. It can happen every week, or every second or third week.",
};

interface EventFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: Doc<"events"> | null;
  /**
   * An event to copy. The form opens filled in from it, but saving creates a
   * NEW event rather than changing the one copied — "same thing again, on a
   * different day", which is how a lot of this calendar actually works: the
   * same market, the same meeting, on dates that follow no pattern a
   * repeating rule could express.
   *
   * Ignored when `editing` is set; you cannot edit and copy at once.
   */
  duplicating?: Doc<"events"> | null;
  calendarEditions: Doc<"calendarEditions">[];
  /**
   * Which organisation the event belongs to. The admin screens leave this out
   * and it comes from the signed-in Clerk organisation, as it always has. The
   * events desk passes it, because somebody invited to help with the calendar
   * is deliberately not a member of any organisation and so has none to read.
   */
  orgId?: string;
}

/**
 * The live square, fed by the form.
 *
 * Its own component so the `watch` calls that drive it re-render this and
 * not the whole form on every keystroke.
 */
function SquarePreviewField({
  form,
  orgEvents,
  editingId,
}: {
  form: UseFormReturn<EventFormValues>;
  orgEvents: Doc<"events">[];
  editingId: Id<"events"> | null;
}) {
  const name = form.watch("name") ?? "";
  const description = form.watch("description") ?? "";
  const date = form.watch("startsOn") ?? form.watch("date");
  const priority = form.watch("printPriority");
  const scusd = form.watch("isScusd") ?? false;

  if (!date) {
    return (
      <p className="text-sm text-muted-foreground">
        Pick a date to see how this will look on the printed square.
      </p>
    );
  }

  return (
    <div>
      <p className="mb-2 text-sm font-medium">On the square</p>
      <SquarePreview
        draft={{
          name,
          description,
          date,
          priority: clampPriority(priority),
          scusd,
        }}
        otherEvents={orgEvents}
        editingId={editingId}
      />
    </div>
  );
}

export function EventForm({
  open,
  onOpenChange,
  editing,
  duplicating = null,
  calendarEditions,
  orgId: orgIdProp,
}: EventFormProps) {
  const { orgId: clerkOrgId } = useOrg();
  const orgId = orgIdProp ?? clerkOrgId;
  const create = useMutation(api.events.mutations.create);
  const update = useMutation(api.events.mutations.update);
  const generateUploadUrl = useMutation(api.events.mutations.generateUploadUrl);
  const [isPending, setIsPending] = useState(false);
  const [imageFileId, setImageFileId] = useState<Id<"_storage"> | undefined>();
  const [uploadingImage, setUploadingImage] = useState(false);

  const existingImageUrl = useQuery(
    api.storage.getUrl,
    imageFileId ? { storageId: imageFileId } : "skip"
  );

  // The owner's own event categories — "CSD", "School District" and so on.
  // She creates and renames them under Admin -> Categories; this form only
  // offers what is there.
  const eventCategories =
    useQuery(
      api.categories.queries.list,
      orgId ? { orgId, type: "event" as const } : "skip"
    ) ?? [];

  // The title box itself, so the Regular button can read what is
  // highlighted in it and put the highlight back afterwards.
  const nameInput = useRef<HTMLInputElement | null>(null);

  const form = useForm<EventFormValues>({
    resolver: zodResolver(eventSchema),
    defaultValues: {
      name: "",
      description: "",
      date: Date.now(),
      endDate: undefined,
      scheduleType: "SINGLE_DAY",
      startsOn: Date.now(),
      endsOn: undefined,
      monthlyOrdinal: "FIRST",
      monthlyWeekday: "MONDAY",
      monthlyMonthSelector: "EVERY",
      repeatInterval: 1,
      repeatWeekdays: [],
      repeatCount: undefined,
      skipDates: [],
      printPriority: DEFAULT_PRIORITY,
      isScusd: false,
      isYearly: false,
      calendarEditionIds: [],
      categoryId: undefined,
    },
  });

  const scheduleType = form.watch("scheduleType") ?? "SINGLE_DAY";
  // The year a bare "11/3" should mean: the one already in the form, which
  // is the one being worked on. Falling back to the system year would file
  // next year's events a year early, quietly, every time.
  const watchedStart = form.watch("startsOn");
  // Everything already on this calendar, so the square can show the draft
  // against whatever else lands on that day. Same query the events list
  // uses, so a helper on the events desk gets the same answer they already
  // get everywhere else.
  const orgEvents = useQuery(
    api.events.queries.list,
    orgId ? { orgId } : "skip"
  );
  const assumedYear = watchedStart
    ? new Date(watchedStart).getFullYear()
    : new Date().getFullYear();
  const requiresEndDate = scheduleType !== "SINGLE_DAY";
  const isMonthlySchedule =
    scheduleType === "MONTHLY_DAY" ||
    scheduleType === "MONTHLY_ORDINAL_WEEKDAY";
  const isEveryNDays = scheduleType === "EVERY_N_DAYS";
  const isWeeklyDays = scheduleType === "WEEKLY_DAYS";
  // The two patterns that can stop after a number of times instead of on a
  // date, and the only two that take an interval.
  const isCountable = isEveryNDays || isWeeklyDays;

  // What this repeat is about to do to the printed calendar. Worked out from
  // the form as it stands, against everything already on the calendar --
  // minus the event being edited, which would otherwise compete with itself
  // for its own square and make every date look full.
  const watchedEnd = form.watch("endsOn");
  const watchedInterval = form.watch("repeatInterval");
  const watchedWeekdays = form.watch("repeatWeekdays");
  const watchedCount = form.watch("repeatCount");
  const watchedSkipDates = form.watch("skipDates");
  const watchedOrdinal = form.watch("monthlyOrdinal");
  const watchedMonthlyWeekday = form.watch("monthlyWeekday");
  const watchedMonthSelector = form.watch("monthlyMonthSelector");
  const crowdingWarning = useMemo(() => {
    if (!watchedStart) return null;
    const others = (orgEvents ?? []).filter(
      (event) => event._id !== editing?._id
    );
    try {
      return describeCrowding(
        summariseCrowding({
          draft: {
            date: watchedStart,
            startsOn: watchedStart,
            endsOn: watchedEnd,
            scheduleType,
            monthlyOrdinal: watchedOrdinal,
            monthlyWeekday: watchedMonthlyWeekday,
            monthlyMonthSelector: watchedMonthSelector,
            repeatInterval: watchedInterval,
            repeatWeekdays: watchedWeekdays,
            repeatCount: watchedCount,
            skipDates: watchedSkipDates ?? [],
          },
          existing: others,
          year: assumedYear,
        }),
        { year: assumedYear }
      );
    } catch {
      // A half-typed form is not worth an error dialog.
      return null;
    }
  }, [
    editing?._id,
    orgEvents,
    scheduleType,
    watchedStart,
    watchedEnd,
    watchedInterval,
    watchedWeekdays,
    watchedCount,
    watchedSkipDates,
    watchedOrdinal,
    watchedMonthlyWeekday,
    watchedMonthSelector,
    assumedYear,
  ]);

  // Editing fills the form from the event being changed; copying fills it
  // from the event being repeated. Same fields either way — the difference
  // is only what Save does, further down.
  const source = editing ?? duplicating;

  useEffect(() => {
    if (source) {
      form.reset({
        name: source.name,
        description: source.description ?? "",
        date: source.date,
        endDate: source.endDate,
        scheduleType: source.scheduleType ?? "SINGLE_DAY",
        startsOn: source.startsOn ?? source.date,
        endsOn: source.endsOn ?? source.endDate,
        monthlyOrdinal: source.monthlyOrdinal ?? "FIRST",
        monthlyWeekday: source.monthlyWeekday ?? "MONDAY",
        monthlyMonthSelector: source.monthlyMonthSelector ?? "EVERY",
        repeatInterval: source.repeatInterval ?? 1,
        repeatWeekdays: source.repeatWeekdays ?? [],
        repeatCount: source.repeatCount ?? undefined,
        skipDates: source.skipDates ?? [],
        // Reads the number, falling back to the old band, so opening an
        // event saved before this change shows where it actually prints.
        printPriority: priorityOf(source),
        isScusd: source.isScusd ?? false,
        isYearly: source.isYearly ?? false,
        calendarEditionIds: (source.calendarEditionIds as string[]) ?? [],
        categoryId: (source.categoryId as string | undefined) ?? undefined,
      });
      setImageFileId(source.imageFileId ?? undefined);
    } else {
      form.reset({
        name: "",
        description: "",
        date: Date.now(),
        endDate: undefined,
        scheduleType: "SINGLE_DAY",
        startsOn: Date.now(),
        endsOn: undefined,
        monthlyOrdinal: "FIRST",
        monthlyWeekday: "MONDAY",
        monthlyMonthSelector: "EVERY",
        repeatInterval: 1,
        repeatWeekdays: [],
        repeatCount: undefined,
        skipDates: [],
        printPriority: DEFAULT_PRIORITY,
        isScusd: false,
        isYearly: false,
        calendarEditionIds: [],
        categoryId: undefined,
      });
      setImageFileId(undefined);
    }
  }, [source, form]);

  const handleImageUpload = useCallback(
    async (file: File) => {
      setUploadingImage(true);
      try {
        const url = await generateUploadUrl(
          orgIdProp ? { orgId: orgIdProp } : {}
        );
        const result = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": file.type },
          body: file,
        });
        const { storageId } = await result.json();
        setImageFileId(storageId as Id<"_storage">);
      } catch {
        toast.error("Failed to upload image");
      } finally {
        setUploadingImage(false);
      }
    },
    [generateUploadUrl, orgIdProp]
  );

  const onSubmit = async (values: EventFormValues) => {
    if (!orgId) return;
    setIsPending(true);
    try {
      const payload = {
        scheduleType: values.scheduleType ?? "SINGLE_DAY",
        startsOn: values.startsOn ?? values.date,
        endsOn:
          values.scheduleType && values.scheduleType !== "SINGLE_DAY"
            ? values.endsOn ?? values.endDate
            : undefined,
        monthlyOrdinal: isMonthlySchedule
          ? values.monthlyOrdinal ?? "FIRST"
          : undefined,
        monthlyWeekday:
          values.scheduleType === "MONTHLY_ORDINAL_WEEKDAY"
            ? values.monthlyWeekday
            : undefined,
        monthlyMonthSelector:
          values.scheduleType === "MONTHLY_ORDINAL_WEEKDAY"
            ? values.monthlyMonthSelector ?? "EVERY"
            : undefined,
        // null, not undefined, for every one of these -- same reason as
        // categoryId below. An argument passed as undefined never reaches the
        // mutation, so changing a repeating event back to a single day would
        // leave its interval, its weekdays and its skipped dates behind, and
        // the calendar would go on repeating an event the form says happens
        // once. null is what actually clears a field.
        repeatInterval: isCountable
          ? cleanRepeatInterval(values.repeatInterval)
          : null,
        repeatWeekdays:
          values.scheduleType === "WEEKLY_DAYS"
            ? values.repeatWeekdays ?? []
            : null,
        repeatCount: isCountable
          ? cleanRepeatCount(values.repeatCount)
          : null,
        // Skipped dates survive every repeating pattern, but not a switch
        // back to a single date, where there is nothing left to skip.
        skipDates:
          values.scheduleType && values.scheduleType !== "SINGLE_DAY"
            ? (values.skipDates ?? []).slice().sort((a, b) => a - b)
            : null,
        name: values.name,
        description: values.description || undefined,
        date: values.startsOn ?? values.date,
        endDate:
          values.scheduleType === "DAILY_RANGE"
            ? values.endsOn ?? values.endDate
            : undefined,
        printPriority: clampPriority(values.printPriority),
        isScusd: values.isScusd ?? false,
        isYearly:
          values.scheduleType === "MONTHLY_DAY" ||
          values.scheduleType === "MONTHLY_ORDINAL_WEEKDAY"
            ? true
            : values.isYearly || undefined,
        calendarEditionIds:
          values.calendarEditionIds && values.calendarEditionIds.length > 0
            ? (values.calendarEditionIds as Id<"calendarEditions">[])
            : undefined,
        // null, not undefined, when nothing is chosen. An argument passed as
        // undefined never reaches the mutation, so the patch would leave the
        // old category in place and "No category" would quietly do nothing.
        // null is the explicit "clear it" signal. (There is a test for this.)
        categoryId: (values.categoryId || null) as Id<"categories"> | null,
        imageFileId,
      };

      if (editing) {
        await update({ id: editing._id, ...payload });
      } else {
        await create({ orgId, ...payload });
      }
      toast.success(
        editing ? "Event saved" : duplicating ? "Event repeated" : "Event saved"
      );
      onOpenChange(false);
      form.reset();
    } catch {
      toast.error("Failed to save event");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="sm:max-w-2xl overflow-y-auto border-l-4 border-l-emerald-500 bg-gradient-to-br from-background via-background to-emerald-50/40 p-0 dark:to-emerald-950/20"
      >
        <SheetHeader className="bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 px-6 py-5 text-white shadow-sm">
          <SheetTitle
            className="text-xl font-semibold tracking-tight text-white"
            data-testid="event-form-title"
          >
            {editing ? "Edit" : duplicating ? "Repeat" : "New"} Event
          </SheetTitle>
          <p className="mt-1 text-sm text-white/80">
            {duplicating
              ? /* Said plainly, because the form looks exactly like editing
                   the original and the one thing somebody must not believe
                   is that they are changing it. */
                `Everything is filled in from "${duplicating.name}". Change the date — and anything else you like — and save it as a new event. The original is untouched.`
              : "Plan a one-off date or a repeating pattern that rolls across the calendar year."}
          </p>
        </SheetHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-col gap-6 px-6 pb-6 pt-4"
          >
            <div className="space-y-4 rounded-lg border bg-card/80 p-5 shadow-sm">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => {
                  const marked = hasTitleMarkup(field.value ?? "");
                  return (
                    <FormItem>
                      <div className="flex items-center justify-between gap-2">
                        <FormLabel>Name</FormLabel>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="title-regular-button"
                          onClick={() => {
                            const box = nameInput.current;
                            if (!box) return;
                            const next = toggleRegular(
                              box.value,
                              box.selectionStart ?? 0,
                              box.selectionEnd ?? 0
                            );
                            if (next.name === box.value) {
                              toast.error(
                                "Highlight the words that should not be bold, then click Regular."
                              );
                              return;
                            }
                            field.onChange(next.name);
                            // Put the highlight back on the same words, so
                            // she can see what changed and click again to
                            // undo it. After the re-render, hence the frame.
                            requestAnimationFrame(() => {
                              box.focus();
                              box.setSelectionRange(
                                next.selectionStart,
                                next.selectionEnd
                              );
                            });
                          }}
                        >
                          Regular
                        </Button>
                      </div>
                      <FormControl>
                        <Input
                          placeholder="Event name"
                          {...field}
                          ref={(element) => {
                            field.ref(element);
                            nameInput.current = element;
                          }}
                        />
                      </FormControl>
                      <FormDescription>
                        The name prints in bold, and anything after a
                        &ldquo;&nbsp;-&nbsp;&rdquo; prints regular on its own
                        &mdash; <strong>Elk Grove Chamber Business Mixer
                        -</strong> elkgroveca.com. To take some other part of
                        a name out of the bold, highlight it and click
                        Regular; it shows as ~tildes~ in the box and the
                        tildes are not printed.
                        {marked ? (
                          <>
                            {" "}
                            <span data-testid="title-markup-note">
                              You have marked part of this name by hand, so
                              the dash rule is left alone for it. The square
                              below shows how it will look.
                            </span>
                          </>
                        ) : null}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  );
                }}
              />
              <FormField
                control={form.control}
                name="categoryId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Category</FormLabel>
                    <FormControl>
                      {/* NONE_VALUE rather than "": Radix Select reads an
                          empty string as "nothing chosen" and will not render
                          it as a selectable item, so a literal sentinel is
                          needed for the clear option. Translated back to
                          undefined on change. */}
                      <Select
                        value={field.value ?? NONE_VALUE}
                        onValueChange={(v) =>
                          field.onChange(v === NONE_VALUE ? undefined : v)
                        }
                      >
                        <SelectTrigger data-testid="event-category">
                          {/* The label has to be worked out here.
                              This is Base UI, not Radix: its Select.Value
                              renders the VALUE, so leaving it to its own
                              devices put the raw Convex document id on
                              screen — "k57b2x9..." where the category name
                              should be. Every other select in this codebase
                              resolves its own label for the same reason. */}
                          <SelectValue placeholder="No category">
                            {categoryLabel(eventCategories, field.value)}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE_VALUE}>No category</SelectItem>
                          {eventCategories.map((c) => (
                            <SelectItem key={c._id} value={c._id}>
                              {c.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormControl>
                    <FormDescription>
                      {eventCategories.length === 0
                        ? "No event categories yet — add them under Categories, then come back and file this event under one."
                        : "Groups this event on the website so visitors can filter by it. Add or rename categories under Categories."}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Description</FormLabel>
                    <FormControl>
                      <Textarea placeholder="Event description..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {/* Event image upload temporarily hidden — re-enable when ready.
              <div className="space-y-1">
                <Label>Event Image</Label>
                <ImageUpload
                  preset="event"
                  onUpload={handleImageUpload}
                  onRemove={() => setImageFileId(undefined)}
                  currentImageUrl={existingImageUrl ?? null}
                  uploading={uploadingImage}
                />
              </div>
              */}
              <FormField
                control={form.control}
                name="scheduleType"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center gap-2">
                      <FormLabel>Schedule</FormLabel>
                      <Dialog>
                        <DialogTrigger render={<Button type="button" variant="ghost" size="icon-sm" />}>
                          <CircleHelp className="size-4" />
                          <span className="sr-only">Open schedule help</span>
                        </DialogTrigger>
                        <DialogContent className="max-w-2xl overflow-hidden p-0">
                          <DialogHeader className="bg-gradient-to-r from-cyan-600 via-blue-600 to-fuchsia-600 px-6 py-5 text-white">
                            <DialogTitle className="text-white">
                              Schedule Types
                            </DialogTitle>
                            <DialogDescription className="text-white/85">
                              Choose the pattern that matches how the event
                              should appear on calendars and exports.
                            </DialogDescription>
                          </DialogHeader>
                          <div className="grid gap-3 p-6 sm:grid-cols-2">
                            {SCHEDULE_HELP.map((item) => (
                              <div
                                key={item.title}
                                className={`rounded-lg border p-4 shadow-sm ${item.accent}`}
                              >
                                <div className="flex items-start gap-3">
                                  <div
                                    className={`flex size-10 shrink-0 items-center justify-center rounded-md text-sm font-bold ${item.icon}`}
                                  >
                                    {item.title.charAt(0)}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <h3 className="text-sm font-semibold text-slate-950">
                                        {item.title}
                                      </h3>
                                      <span className="rounded-full bg-white/80 px-2 py-0.5 text-xs font-medium text-slate-700">
                                        {item.tag}
                                      </span>
                                    </div>
                                    <p className="mt-2 text-sm leading-5 text-slate-700">
                                      {item.description}
                                    </p>
                                  </div>
                                </div>
                                <p className="mt-3 rounded-md bg-white/75 px-3 py-2 text-sm text-slate-800">
                                  {item.example}
                                </p>
                              </div>
                            ))}
                          </div>
                        </DialogContent>
                      </Dialog>
                    </div>
                    <FormControl>
                      <Select
                        value={field.value ?? "SINGLE_DAY"}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue>
                            {EVENT_SCHEDULE_TYPES.find(
                              (option) => option.value === field.value
                            )?.label ?? "Single-Day Event"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {EVENT_SCHEDULE_TYPES.map((option) => (
                            <SelectItem
                              key={option.value}
                              value={option.value}
                            >
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormControl>
                    <FormDescription>
                      {SCHEDULE_DESCRIPTIONS[field.value ?? "SINGLE_DAY"]}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div
                className={
                  requiresEndDate
                    ? "grid grid-cols-1 sm:grid-cols-2 gap-4"
                    : "grid grid-cols-1 gap-4"
                }
              >
                <FormField
                  control={form.control}
                  name="startsOn"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {requiresEndDate ? "Start Date" : "Date"}
                      </FormLabel>
                      <FormControl>
                        <DatePicker
                          value={field.value}
                          onChange={field.onChange}
                          placeholder="Type a date, or use the calendar"
                          buttonClassName="w-full"
                          // Typing "11/3" while arranging next year's
                          // calendar means next year, not this one.
                          assumeYear={assumedYear}
                          hideClear
                          toDate={
                            requiresEndDate && form.getValues("endsOn")
                              ? new Date(form.getValues("endsOn") as number)
                              : undefined
                          }
                        />
                      </FormControl>
                      <FormDescription>
                        {scheduleType === "SINGLE_DAY"
                          ? "The event date. For yearly events, only the month and day are reused."
                          : "The first date this repeating pattern can appear."}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {requiresEndDate && (
                  <FormField
                    control={form.control}
                    name="endsOn"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>End Date</FormLabel>
                        <FormControl>
                          <DatePicker
                            value={field.value}
                            onChange={field.onChange}
                            placeholder="Type a date, or use the calendar"
                            buttonClassName="w-full"
                            assumeYear={assumedYear}
                            fromDate={
                              form.getValues("startsOn")
                                ? new Date(form.getValues("startsOn") as number)
                                : undefined
                            }
                          />
                        </FormControl>
                        <FormDescription>
                          The final date this repeating pattern can appear.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </div>
              {isMonthlySchedule && (
                <FormField
                  control={form.control}
                  name="monthlyOrdinal"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Repeat On</FormLabel>
                      <FormControl>
                        <Select
                          value={field.value ?? "FIRST"}
                          onValueChange={field.onChange}
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue>
                              {EVENT_ORDINAL_OPTIONS.find(
                                (option) => option.value === field.value
                              )?.label ?? "first"}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {EVENT_ORDINAL_OPTIONS.map((option) => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </FormControl>
                      <FormDescription>
                        For monthly day schedules, this means day-of-month
                        positions. For monthly weekday schedules, this means
                        weekday occurrence positions.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              {scheduleType === "MONTHLY_ORDINAL_WEEKDAY" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="monthlyWeekday"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Weekday</FormLabel>
                        <FormControl>
                          <Select
                            value={field.value ?? "MONDAY"}
                            onValueChange={field.onChange}
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue>
                                {EVENT_WEEKDAY_OPTIONS.find(
                                  (option) => option.value === field.value
                                )?.label ?? "Monday"}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {EVENT_WEEKDAY_OPTIONS.map((option) => (
                                <SelectItem
                                  key={option.value}
                                  value={option.value}
                                >
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="monthlyMonthSelector"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Months</FormLabel>
                        <FormControl>
                          <Select
                            value={field.value ?? "EVERY"}
                            onValueChange={field.onChange}
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue>
                                {EVENT_MONTH_SELECTOR_OPTIONS.find(
                                  (option) => option.value === field.value
                                )?.label ?? "every"}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {EVENT_MONTH_SELECTOR_OPTIONS.map((option) => (
                                <SelectItem
                                  key={option.value}
                                  value={option.value}
                                >
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              )}
              {isEveryNDays && (
                <FormField
                  control={form.control}
                  name="repeatInterval"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>How often</FormLabel>
                      <FormControl>
                        <div className="flex flex-wrap items-center gap-2">
                          {REPEAT_INTERVAL_OPTIONS.map((option) => (
                            <Button
                              key={option}
                              type="button"
                              variant={
                                (field.value ?? 1) === option
                                  ? "default"
                                  : "outline"
                              }
                              size="sm"
                              onClick={() => field.onChange(option)}
                            >
                              {option === 1
                                ? "Every day"
                                : option === 2
                                  ? "Every other day"
                                  : `Every ${option} days`}
                            </Button>
                          ))}
                          <div className="flex items-center gap-2">
                            <span className="text-sm text-muted-foreground">
                              or every
                            </span>
                            <Input
                              type="number"
                              min={1}
                              max={365}
                              className="w-20"
                              aria-label="Repeat every this many days"
                              value={field.value ?? 1}
                              onChange={(event) =>
                                field.onChange(
                                  event.target.value === ""
                                    ? 1
                                    : Number(event.target.value)
                                )
                              }
                            />
                            <span className="text-sm text-muted-foreground">
                              days
                            </span>
                          </div>
                        </div>
                      </FormControl>
                      <FormDescription>
                        Counted from the start date, so the rhythm carries on
                        through the end of a month and into the next year.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              {isWeeklyDays && (
                <div className="space-y-4">
                  <FormField
                    control={form.control}
                    name="repeatWeekdays"
                    render={({ field }) => {
                      const chosen = field.value ?? [];
                      return (
                        <FormItem>
                          <FormLabel>Which days of the week</FormLabel>
                          <FormControl>
                            <div className="flex flex-wrap gap-3">
                              {EVENT_WEEKDAY_OPTIONS.map((option) => (
                                <label
                                  key={option.value}
                                  className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                                >
                                  <Checkbox
                                    checked={chosen.includes(option.value)}
                                    onCheckedChange={(checked) =>
                                      field.onChange(
                                        checked
                                          ? [...chosen, option.value]
                                          : chosen.filter(
                                              (day) => day !== option.value
                                            )
                                      )
                                    }
                                  />
                                  {option.label}
                                </label>
                              ))}
                            </div>
                          </FormControl>
                          <FormDescription>
                            Pick as many as you need. Monday, Wednesday and
                            Friday is three choices, not three events.
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      );
                    }}
                  />
                  <FormField
                    control={form.control}
                    name="repeatInterval"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>How often</FormLabel>
                        <FormControl>
                          <div className="flex flex-wrap items-center gap-2">
                            {REPEAT_INTERVAL_OPTIONS.map((option) => (
                              <Button
                                key={option}
                                type="button"
                                variant={
                                  (field.value ?? 1) === option
                                    ? "default"
                                    : "outline"
                                }
                                size="sm"
                                onClick={() => field.onChange(option)}
                              >
                                {option === 1
                                  ? "Every week"
                                  : option === 2
                                    ? "Every other week"
                                    : `Every ${option} weeks`}
                              </Button>
                            ))}
                          </div>
                        </FormControl>
                        <FormDescription>
                          Counted from the week of the start date. Every other
                          week stays fortnightly all year, which is not the
                          same as the second and fourth week of each month.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              )}
              {isCountable && (
                <FormField
                  control={form.control}
                  name="repeatCount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Stop after a number of times</FormLabel>
                      <FormControl>
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            min={1}
                            max={500}
                            className="w-24"
                            placeholder="Any"
                            aria-label="Stop after this many times"
                            value={field.value ?? ""}
                            onChange={(event) =>
                              field.onChange(
                                event.target.value === ""
                                  ? undefined
                                  : Number(event.target.value)
                              )
                            }
                          />
                          <span className="text-sm text-muted-foreground">
                            times
                          </span>
                          {field.value ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => field.onChange(undefined)}
                            >
                              Clear
                            </Button>
                          ) : null}
                        </div>
                      </FormControl>
                      <FormDescription>
                        Leave this empty to repeat until the end date. A
                        skipped date does not use up one of the times.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              {requiresEndDate && (
                <FormField
                  control={form.control}
                  name="skipDates"
                  render={({ field }) => {
                    const skipped = (field.value ?? [])
                      .slice()
                      .sort((a, b) => a - b);
                    return (
                      <FormItem>
                        <FormLabel>Skip these dates</FormLabel>
                        <FormControl>
                          <div className="space-y-2 sm:max-w-sm">
                            <DatePicker
                              key={`skip-${skipped.length}`}
                              value={undefined}
                              onChange={(value) => {
                                if (!value) return;
                                const day = new Date(value);
                                const atMidnight = new Date(
                                  day.getFullYear(),
                                  day.getMonth(),
                                  day.getDate()
                                ).getTime();
                                if (skipped.includes(atMidnight)) return;
                                field.onChange([...skipped, atMidnight]);
                              }}
                              placeholder="Add a date to skip"
                              buttonClassName="w-full"
                              assumeYear={assumedYear}
                              hideClear
                            />
                            {skipped.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {skipped.map((day) => (
                                  <Button
                                    key={day}
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      field.onChange(
                                        skipped.filter((kept) => kept !== day)
                                      )
                                    }
                                  >
                                    {new Date(day).toLocaleDateString("en-US", {
                                      month: "short",
                                      day: "numeric",
                                      year: "numeric",
                                    })}
                                    <span aria-hidden className="ml-2">
                                      &times;
                                    </span>
                                    <span className="sr-only">
                                      Stop skipping this date
                                    </span>
                                  </Button>
                                ))}
                              </div>
                            )}
                          </div>
                        </FormControl>
                        <FormDescription>
                          For a holiday or a week off. The repeat carries on
                          either side of it. Click a date to put it back.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />
              )}
              {crowdingWarning && (
                <div
                  data-testid="crowding-warning"
                  className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  <p className="font-medium">Before you save</p>
                  <p>{crowdingWarning}</p>
                </div>
              )}
              {/*
                Where this event sits in the printed calendar square, and
                whether it prints red.

                The Start Time and End Time fields used to be here. They came
                out because they were never printed and were cluttering the
                form Joyce fills in for every date. Times a member of the
                public submits with their own event are untouched, and still
                show on the website.
              */}
              <div className="rounded-md border p-4 space-y-4">
                <div>
                  <p className="text-sm font-medium">On the printed calendar</p>
                  <p className="text-sm text-muted-foreground">
                    The name prints in bold, the description underneath it in
                    regular.
                  </p>
                </div>

                {/* The square itself, while you type. Built by the same
                    functions that build the PDF, at the printed square's own
                    proportions, with whatever else is on that day already in
                    it. Saving and downloading a calendar to find out whether
                    something fits was the long way round. */}
                <SquarePreviewField
                  form={form}
                  orgEvents={orgEvents ?? []}
                  editingId={editing?._id ?? null}
                />

                <FormField
                  control={form.control}
                  name="printPriority"
                  render={({ field }) => {
                    const current = clampPriority(field.value);
                    return (
                      <FormItem>
                        <FormLabel>Position in the square</FormLabel>
                        <FormControl>
                          <div className="flex flex-wrap items-center gap-2">
                            {QUICK_PRIORITIES.map((n) => (
                              <Button
                                key={n}
                                type="button"
                                variant={current === n ? "default" : "outline"}
                                size="sm"
                                className="w-9"
                                aria-pressed={current === n}
                                aria-label={`Position ${n}`}
                                onClick={() => field.onChange(n)}
                              >
                                {n}
                              </Button>
                            ))}
                            {/* Five buttons and a box, not six buttons. A
                                crowded day can need a seventh position and a
                                fixed row of buttons would have meant saying
                                no on exactly the days that need the most
                                arranging. */}
                            <Input
                              type="number"
                              min={MIN_PRIORITY}
                              max={MAX_PRIORITY}
                              value={current}
                              aria-label="Position in the square"
                              onChange={(e) =>
                                field.onChange(clampPriority(e.target.value))
                              }
                              className="h-8 w-20"
                            />
                          </div>
                        </FormControl>
                        <p className="text-sm text-muted-foreground">
                          1 prints at the top of the square, 2 under it, down
                          to the bottom. A square holds five positions; go
                          higher than 5 on a busy day and that square makes
                          room. Two events on the same number print one under
                          the other, in the order they were added.
                        </p>
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />

                <FormField
                  control={form.control}
                  name="isScusd"
                  render={({ field }) => (
                    <FormItem className="flex items-start gap-3">
                      <FormControl>
                        <Checkbox
                          id="isScusd"
                          checked={field.value ?? false}
                          onCheckedChange={(v) => field.onChange(v === true)}
                        />
                      </FormControl>
                      <div>
                        <FormLabel htmlFor="isScusd">
                          School district date — print in red
                        </FormLabel>
                        <p className="text-sm text-muted-foreground">
                          The name and the description both print red, so
                          families can pick school dates out of a full square.
                        </p>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              {scheduleType === "SINGLE_DAY" && (
                <FormField
                  control={form.control}
                  name="isYearly"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-3">
                      <FormControl>
                        <Switch
                          checked={field.value ?? false}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                      <FormLabel className="mt-0!">Recurring Yearly</FormLabel>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>

            {calendarEditions.length > 0 && (
              <div className="space-y-4 rounded-lg border border-teal-200 bg-teal-50/50 p-5 shadow-sm dark:border-teal-900/40 dark:bg-teal-950/20">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-2 w-2 rounded-full bg-teal-500" />
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-teal-900 dark:text-teal-100">
                    Calendar Editions
                  </h3>
                </div>
                <FormField
                  control={form.control}
                  name="calendarEditionIds"
                  render={({ field }) => {
                    const chosen: string[] = field.value ?? [];
                    const allChosen =
                      calendarEditions.length > 0 &&
                      calendarEditions.every((e) => chosen.includes(e._id));
                    return (
                    <FormItem>
                      {/* Most events go in every edition, and ticking eight
                          boxes one at a time for each of them was the job.
                          One button, and it turns into "Clear all" once
                          everything is on, so the same button undoes it. */}
                      <div className="flex items-center gap-3 pb-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="toggle-all-editions"
                          onClick={() =>
                            field.onChange(
                              allChosen
                                ? []
                                : calendarEditions.map((e) => e._id)
                            )
                          }
                        >
                          {allChosen ? "Clear all" : "Select all"}
                        </Button>
                        <span
                          className="text-sm text-muted-foreground"
                          data-testid="editions-chosen-count"
                        >
                          {chosen.length} of {calendarEditions.length} selected
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {calendarEditions.map((edition) => {
                            const checked = (field.value ?? []).includes(
                              edition._id
                            );
                            return (
                              <div
                                key={edition._id}
                                className="flex items-center gap-2"
                              >
                                <Checkbox
                                  id={`edition-${edition._id}`}
                                  checked={checked}
                                  onCheckedChange={(val) => {
                                    const current = field.value ?? [];
                                    if (val) {
                                      field.onChange([...current, edition._id]);
                                    } else {
                                      field.onChange(
                                        current.filter(
                                          (id: string) => id !== edition._id
                                        )
                                      );
                                    }
                                  }}
                                />
                                <Label
                                htmlFor={`edition-${edition._id}`}
                                className="cursor-pointer text-sm font-medium"
                              >
                                {edition.name}
                              </Label>
                            </div>
                          );
                        })}
                      </div>
                      <FormDescription>
                        Select one or more calendar editions where this event should appear.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                    );
                  }}
                />
              </div>
            )}

            <SheetFooter className="border-t border-border/60 bg-background/80 px-0 pt-4">
              <Button
                type="submit"
                disabled={isPending}
                size="lg"
                className="w-full bg-emerald-600 font-semibold hover:bg-emerald-700"
              >
                {isPending
                  ? "Saving..."
                  : duplicating
                    ? "Save as a new event"
                    : "Save Event"}
              </Button>
            </SheetFooter>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  );
}
