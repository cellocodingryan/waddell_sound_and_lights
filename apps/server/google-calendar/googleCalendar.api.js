import { deleteStoredToken, getAccessToken } from "./googleCalendar.tokens.js";

const GOOGLE_CALENDAR_API = "https://www.googleapis.com/calendar/v3";

async function googleCalendarRequest(userId, path, options = {}) {
  const accessToken = await getAccessToken(userId);
  const method = options.method || "GET";
  const startedAt = Date.now();

  const response = await fetch(`${GOOGLE_CALENDAR_API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
  });

  const data = await response.json().catch(() => ({}));
  const durationMs = Date.now() - startedAt;

  if (!response.ok) {
    if (isGoogleCalendarAuthError(response, data)) {
      await deleteStoredToken(userId);

      const error = new Error("google_calendar_reconnect_required");
      error.statusCode = 409;
      throw error;
    }

    const message = data.error?.message || data.error || "google_calendar_api_error";
    const error = new Error(message);
    error.statusCode = response.status;
    throw error;
  }

  return data;
}

function isGoogleCalendarAuthError(response, data) {
  if (response.status === 401) return true;
  if (response.status !== 403) return false;

  return (data.error?.errors ?? []).some((error) => (
    error.reason === "authError"
  ));
}

export async function listOwnedGoogleCalendars(userId) {
  return googleCalendarRequest(userId, "/users/me/calendarList?minAccessRole=owner");
}

export async function createGoogleCalendar(userId, calendar) {
  return googleCalendarRequest(userId, "/calendars", {
    method: "POST",
    body: JSON.stringify(calendar),
  });
}

export async function updateGoogleCalendar(userId, calendarId, calendar) {
  const encodedCalendarId = encodeURIComponent(calendarId);

  return googleCalendarRequest(userId, `/calendars/${encodedCalendarId}`, {
    method: "PATCH",
    body: JSON.stringify(calendar),
  });
}

export async function createGoogleCalendarEvent(userId, calendarId, event) {
  const encodedCalendarId = encodeURIComponent(calendarId);
  return googleCalendarRequest(userId, `/calendars/${encodedCalendarId}/events`, {
    method: "POST",
    body: JSON.stringify(event),
  });
}

export async function listGoogleCalendarEvents(userId, calendarId, params = {}) {
  const encodedCalendarId = encodeURIComponent(calendarId);
  const query = new URLSearchParams(params).toString();
  const suffix = query ? `?${query}` : "";

  return googleCalendarRequest(
    userId,
    `/calendars/${encodedCalendarId}/events${suffix}`
  );
}

export async function updateGoogleCalendarEvent(userId, calendarId, eventId, event) {
  const encodedCalendarId = encodeURIComponent(calendarId);
  const encodedEventId = encodeURIComponent(eventId);

  return googleCalendarRequest(
    userId,
    `/calendars/${encodedCalendarId}/events/${encodedEventId}`,
    {
      method: "PATCH",
      body: JSON.stringify(event),
    }
  );
}

export async function deleteGoogleCalendarEvent(userId, calendarId, eventId) {
  const encodedCalendarId = encodeURIComponent(calendarId);
  const encodedEventId = encodeURIComponent(eventId);
  //TODO put this back when I trust it
  return;
  return googleCalendarRequest(
    userId,
    `/calendars/${encodedCalendarId}/events/${encodedEventId}`,
    { method: "DELETE" }
  );
}
