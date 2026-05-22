const DEFAULT_EVENT_TITLE = "Waddell Sound and Lights event";
const MANAGED_EVENT_FOOTER = "Managed by Waddell Sound & Lights. Make schedule changes in the app, then sync Google Calendar.";

export function buildGoogleCalendarEvent(show, item) {
  const title = show.title || show.contact_name || DEFAULT_EVENT_TITLE;
  const itemLabel = item.item_type ? `${item.item_type}: ` : "";
  const location = show.venue_name
    || show.location_text
    || show.requested_location
    || show.location
    || "";
  const description = [
    show.contact_name ? `Contact: ${show.contact_name}` : null,
    show.contact_email ? `Email: ${show.contact_email}` : null,
    show.contact_phone ? `Phone: ${show.contact_phone}` : null,
    show.requested_service ? `Service: ${show.requested_service}` : null,
    show.requested_package ? `Package: ${show.requested_package}` : null,
    item.notes ? `Schedule notes: ${item.notes}` : null,
    show.notes ? `Show notes: ${show.notes}` : null,
    MANAGED_EVENT_FOOTER,
  ].filter(Boolean).join("\n");

  return {
    summary: `${itemLabel}${title}`,
    location,
    description,
    start: { dateTime: new Date(item.starts_at).toISOString() },
    end: { dateTime: new Date(item.ends_at).toISOString() },
    anyoneCanAddSelf: false,
    guestsCanInviteOthers: false,
    guestsCanModify: false,
    guestsCanSeeOtherGuests: false,
    extendedProperties: {
      private: {
        managedBy: "waddell-sound-and-lights",
        scheduleItemId: String(item.id),
      },
    },
  };
}
