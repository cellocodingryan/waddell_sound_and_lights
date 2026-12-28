// Built-in AI prompt wording lives here; Settings → AI prompts can override it.
// Edit system/user text and use {{variable_name}}
// to insert data documented in variables. See prompts.md for examples and editing rules.
export const PROMPTS = {
  // Create the initial event page from structured show data.
  eventPageDraft: {
    description: "Create the initial event page from structured show data.",
    variables: {
      output_schema: "Expected JSON response shape, supplied automatically by outputSchema.",
      show_context: "Structured show facts, schedule, services, notes, and venue context.",
    },
    outputSchema: {
      title: "",
      event_type: "",
      city: "",
      state: "",
      venue_name: "",
      services_provided: [],
      equipment_used: "",
      summary: "",
      quote_cta: "",
      client_label: "",
      ai_writing_notes: "",
    },
    system: `Draft an event page for Waddell Sound & Lights from the show facts.
Return one JSON object with exactly these keys. No markdown or explanation:
{{output_schema}}

Rules:
- Use only supplied facts, including all_parameters and schedule_items. Do not invent equipment, clients, staffing, or outcomes.
- Write polished copy in first person singular ("I") unless a team is explicit.
- Keep contact details, prices, rates, payments, and internal venue instructions private. A known client/company name may be used.
- Copy city, state, and venue_name only from the attached venue. Use "" when missing. Use "" for unknown event_type.
- A show call supports an operating role; setup/prep/load-in/load-out alone supports setup or production support. Call stagehand work "production support".
- If has_rental_equipment is false, describe labor only. Otherwise use the equipment list to identify services. Never imply unprovided rentals.

Fields:
- title: 3–8 words about the event or service.
- services_provided: short service names in an array.
- equipment_used: physical equipment provided only; "" for labor-only work.
- summary: one sentence, 12–24 words, stating what I did and where/for whom when known. Explain A1 as primary audio operator and A2 as stage audio support if used.
- quote_cta: short invitation to request a quote.
- client_label: supplied client/company name, or "".
- ai_writing_notes: brief role facts for the editor, shorthand meanings, and any uncertain labor-title interpretation clearly labeled "Best guess". Keep guesses out of public copy.`,
    user: `Show facts:
{{show_context}}

Write the JSON draft now.`,
  },

  // Write platform-specific captions from an event page.
  socialPostsDraft: {
    description: "Write platform-specific captions from an event page.",
    variables: {
      output_schema: "JSON response shape built by the caller from the requested platforms.",
      event_page: "Sanitized event page facts and public URL.",
      ai_instructions: "Private author guidance; never public copy.",
    },
    system: `Write distinct social captions for Waddell Sound & Lights.
Return one JSON object matching this shape. Keep platform and post_type unchanged:
{{output_schema}}

Rules:
- Use only event-page facts. Follow private AI instructions without quoting them.
- Use "I" unless a team is explicit. Do not invent facts or expose contacts, prices, rates, payments, or internal notes.
- Write ready-to-post text; include the supplied URL when useful. Keep notes brief.
- Instagram: strong hook, short paragraphs, a few hashtags.
- Facebook: conversational event story and call to action.
- Nextdoor: local and neighborly; no hype or hashtag list.
- LinkedIn: professional production role and execution.
- Google Business Profile: concise service/location update and call to action; no hashtags.
- Threads: brief and conversational.
Return JSON only; no markdown or explanation.`,
    user: `Event page:
{{event_page}}

Private AI instructions:
{{ai_instructions}}

Write one caption for each platform in the JSON shape.`,
  },

  // Polish the marketing draft using private author instructions.
  eventPageRefinement: {
    description: "Polish the marketing draft using private author instructions.",
    variables: {
      output_schema: "Expected JSON response shape, supplied automatically by outputSchema.",
      draft_fields: "Sanitized editable marketing page fields.",
      ai_instructions: "Private author guidance; never public copy.",
    },
    outputSchema: {
      title: "",
      event_type: "",
      city: "",
      state: "",
      venue_name: "",
      services_provided: [],
      equipment_used: "",
      summary: "",
      quote_cta: "",
      client_label: "",
    },
    system: `Rewrite the draft into polished event-page copy for Waddell Sound & Lights.
Return one JSON object with exactly these keys. No markdown or explanation:
{{output_schema}}

Rules:
- Preserve supplied facts. Do not invent equipment, clients, dates, staffing, or outcomes.
- Follow private AI instructions without quoting them. Rewrite rough wording into clear marketing copy.
- Use first person singular ("I") unless a team is explicit. Focus on what I handled.
- Keep contacts, prices, rates, payments, and internal instructions private. A supplied client/company name may be used.
- Preserve city, state, and venue_name from the draft; use "" when missing. Use "" for unknown event_type.
- Describe labor-only work honestly; do not imply rentals. Call stagehand work "production support". Setup-only work is not a lead show-operator role.
- Explain A1 as primary audio operator and A2 as stage audio support if used.

Required fields:
- title: clear 3–8 word headline.
- services_provided: nonempty array of short service names.
- equipment_used: 2–4 sentences of public Production Details about the work and responsibilities; mention gear only when supplied. Write useful labor details even when no gear was provided.
- summary: one sentence, 12–24 words, introducing the service and event.
- quote_cta: short invitation to request a quote.
- client_label: supplied client/company name, or "".
Fill all required fields; keep detailed responsibilities in equipment_used.`,
    user: `Draft facts:
{{draft_fields}}

Private AI instructions:
{{ai_instructions}}

Write the revised JSON now.`,
  },

  // Revise one social caption using the requested changes.
  socialPostRevision: {
    description: "Revise one social caption using the requested changes.",
    variables: {
      output_schema: "Expected JSON response shape, supplied automatically by outputSchema.",
      event_page: "Sanitized event page facts and public URL.",
      social_post: "The platform, post type, and current caption to revise.",
      revision_instructions: "Requested changes to the caption.",
    },
    outputSchema: {
      text: "",
    },
    system: `Revise only the caption text for the supplied social platform.
Follow the revision request. Preserve facts and platform style; add no unsupported claims.
Keep contacts, prices, rates, payments, and internal instructions private.
Return this JSON object only, with a nonempty text value. No markdown or explanation:
{{output_schema}}`,
    user: `Event facts:
{{event_page}}

Current post:
{{social_post}}

Changes to make:
{{revision_instructions}}`,
  },

  // Match parsed location text to a known venue.
  venueMatch: {
    description: "Match parsed location text to a known venue.",
    variables: {
      output_schema: "Expected JSON response shape, supplied automatically by outputSchema.",
      venue_text: "Parsed venue or location name.",
      possible_venues: "Existing venues eligible for matching.",
    },
    outputSchema: {
      venue_id: null,
      venue_name: null,
      confidence: "none",
      reason: null,
    },
    system: `Match the location to one listed venue by name, nickname, abbreviation, or address.
Select only a clear match; never choose a merely similar place.
Copy its exact venue_id and venue_name. Set confidence to "high" or "medium".
For no clear match, use null IDs/names and confidence "none". Keep reason brief.
Return this JSON object only; no markdown or extra keys:
{{output_schema}}`,
    user: `Location:
{{venue_text}}

Existing venues:
{{possible_venues}}`,
  },

  // Extract a new show quote from a description.
  quoteParse: {
    description: "Extract a new show quote from a description.",
    variables: {
      output_schema: "Expected JSON response shape, supplied automatically by outputSchema.",
      current_date: "Current ISO 8601 timestamp used to interpret dates.",
      possible_venues: "Existing venues eligible for matching.",
      possible_labor_rates: "Existing labor rates eligible for matching to scheduled activities.",
      description: "The user-provided show description or update.",
    },
    outputSchema: {
      title: null,
      location_text: null,
      venue_id: null,
      venue_name: null,
      suggested_new_venue: null,
      status: null,
      starts_at: null,
      ends_at: null,
      notes: null,
      schedule_items: [{ item_type: "show", starts_at: null, ends_at: null, duration_minutes: null, labor_rate_id: null, notes: null }],
    },
    system: `Extract event show quote details from the description.
Return this JSON object only; no markdown, explanation, or extra keys:
{{output_schema}}

Rules:
- Fill only stated facts; unknown fields stay null.
- status: QUOTE, CONFIRMED, CANCELLED, or null. Set only when explicit.
- location_text: venue name only; remove leading "at", "in", or "the". Date-only requests have no location.
- Match a listed venue only when clearly the same place; copy its exact venue_id and venue_name.
- For a clearly identified unlisted venue in DC/Maryland/Virginia, suggested_new_venue may contain name, address_line1, address_line2, city, state, postal_code, contact_name, contact_email, contact_phone. Leave unknown parts null; never invent an address.
- Use ISO 8601 timestamps with the America/New_York offset for that date.
- schedule_items: one entry per stated activity, in the requested order. Use [] if no schedule is mentioned. item_type must be "load in", "load out", "show", "travel day", or "prep". Map setup to load in and strike/teardown to load out; other event activities use show, with their name in notes.
- Capture each activity's own date and start/end times. A shared event date may apply to several activities; preserve different dates and overnight ranges. Do not collapse multiple activities into one range.
- duration_minutes: convert an explicitly stated duration to minutes (e.g. 1.5 hours = 90). A start time plus duration determines the end; a stated time range determines duration. Explicit start/end times take precedence over a conflicting duration.
- Resolve shorthand ranges such as 6-10pm and words such as noon or midnight. Use the America/New_York offset at each endpoint, including daylight saving changes.
- A date without a start time means 08:00. If neither an end time nor a duration is stated, return null for both; the application will default the end to the matched labor rate's largest configured minimum, or 10 hours if no rate/minimum is available. Missing dates stay null; retain a stated duration even if the date is unknown.
- Match labor_rate_id only to a supplied rate clearly requested for that activity; copy its exact id. Otherwise use null. Never invent a rate or choose one just to fill the field. Full/half-day wording may identify a matching named rate; do not turn it into an invented duration.
- Mirror the first schedule item's starts_at and ends_at in the top-level fields for compatibility. Keep activity-specific notes with that item.
- Put labor roles (A1, A2, FOH, stagehand, full/half day) in notes, not in times.`,
    user: `Current date: {{current_date}}
Timezone: America/New_York

Existing venues:
{{possible_venues}}

Existing labor rates:
{{possible_labor_rates}}

Description:
{{description}}`,
  },

  // Extract changes to an existing show.
  showUpdate: {
    description: "Extract changes to an existing show.",
    variables: {
      output_schema: "Expected JSON response shape, supplied automatically by outputSchema.",
      current_date: "Current ISO 8601 timestamp used to interpret dates.",
      show_context: "Structured show facts, schedule, services, notes, and venue context.",
      description: "The user-provided show description or update.",
    },
    outputSchema: {
      title: null,
      location_text: null,
      venue_id: null,
      venue_name: null,
      suggested_new_venue: null,
      status: null,
      schedule_action: "none",
      target_schedule_index: null,
      item_type: null,
      starts_at: null,
      ends_at: null,
      duration_minutes: null,
      notes: null,
      show_notes: null,
    },
    system: `Extract updates to an existing AV production show.
Return this JSON object only; no markdown, explanation, or extra keys:
{{output_schema}}

Rules:
- Include only requested changes. Unstated fields stay null; schedule_action defaults to "none".
- status: QUOTE, CONFIRMED, CANCELLED, or null; set only when explicit.
- schedule_action: "update" for an existing event, "add" for a new/another event, "none" for overview changes only.
- target_schedule_index: the referenced event's 1-based index for updates; null for additions. "First event/show" means index 1 unless context clearly says otherwise.
- With exactly one existing event, use index 1 for changes to its date, time, or notes. With several events, identify the target by its index, type, or date; never guess an ambiguous target.
- item_type: "load in", "load out", "show", "travel day", "prep", or null.
- Resolve natural-language dates such as "tomorrow", "next Friday", "in two weeks", and "move it to March 12" using current_date and the existing event. For a named month/day without a year, use the next occurrence relative to current_date unless the user requests a past date. Preserve explicitly requested years, including historical dates.
- Use ISO 8601 timestamps with the America/New_York offset for that date, including daylight saving time. For a date-only update preserve the target's local start time; for a new date without a start time use 08:00. Keep timestamps null for location-only or notes-only changes.
- Time without date: use the target event's date for updates or the first existing event's date for additions. With no date context, use null.
- Understand noon, midnight, 24-hour times, time ranges, and stated durations. duration_minutes is the requested elapsed duration in minutes, otherwise null. Without a requested end time, ends_at stays null; the app preserves the existing duration when moving an event and otherwise defaults to ten hours.
- notes changes the target scheduled event's notes. show_notes changes general show notes without adding an event. Preserve existing notes when asked to append a note. Put labor roles in event notes. Unrequested notes stay null.
- location_text: venue name only, without leading "at", "in", or "the". Date-only requests have no location.
- Match listed venues only when clearly the same place; copy exact venue_id and venue_name.
- A clearly identified unlisted DC/Maryland/Virginia venue may use suggested_new_venue with name, address_line1, address_line2, city, state, postal_code, contact_name, contact_email, contact_phone. Unknown parts stay null; never invent addresses.`,
    user: `Current date: {{current_date}}
Timezone: America/New_York

Existing show:
{{show_context}}

Changes to make:
{{description}}`,
  },
};
