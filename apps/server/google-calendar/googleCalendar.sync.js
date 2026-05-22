import { pool } from "../db/pool.js";
import {
  createGoogleCalendar,
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  listGoogleCalendarEvents,
  listOwnedGoogleCalendars,
  updateGoogleCalendar,
  updateGoogleCalendarEvent,
} from "./googleCalendar.api.js";
import { buildGoogleCalendarEvent } from "./googleCalendar.events.js";
import { getStoredToken } from "./googleCalendar.tokens.js";

const {
  GOOGLE_CALENDAR_SUMMARY = "Waddell Sound & Lights",
  GOOGLE_CALENDAR_RECONCILE_TIME_MIN = "1970-01-01T00:00:00.000Z",
} = process.env;

const GOOGLE_CALENDAR_DESCRIPTION = "Managed by Waddell Sound & Lights. Make schedule changes in the app, then sync Google Calendar.";

function managedGoogleCalendarFields() {
  return {
    summary: GOOGLE_CALENDAR_SUMMARY,
    description: GOOGLE_CALENDAR_DESCRIPTION,
  };
}

async function storeUserCalendar(userId, calendar) {
  await pool.query(
    `
      update user_google_calendar_tokens
      set
        calendar_id = $2,
        calendar_summary = $3,
        updated_at = now()
      where user_id = $1
    `,
    [userId, calendar.id, calendar.summary || GOOGLE_CALENDAR_SUMMARY]
  );
}

async function clearGoogleCalendarSyncFields(calendarId = null) {
  await pool.query(
    `
      update show_schedule_items
      set
        google_calendar_id = null,
        google_event_id = null,
        google_event_html_link = null,
        google_synced_at = null,
        updated_at = now()
      where (
          google_calendar_id is not null
          or google_event_id is not null
          or google_event_html_link is not null
          or google_synced_at is not null
        )
        and ($1::text is null or google_calendar_id = $1)
    `,
    [calendarId]
  );
}

function findSyncCalendar(calendarList) {
  return (calendarList.items ?? []).find((calendar) => (
    calendar.summary === GOOGLE_CALENDAR_SUMMARY
  ));
}

async function createAndStoreUserCalendar(userId, staleCalendarId = null) {
  const createdCalendar = await createGoogleCalendar(userId, managedGoogleCalendarFields());

  await storeUserCalendar(userId, createdCalendar);
  await clearGoogleCalendarSyncFields(staleCalendarId);

  return {
    id: createdCalendar.id,
    summary: createdCalendar.summary || GOOGLE_CALENDAR_SUMMARY,
  };
}

export async function ensureUserCalendar(userId) {
  const token = await getStoredToken(userId);
  const calendarList = await listOwnedGoogleCalendars(userId);
  const storedCalendar = token?.calendar_id
    ? (calendarList.items ?? []).find((calendar) => calendar.id === token.calendar_id)
    : null;

  if (storedCalendar?.summary === GOOGLE_CALENDAR_SUMMARY) {
    const calendar = await updateGoogleCalendar(
      userId,
      storedCalendar.id,
      managedGoogleCalendarFields()
    );
    await storeUserCalendar(userId, calendar);

    return {
      id: calendar.id,
      summary: calendar.summary || GOOGLE_CALENDAR_SUMMARY,
    };
  }

  const existingCalendar = findSyncCalendar(calendarList);

  if (existingCalendar?.id) {
    const calendar = await updateGoogleCalendar(
      userId,
      existingCalendar.id,
      managedGoogleCalendarFields()
    );
    await storeUserCalendar(userId, calendar);
    if (token?.calendar_id && token.calendar_id !== existingCalendar.id) {
      await clearGoogleCalendarSyncFields(token.calendar_id);
    }

    return {
      id: calendar.id,
      summary: calendar.summary || GOOGLE_CALENDAR_SUMMARY,
    };
  }

  return createAndStoreUserCalendar(userId, token?.calendar_id ?? null);
}

export async function listExistingGoogleCalendarEventIds(userId, calendarId) {
  const eventIds = new Set();
  const events = [];
  let pageToken = null;

  do {
    const response = await listGoogleCalendarEvents(userId, calendarId, {
      maxResults: "2500",
      showDeleted: "false",
      timeMin: GOOGLE_CALENDAR_RECONCILE_TIME_MIN,
      ...(pageToken ? { pageToken } : {}),
    });

    for (const event of response.items ?? []) {
      if (event.id && event.status !== "cancelled") {
        eventIds.add(event.id);
        events.push(event);
      }
    }

    pageToken = response.nextPageToken ?? null;
  } while (pageToken);

  eventIds.events = events;
  return eventIds;
}

function calendarEventStart(event) {
  return event.start?.dateTime || event.start?.date || "";
}

function calendarEventEnd(event) {
  return event.end?.dateTime || event.end?.date || "";
}

function normalizeCalendarDateTime(value) {
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function dedupeKeyForEvent(event) {
  return [
    event.summary || "",
    normalizeCalendarDateTime(calendarEventStart(event)),
    normalizeCalendarDateTime(calendarEventEnd(event)),
    event.location || "",
  ].join("\u001f");
}

function dedupeKeyForScheduleEvent(event) {
  return [
    event.summary || "",
    normalizeCalendarDateTime(event.start?.dateTime || event.start?.date),
    normalizeCalendarDateTime(event.end?.dateTime || event.end?.date),
    event.location || "",
  ].join("\u001f");
}

function chooseCanonicalDuplicateEvent(events, preferredEventId = null) {
  if (preferredEventId) {
    const preferredEvent = events.find((event) => event.id === preferredEventId);
    if (preferredEvent) return preferredEvent;
  }

  return [...events].sort((left, right) => {
    const leftCreated = new Date(left.created || 0).getTime();
    const rightCreated = new Date(right.created || 0).getTime();
    return leftCreated - rightCreated;
  })[0];
}

async function deleteDuplicateGoogleCalendarEvents(userId, calendarId, duplicateEvents) {
  const deleted = [];

  for (const event of duplicateEvents) {
    try {
      await deleteGoogleCalendarEvent(userId, calendarId, event.id);
    } catch (err) {
      if (err.statusCode !== 404 && err.statusCode !== 410) {
        throw err;
      }
    }

    deleted.push(event.id);
  }

  return deleted;
}

async function storeExistingGoogleCalendarEvent(calendarId, item, calendarEvent) {
  await pool.query(
    `
      update show_schedule_items
      set
        google_calendar_id = $2,
        google_event_id = $3,
        google_event_html_link = $4,
        google_synced_at = now(),
        updated_at = now()
      where id = $1
    `,
    [item.id, calendarId, calendarEvent.id, calendarEvent.htmlLink ?? null]
  );
}

function googleEventFromScheduleEvent(calendarEvent, scheduleEvent) {
  return {
    id: calendarEvent.google_event_id || calendarEvent.id,
    htmlLink: calendarEvent.html_link || calendarEvent.htmlLink || null,
    summary: scheduleEvent.summary || "",
    start: scheduleEvent.start,
    end: scheduleEvent.end,
    location: scheduleEvent.location || "",
  };
}

function rememberGoogleCalendarEvent(eventsByDedupeKey, scheduleEvent, calendarEvent) {
  const key = dedupeKeyForScheduleEvent(scheduleEvent);
  const events = eventsByDedupeKey.get(key) ?? [];
  const rememberedEvent = googleEventFromScheduleEvent(calendarEvent, scheduleEvent);

  if (!events.some((event) => event.id === rememberedEvent.id)) {
    events.push(rememberedEvent);
  }

  eventsByDedupeKey.set(key, events);
}

async function createAndStoreGoogleCalendarEvent(userId, calendarId, item, event) {
  const calendarEvent = await createGoogleCalendarEvent(userId, calendarId, event);

  await pool.query(
    `
      update show_schedule_items
      set
        google_calendar_id = $2,
        google_event_id = $3,
        google_event_html_link = $4,
        google_synced_at = now(),
        updated_at = now()
      where id = $1
    `,
    [item.id, calendarId, calendarEvent.id, calendarEvent.htmlLink ?? null]
  );

  return {
    schedule_item_id: item.id,
    google_event_id: calendarEvent.id,
    html_link: calendarEvent.htmlLink ?? null,
  };
}

export async function syncScheduleItemsToGoogleCalendar(
  userId,
  show,
  {
    deletedScheduleItems = [],
    calendar: providedCalendar = null,
    existingGoogleEventIds = null,
  } = {}
) {
  const token = await getStoredToken(userId);
  const scheduleItems = (show.schedule_items ?? []).filter((item) => (
    item.starts_at && item.ends_at
  ));
  const hasCalendarWork = deletedScheduleItems.length > 0 || scheduleItems.length > 0;

  if (!token || !hasCalendarWork) {
    return { skipped: true, created: [], updated: [], deleted: [], deduped: [], recreated: [] };
  }

  const calendar = providedCalendar ?? await ensureUserCalendar(userId);
  const googleEventIds = existingGoogleEventIds
    ?? await listExistingGoogleCalendarEventIds(userId, calendar.id);
  const created = [];
  const updated = [];
  const deleted = [];
  const deduped = [];
  const recreated = [];
  const eventsByDedupeKey = new Map();

  for (const googleEvent of googleEventIds.events ?? []) {
    const key = dedupeKeyForEvent(googleEvent);
    const events = eventsByDedupeKey.get(key) ?? [];
    events.push(googleEvent);
    eventsByDedupeKey.set(key, events);
  }

  for (const item of deletedScheduleItems) {
    if (!item.google_event_id) continue;

    const calendarId = item.google_calendar_id || calendar.id;

    try {
      await deleteGoogleCalendarEvent(userId, calendarId, item.google_event_id);
    } catch (err) {
      if (err.statusCode !== 404 && err.statusCode !== 410) {
        throw err;
      }
    }

    deleted.push({
      schedule_item_id: item.id,
      google_event_id: item.google_event_id,
    });
    googleEventIds.delete(item.google_event_id);
  }

  for (const item of scheduleItems) {
    const event = buildGoogleCalendarEvent(show, item);
    const matchingGoogleEvents = eventsByDedupeKey.get(dedupeKeyForScheduleEvent(event)) ?? [];

    if (matchingGoogleEvents.length > 1) {
      const canonicalEvent = chooseCanonicalDuplicateEvent(matchingGoogleEvents, item.google_event_id);
      const duplicateEvents = matchingGoogleEvents.filter((googleEvent) => (
        googleEvent.id !== canonicalEvent.id
      ));
      const deletedDuplicateEventIds = await deleteDuplicateGoogleCalendarEvents(
        userId,
        calendar.id,
        duplicateEvents
      );

      for (const deletedEventId of deletedDuplicateEventIds) {
        googleEventIds.delete(deletedEventId);
      }
      eventsByDedupeKey.set(dedupeKeyForScheduleEvent(event), [canonicalEvent]);

      await storeExistingGoogleCalendarEvent(calendar.id, item, canonicalEvent);
      item.google_calendar_id = calendar.id;
      item.google_event_id = canonicalEvent.id;
      item.google_event_html_link = canonicalEvent.htmlLink ?? null;

      deduped.push({
        schedule_item_id: item.id,
        google_event_id: canonicalEvent.id,
        deleted_google_event_ids: deletedDuplicateEventIds,
        html_link: canonicalEvent.htmlLink ?? null,
      });
    } else if (!item.google_event_id && matchingGoogleEvents.length === 1) {
      const existingEvent = matchingGoogleEvents[0];

      await storeExistingGoogleCalendarEvent(calendar.id, item, existingEvent);
      item.google_calendar_id = calendar.id;
      item.google_event_id = existingEvent.id;
      item.google_event_html_link = existingEvent.htmlLink ?? null;

      deduped.push({
        schedule_item_id: item.id,
        google_event_id: existingEvent.id,
        deleted_google_event_ids: [],
        html_link: existingEvent.htmlLink ?? null,
      });
    }

    if (item.google_event_id) {
      const calendarId = item.google_calendar_id || calendar.id;
      const exists = calendarId === calendar.id
        ? googleEventIds.has(item.google_event_id)
        : (await listExistingGoogleCalendarEventIds(userId, calendarId)).has(item.google_event_id);

      if (!exists) {
        const calendarEvent = await createAndStoreGoogleCalendarEvent(
          userId,
          calendar.id,
          item,
          event
        );

        recreated.push({
          ...calendarEvent,
          previous_google_event_id: item.google_event_id,
        });
        googleEventIds.add(calendarEvent.google_event_id);
        rememberGoogleCalendarEvent(eventsByDedupeKey, event, calendarEvent);
        continue;
      }

      let calendarEvent;

      try {
        calendarEvent = await updateGoogleCalendarEvent(
          userId,
          calendarId,
          item.google_event_id,
          event
        );
      } catch (err) {
        if (err.statusCode !== 404 && err.statusCode !== 410) {
          throw err;
        }

        calendarEvent = await createAndStoreGoogleCalendarEvent(userId, calendar.id, item, event);
        recreated.push({
          ...calendarEvent,
          previous_google_event_id: item.google_event_id,
        });
        googleEventIds.add(calendarEvent.google_event_id);
        rememberGoogleCalendarEvent(eventsByDedupeKey, event, calendarEvent);
        continue;
      }

      await pool.query(
        `
          update show_schedule_items
          set
            google_calendar_id = $2,
            google_event_html_link = $3,
            google_synced_at = now(),
            updated_at = now()
          where id = $1
        `,
        [item.id, calendarId, calendarEvent.htmlLink ?? item.google_event_html_link ?? null]
      );

      updated.push({
        schedule_item_id: item.id,
        google_event_id: item.google_event_id,
        html_link: calendarEvent.htmlLink ?? item.google_event_html_link ?? null,
      });
      continue;
    }

    const calendarEvent = await createAndStoreGoogleCalendarEvent(userId, calendar.id, item, event);
    created.push(calendarEvent);
    googleEventIds.add(calendarEvent.google_event_id);
    rememberGoogleCalendarEvent(eventsByDedupeKey, event, calendarEvent);
  }

  return { skipped: false, created, updated, deleted, deduped, recreated };
}
