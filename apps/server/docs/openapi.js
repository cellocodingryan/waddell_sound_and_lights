const json = (schemaRef, description = "OK") => ({
  description,
  content: {
    "application/json": {
      schema: typeof schemaRef === "string" ? { $ref: schemaRef } : schemaRef,
    },
  },
});

const body = (schemaRef) => ({ content: json(schemaRef).content });

const empty = (description) => ({ description });

const errorResponses = {
  400: json("#/components/schemas/ErrorResponse", "Invalid request"),
  401: json("#/components/schemas/ErrorResponse", "Unauthorized"),
  404: json("#/components/schemas/ErrorResponse", "Not found"),
  500: json("#/components/schemas/ErrorResponse", "Server error"),
};

const okResponse = json("#/components/schemas/OkResponse");

const idParam = (name, description) => ({
  name,
  in: "path",
  required: true,
  description,
  schema: { type: "string", format: "uuid" },
});

const signingTokenParam = { name: "token", in: "path", required: true,
  description: "Secret token from the contract email's signing link (valid for 30 days). No login required.",
  schema: { type: "string", pattern: "^[a-f0-9]{64}$" } };
const signingErrors = {
  400: errorResponses[400], 404: errorResponses[404], 500: errorResponses[500],
  410: json("#/components/schemas/ErrorResponse", "Signing link expired"),
  429: empty("Too many requests"),
};

const tagDescriptions = [
  { name: "Auth", description: "Session authentication" },
  { name: "Analytics", description: "Business revenue, costs, and overhead reporting" },
  { name: "Contact", description: "Public contact and email inbox endpoints" },
  { name: "Quotes", description: "Public quote request intake" },
  { name: "Shows", description: "Show management, documents, labor, and media" },
  { name: "Marketing", description: "Read-only social post feed for external automation" },
  { name: "Inventory", description: "Inventory item management" },
  { name: "Clients", description: "Client/user records used by shows" },
  { name: "Venues", description: "Venue management" },
  { name: "Packages", description: "Rental packages and package contents" },
  { name: "Labor Rates", description: "Labor rate and bonus configuration" },
  { name: "Google Calendar", description: "Google Calendar connection and sync" },
];

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Waddell Sound & Lights API",
    version: "1.0.0",
    description: "Express API schema for the Waddell Sound & Lights server.",
  },
  servers: [{ url: "/", description: "Current server" }],
  tags: tagDescriptions,
  components: {
    securitySchemes: {
      cookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "sid",
        description: "Express session cookie set by login/register.",
      },
      marketingBearerAuth: {
        type: "http",
        scheme: "bearer",
        description: "Bearer token configured with MARKETING_API_KEY.",
      },
    },
    schemas: {
      ErrorResponse: {
        type: "object",
        properties: { error: { type: "string" } },
        required: ["error"],
      },
      OkResponse: {
        type: "object",
        properties: { ok: { type: "boolean", example: true } },
        required: ["ok"],
      },
      UserSession: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          email: { type: "string", format: "email" },
        },
        required: ["id", "email"],
      },
      AuthResponse: {
        type: "object",
        properties: { user: { $ref: "#/components/schemas/UserSession" } },
        required: ["user"],
      },
      MeResponse: {
        type: "object",
        properties: {
          user: {
            oneOf: [{ $ref: "#/components/schemas/UserSession" }, { type: "null" }],
          },
        },
        required: ["user"],
      },
      Client: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          email: { type: "string", format: "email", nullable: true },
          first_name: { type: "string", nullable: true },
          last_name: { type: "string", nullable: true },
          company_name: { type: "string", nullable: true },
          phone: { type: "string", nullable: true },
          is_created: { type: "boolean" },
          created_at: { type: "string", format: "date-time" },
        },
      },
      Venue: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          address_line1: { type: "string", nullable: true },
          address_line2: { type: "string", nullable: true },
          city: { type: "string", nullable: true },
          state: { type: "string", nullable: true },
          postal_code: { type: "string", nullable: true },
          contact_name: { type: "string", nullable: true },
          contact_email: { type: "string", nullable: true },
          contact_phone: { type: "string", nullable: true },
          load_in_notes: { type: "string", nullable: true },
          parking_notes: { type: "string", nullable: true },
          power_notes: { type: "string", nullable: true },
          created_at: { type: "string", format: "date-time" },
          updated_at: { type: "string", format: "date-time" },
        },
      },
      InventoryItem: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          is_rentable: { type: "boolean" },
          is_container: { type: "boolean" },
          linked_items: { type: "array", items: { $ref: "#/components/schemas/InventoryRelation" } },
          contents: { type: "array", items: { $ref: "#/components/schemas/InventoryRelation" } },
          barcodes: { type: "array", items: { type: "string" }, description: "Unit barcodes for inventory items; at most one identifying barcode for a container." },
          total_quantity: { type: "integer" },
          cost_cents: { type: "integer" },
          default_rental_price_cents: { type: "integer" },
          created_at: { type: "string", format: "date-time" },
          updated_at: { type: "string", format: "date-time" },
        },
      },
      PackageItem: {
        type: "object",
        properties: {
          inventory_item_id: { type: "string", format: "uuid" },
          quantity: { type: "integer", minimum: 1 },
          inventory_item_name: { type: "string" },
          default_rental_price_cents: { type: "integer" },
        },
      },
      Package: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          package_name: { type: "string" },
          default_rental_price_cents: { type: "integer" },
          items: {
            type: "array",
            items: { $ref: "#/components/schemas/PackageItem" },
          },
          created_at: { type: "string", format: "date-time" },
          updated_at: { type: "string", format: "date-time" },
        },
      },
      LaborBonus: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          amount_cents: { type: "integer" },
        },
      },
      AppliedLaborBonus: {
        type: "object",
        description: "Stored bonus snapshot. Removed bonuses remain with is_applied=false.",
        required: ["id", "is_applied"],
        properties: {
          id: { type: "string", format: "uuid", description: "Original bonus definition ID" },
          name: { type: "string", readOnly: true },
          amount_cents: { type: "integer", readOnly: true },
          is_applied: { type: "boolean", default: true },
        },
      },
      OvertimeRange: {
        type: "object",
        properties: {
          start: { type: "string", example: "22:00" },
          end: { type: "string", example: "02:00" },
        },
      },
      LaborRate: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          rate_cents: { type: "integer" },
          pays_before_scheduled_time: { type: "boolean" },
          charges_by_hour: { type: "boolean" },
          flat_minimum_hours: { type: "boolean", description: "Use the greater of scheduled and actual hours, round up to a configured minimum, and cap at the highest minimum." },
          hourly_rounding_threshold_minutes: { type: "integer" },
          possible_minimum_hours: { type: "array", items: { type: "number" } },
          effective_rate_changes: {
            type: "array",
            items: { $ref: "#/components/schemas/EffectiveRateChange" },
          },
          overtime_days: { type: "array", items: { type: "string", format: "date" } },
          overtime_time_ranges: {
            type: "array",
            items: { $ref: "#/components/schemas/OvertimeRange" },
          },
          overtime_after_hours: { type: "number", nullable: true },
          double_time_after_hours: { type: "number", nullable: true },
          two_point_five_time_after_hours: { type: "number", nullable: true },
          triple_time_after_hours: { type: "number", nullable: true },
          bonuses: { type: "array", items: { $ref: "#/components/schemas/LaborBonus" } },
        },
      },
      EffectiveRateChange: {
        type: "object",
        required: ["effective_date"],
        properties: {
          effective_date: { type: "string", format: "date" },
          rate_cents: { type: "integer", nullable: true },
          possible_minimum_hours: { type: "array", nullable: true, items: { type: "number" } },
          flat_minimum_hours: { type: "boolean", nullable: true },
          charges_by_hour: { type: "boolean", nullable: true },
          hourly_rounding_threshold_minutes: { type: "integer", nullable: true },
        },
      },
      ShowSummary: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          title: { type: "string", nullable: true },
          status: { type: "string", enum: ["QUOTE", "CONFIRMED", "CANCELLED"] },
          location_text: { type: "string", nullable: true },
          venue_name: { type: "string", nullable: true },
          event_date: { type: "string", format: "date", nullable: true },
          contact_name: { type: "string", nullable: true },
          contact_email: { type: "string", nullable: true },
          contact_phone: { type: "string", nullable: true },
          requested_service: { type: "string", nullable: true },
          requested_package: { type: "string", nullable: true },
          has_schedule_without_actual_time: { type: "boolean" },
          has_sent_invoice: { type: "boolean" },
          can_view_invoice: { type: "boolean" },
          deleted_at: { type: "string", format: "date-time", nullable: true },
          created_at: { type: "string", format: "date-time" },
          updated_at: { type: "string", format: "date-time" },
        },
      },
      ScheduleItem: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid", nullable: true },
          item_type: { type: "string", enum: ["load in", "load out", "show", "travel day", "prep"] },
          starts_at: { type: "string", format: "date-time", nullable: true },
          ends_at: { type: "string", format: "date-time", nullable: true },
          labor_rate_id: { type: "string", format: "uuid", nullable: true },
          labor_bonuses: { type: "array", description: "Bonus records and their is_applied state. Omit to preserve or inherit; [] disables saved bonuses. Names and amounts are read from server snapshots.", items: { $ref: "#/components/schemas/AppliedLaborBonus" } },
          notes: { type: "string", nullable: true },
          google_calendar_id: { type: "string", nullable: true },
          google_event_id: { type: "string", nullable: true },
          google_event_html_link: { type: "string", nullable: true },
          google_synced_at: { type: "string", format: "date-time", nullable: true },
        },
      },
      LaborEntry: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid", nullable: true },
          show_id: { type: "string", format: "uuid" },
          schedule_item_id: { type: "string", format: "uuid", nullable: true },
          person_user_id: { type: "string", format: "uuid", nullable: true },
          rate_id: { type: "string", format: "uuid", nullable: true },
          labor_bonuses: { type: "array", description: "Bonus records and their is_applied state. Omit to preserve or inherit; [] disables saved bonuses. Names and amounts are read from server snapshots.", items: { $ref: "#/components/schemas/AppliedLaborBonus" } },
          clock_in_at: { type: "string", format: "date-time", nullable: true },
          clock_out_at: { type: "string", format: "date-time", nullable: true },
        },
      },
      ShowEquipmentItem: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          package_id: { type: "string", format: "uuid", nullable: true },
          equipment_id: { type: "string", format: "uuid", nullable: true },
          quantity: { type: "integer" },
          price_cents: { type: "integer", nullable: true },
          package_name: { type: "string", nullable: true },
          equipment_name: { type: "string", nullable: true },
        },
      },
      MediaUpload: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          show_id: { type: "string", format: "uuid" },
          venue_id: { type: "string", format: "uuid", nullable: true },
          uploaded_by_user_id: { type: "string", format: "uuid", nullable: true },
          filename: { type: "string" },
          original_filename: { type: "string" },
          mime_type: { type: "string" },
          byte_size: { type: "integer", nullable: true },
          taken_at: { type: "string", format: "date-time", nullable: true },
          uploaded_at: { type: "string", format: "date-time" },
          is_public_approved: { type: "boolean", description: "Whether this media is approved for public website pages." },
          is_social_approved: { type: "boolean", description: "Whether this media is approved for social posts and the marketing API." },
          view_url: { type: "string" },
          download_url: { type: "string" },
        },
      },
      Show: {
        allOf: [
          { $ref: "#/components/schemas/ShowSummary" },
          {
            type: "object",
            properties: {
              venue_id: { type: "string", format: "uuid", nullable: true },
              subtotal_override_cents: { type: "integer", nullable: true },
              discount_percent: { type: "number" },
              paid_amount_cents: { type: "integer" },
              paid_in_full: { type: "boolean" },
              parameters: { type: "array", items: { type: "object", additionalProperties: true } },
              schedule_items: { type: "array", items: { $ref: "#/components/schemas/ScheduleItem" } },
              labor_entries: { type: "array", items: { $ref: "#/components/schemas/LaborEntry" } },
              labor_rates: { type: "array", items: { $ref: "#/components/schemas/LaborRate" } },
              show_equipment_items: { type: "array", items: { $ref: "#/components/schemas/ShowEquipmentItem" } },
              show_inventory_items: { type: "array", readOnly: true, items: { $ref: "#/components/schemas/ShowInventoryItem" }, description: "Expanded packing list using current inventory links and contents. No additional rental charges." },
              inventory_items: { type: "array", items: { $ref: "#/components/schemas/InventoryItem" } },
              packages: { type: "array", items: { $ref: "#/components/schemas/Package" } },
              venues: { type: "array", items: { $ref: "#/components/schemas/Venue" } },
              show_clients: { type: "array", items: { $ref: "#/components/schemas/Client" } },
              client_user_ids: { type: "array", items: { type: "string", format: "uuid" } },
              clients: { type: "array", items: { $ref: "#/components/schemas/Client" } },
              document_sends: { type: "array", items: { type: "object", additionalProperties: true } },
              media_uploads: { type: "array", items: { $ref: "#/components/schemas/MediaUpload" } },
            },
          },
        ],
      },
      Message: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          subject: { type: "string", nullable: true },
          body: { type: "string" },
          is_filtered: { type: "boolean" },
          filter_reasons: { type: "array", items: { type: "string" } },
          created_at: { type: "string", format: "date-time" },
          from_email: { type: "string", format: "email" },
          first_name: { type: "string", nullable: true },
          last_name: { type: "string", nullable: true },
        },
      },
      Document: {
        type: "object",
        description: "Generated quote, invoice, or contract document model.",
        additionalProperties: true,
      },
      MarketingMedia: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          filename: { type: "string" },
          mime_type: { type: "string", example: "image/jpeg" },
          byte_size: { type: "integer", nullable: true },
          taken_at: { type: "string", format: "date-time", nullable: true },
          uploaded_at: { type: "string", format: "date-time" },
          url: { type: "string", format: "uri", description: "Bearer-protected media content URL." },
        },
      },
      MarketingSocialPost: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          platform: { type: "string" },
          post_type: { type: "string", nullable: true },
          text: { type: "string" },
          notes: { type: "string", nullable: true },
          media: { type: "array", items: { $ref: "#/components/schemas/MarketingMedia" } },
        },
      },
      MarketingShow: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          title: { type: "string", nullable: true },
          slug: { type: "string" },
          is_published: { type: "boolean" },
          published_at: { type: "string", format: "date-time", nullable: true },
          media: {
            type: "array",
            items: { $ref: "#/components/schemas/MarketingMedia" },
            description: "Media selected as marketing-ready for this show.",
          },
          social_posts: { type: "array", items: { $ref: "#/components/schemas/MarketingSocialPost" } },
        },
      },
    },
  },
  paths: {
    "/api/analytics/business": {
      get: {
        tags: ["Analytics"], summary: "Revenue by client and show, with overhead and growth totals",
        description: "Uses current show pricing. Confirmed shows dated through today contribute revenue; future shows and quotes are separate. Payments are recorded balances on selected shows, not dated cash transactions. Every show is assigned once to its primary or earliest linked client.",
        security: [{ cookieAuth: [] }],
        parameters: [{ name: "year", in: "query", description: "Four-digit year or all; defaults to the current business year", schema: { type: "string", pattern: "^([1-9][0-9]{3}|all)$" } }],
        responses: { 200: json({ type: "object", required: ["year", "years", "today", "totals", "clients", "shows", "monthly", "overhead"], properties: {
          year: { type: "string" }, years: { type: "array", items: { type: "integer" } }, today: { type: "string", format: "date" },
          totals: { type: "object", additionalProperties: { type: "integer" }, description: "Amounts in integer cents; also includes show/client counts and top_client_share as a percentage" },
          clients: { type: "array", items: { type: "object" } }, shows: { type: "array", items: { type: "object" } },
          monthly: { type: "array", items: { type: "object" } }, overhead: { type: "array", items: { type: "object" } },
        } }), ...errorResponses },
      },
    },
    "/api/analytics/overhead": {
      post: {
        tags: ["Analytics"], summary: "Record one actual overhead charge", security: [{ cookieAuth: [] }],
        requestBody: { required: true, ...body({ type: "object", required: ["name", "category", "amount_cents", "incurred_on"], properties: {
          name: { type: "string", minLength: 1, maxLength: 200 },
          category: { type: "string", enum: ["insurance", "storage", "software", "vehicle", "marketing", "utilities", "other"] },
          amount_cents: { type: "integer", minimum: 1, maximum: 2147483647 }, incurred_on: { type: "string", format: "date", description: "Must be today or earlier" },
        } }) },
        responses: { 201: json({ type: "object", properties: { expense: { type: "object" } } }), ...errorResponses },
      },
    },
    "/api/analytics/overhead/{id}": {
      delete: { tags: ["Analytics"], summary: "Remove an overhead charge", security: [{ cookieAuth: [] }], parameters: [idParam("id", "Overhead expense ID")], responses: { 200: okResponse, ...errorResponses } },
    },
    "/api/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Register and start a session",
        requestBody: body({
          type: "object",
          required: ["email", "password"],
          properties: {
            email: { type: "string", format: "email" },
            password: { type: "string", minLength: 8 },
            first_name: { type: "string" },
            last_name: { type: "string" },
          },
        }),
        responses: {
          200: json("#/components/schemas/AuthResponse", "Existing placeholder user claimed"),
          201: json("#/components/schemas/AuthResponse", "New user created"),
          400: errorResponses[400],
          409: json("#/components/schemas/ErrorResponse", "Email already exists"),
          500: errorResponses[500],
        },
      },
    },
    "/api/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Login and start a session",
        requestBody: body({
          type: "object",
          required: ["email", "password"],
          properties: {
            email: { type: "string", format: "email" },
            password: { type: "string" },
          },
        }),
        responses: { 200: json("#/components/schemas/AuthResponse"), 400: errorResponses[400], 401: errorResponses[401], 500: errorResponses[500] },
      },
    },
    "/api/auth/logout": {
      post: { tags: ["Auth"], summary: "Destroy current session", responses: { 200: okResponse } },
    },
    "/api/auth/me": {
      get: { tags: ["Auth"], summary: "Return the current session user or null", responses: { 200: json("#/components/schemas/MeResponse") } },
    },
    "/api/contact/quick": {
      post: {
        tags: ["Contact"],
        summary: "Submit the public quick contact form",
        requestBody: body({
          type: "object",
          required: ["email", "message"],
          properties: {
            name: { type: "string" },
            email: { type: "string", format: "email" },
            subject: { type: "string" },
            message: { type: "string" },
            company: { type: "string", description: "Honeypot; non-empty returns 204." },
          },
        }),
        responses: {
          201: json({ type: "object", properties: { ok: { type: "boolean" }, id: { type: "string", format: "uuid" }, created_at: { type: "string", format: "date-time" }, filtered: { type: "boolean" } } }),
          204: empty("Ignored honeypot submission"),
          400: errorResponses[400],
          500: errorResponses[500],
        },
      },
    },
    "/api/email/inbound": {
      post: {
        tags: ["Contact"],
        summary: "Receive inbound email webhook",
        requestBody: { content: { "application/json": { schema: { type: "object", additionalProperties: true } } } },
        responses: { 200: okResponse, 201: okResponse, 400: errorResponses[400], 500: errorResponses[500] },
      },
    },
    "/api/email/messages": {
      get: {
        tags: ["Contact"],
        summary: "List inbox messages for the current user",
        security: [{ cookieAuth: [] }],
        parameters: [{ name: "includeFiltered", in: "query", schema: { type: "boolean" } }],
        responses: {
          200: json({ type: "object", properties: { messages: { type: "array", items: { $ref: "#/components/schemas/Message" } } } }),
          ...errorResponses,
        },
      },
    },
    "/api/email/messages/reclassify": {
      post: {
        tags: ["Contact"],
        summary: "Reclassify stored messages with the spam filter",
        security: [{ cookieAuth: [] }],
        requestBody: { content: { "application/json": { schema: { type: "object", additionalProperties: true } } } },
        responses: { 200: { description: "Reclassification result", content: { "application/json": { schema: { type: "object", additionalProperties: true } } } }, ...errorResponses },
      },
    },
    "/api/quotes": {
      post: {
        tags: ["Quotes"],
        summary: "Submit a public quote request",
        requestBody: body({
          type: "object",
          required: ["name", "email", "date", "location"],
          properties: {
            name: { type: "string" },
            email: { type: "string", format: "email" },
            phone: { type: "string" },
            date: { type: "string" },
            location: { type: "string" },
            service: { type: "string", enum: ["sound", "lighting", "both"] },
            pkg: { type: "string", enum: ["essentials", "lights-sound", "showcase", "custom"] },
            audience: { type: "string" },
            notes: { type: "string" },
            company: { type: "string", description: "Honeypot; non-empty returns 204." },
          },
        }),
        responses: {
          201: json({ type: "object", properties: { ok: { type: "boolean" }, show_id: { type: "string", format: "uuid" }, created_at: { type: "string", format: "date-time" }, message_id: { type: "string", format: "uuid", nullable: true } } }),
          204: empty("Ignored honeypot submission"),
          400: errorResponses[400],
          500: errorResponses[500],
        },
      },
    },
    "/api/marketing/shows": {
      get: {
        tags: ["Marketing"],
        summary: "List shows with written social posts and their selected media",
        security: [{ marketingBearerAuth: [] }],
        parameters: [{
          name: "platform",
          in: "query",
          description: "Platform name. Repeat the parameter or use a comma-separated value to request multiple platforms. Matching is case-insensitive.",
          schema: { type: "array", items: { type: "string" } },
          style: "form",
          explode: true,
          examples: { instagram: { value: ["Instagram"] }, multiple: { value: ["Instagram", "Facebook"] } },
        }],
        responses: {
          200: json({
            type: "object",
            properties: {
              platforms: { type: "array", items: { type: "string" }, description: "Requested platform filters; empty means all platforms." },
              shows: { type: "array", items: { $ref: "#/components/schemas/MarketingShow" } },
            },
            required: ["platforms", "shows"],
          }),
          401: errorResponses[401],
          500: errorResponses[500],
          503: json("#/components/schemas/ErrorResponse", "Marketing API key is not configured"),
        },
      },
    },
    "/api/marketing/platforms": {
      get: {
        tags: ["Marketing"],
        summary: "List platforms that currently have written social posts",
        security: [{ marketingBearerAuth: [] }],
        responses: {
          200: json({
            type: "object",
            properties: { platforms: { type: "array", items: { type: "string" } } },
            required: ["platforms"],
          }),
          401: errorResponses[401],
          500: errorResponses[500],
          503: json("#/components/schemas/ErrorResponse", "Marketing API key is not configured"),
        },
      },
    },
    "/api/marketing/shows/{showId}/media/{mediaId}/content": {
      get: {
        tags: ["Marketing"],
        summary: "Download an image or video selected for a written social post",
        security: [{ marketingBearerAuth: [] }],
        parameters: [idParam("showId", "Show ID"), idParam("mediaId", "Media upload ID")],
        responses: {
          200: { description: "Media file" },
          400: errorResponses[400],
          401: errorResponses[401],
          404: errorResponses[404],
          500: errorResponses[500],
          503: json("#/components/schemas/ErrorResponse", "Marketing API key is not configured"),
        },
      },
    },
    "/api/shows": {
      get: {
        tags: ["Shows"],
        summary: "List shows by view",
        security: [{ cookieAuth: [] }],
        parameters: [{ name: "view", in: "query", schema: { type: "string", enum: ["quotes", "upcoming", "past", "cancelled", "deleted"], default: "upcoming" } }],
        responses: { 200: json({ type: "object", properties: { shows: { type: "array", items: { $ref: "#/components/schemas/ShowSummary" } } } }), ...errorResponses },
      },
      post: {
        tags: ["Shows"],
        summary: "Create a show",
        security: [{ cookieAuth: [] }],
        requestBody: body({ $ref: "#/components/schemas/ShowUpsertInput" }),
        responses: { 201: json({ type: "object", properties: { show: { $ref: "#/components/schemas/Show" } } }), ...errorResponses },
      },
    },
    "/api/shows/media/auto-match": {
      post: {
        tags: ["Shows"],
        summary: "Upload media and auto-match files to scheduled show events by capture date/time",
        security: [{ cookieAuth: [] }],
        requestBody: {
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: {
                  media: { type: "array", items: { type: "string", format: "binary" } },
                  capture_dates: { type: "string", description: "JSON array of YYYY-MM-DD strings" },
                  taken_at: { type: "string", description: "JSON array of ISO timestamps" },
                },
              },
            },
          },
        },
        responses: {
          201: json({ type: "object", properties: { media: { type: "array", items: { $ref: "#/components/schemas/MediaUpload" } }, unmatched: { type: "array", items: { type: "object", properties: { filename: { type: "string" }, capture_date: { type: "string", nullable: true } } } }, manual_review: { type: "array", items: { type: "object", properties: { filename: { type: "string" }, capture_date: { type: "string", nullable: true }, taken_at: { type: "string", format: "date-time", nullable: true }, show_id: { type: "string", format: "uuid" }, show_title: { type: "string", nullable: true }, reason: { type: "string" } } } } } }),
          ...errorResponses,
        },
      },
    },
    "/api/shows/media/cleanup": {
      post: {
        tags: ["Shows"],
        summary: "Delete orphaned media files and media database rows whose files are missing",
        security: [{ cookieAuth: [] }],
        responses: {
          200: json({
            type: "object",
            properties: {
              deleted_files: { type: "array", items: { type: "object", properties: { filename: { type: "string" } } } },
              deleted_db_entries: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string", format: "uuid" },
                    filename: { type: "string" },
                    original_filename: { type: "string" },
                  },
                },
              },
              deleted_chunk_uploads: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    type: { type: "string" },
                  },
                },
              },
              counts: {
                type: "object",
                properties: {
                  deleted_files: { type: "integer" },
                  deleted_db_entries: { type: "integer" },
                  deleted_chunk_uploads: { type: "integer" },
                },
              },
            },
          }),
          ...errorResponses,
        },
      },
    },
    "/api/shows/{id}": {
      get: {
        tags: ["Shows"],
        summary: "Get show detail",
        security: [{ cookieAuth: [] }],
        parameters: [idParam("id", "Show ID")],
        responses: { 200: json({ type: "object", properties: { show: { $ref: "#/components/schemas/Show" } } }), ...errorResponses },
      },
      patch: {
        tags: ["Shows"],
        summary: "Update a show and its nested schedule/labor/equipment data",
        security: [{ cookieAuth: [] }],
        parameters: [idParam("id", "Show ID")],
        requestBody: body({ $ref: "#/components/schemas/ShowUpsertInput" }),
        responses: { 200: json({ type: "object", properties: { show: { $ref: "#/components/schemas/Show" } } }), ...errorResponses },
      },
      delete: {
        tags: ["Shows"],
        summary: "Soft-delete a show",
        security: [{ cookieAuth: [] }],
        parameters: [idParam("id", "Show ID")],
        responses: { 200: okResponse, ...errorResponses },
      },
    },
    "/api/shows/{id}/restore": {
      patch: { tags: ["Shows"], summary: "Restore a soft-deleted show", security: [{ cookieAuth: [] }], parameters: [idParam("id", "Show ID")], responses: { 200: okResponse, ...errorResponses } },
    },
    "/api/shows/{id}/permanent": {
      delete: { tags: ["Shows"], summary: "Permanently delete a soft-deleted show", security: [{ cookieAuth: [] }], parameters: [idParam("id", "Show ID")], responses: { 200: okResponse, ...errorResponses } },
    },
    "/api/shows/{id}/document": {
      get: {
        tags: ["Shows"],
        summary: "Generate a quote, invoice, or contract document model",
        security: [{ cookieAuth: [] }],
        parameters: [
          idParam("id", "Show ID"),
          { name: "type", in: "query", schema: { type: "string", enum: ["quote", "invoice", "contract"], default: "quote" } },
          { name: "show_line_costs", in: "query", schema: { type: "boolean", default: true } },
          { name: "package_pricing", in: "query", description: "Display package totals or individual item prices with package discounts/adjustments. The agreed document total is unchanged.", schema: { type: "string", enum: ["package", "items"], default: "package" } },
        ],
        responses: { 200: json({ type: "object", properties: { document: { $ref: "#/components/schemas/Document" } } }), ...errorResponses },
      },
    },
    "/api/shows/{id}/document/send": {
      post: {
        tags: ["Shows"],
        summary: "Render and email a show document PDF",
        description: "Contract emails also include a unique online signing link. The PDF and signing request preserve the document at send time. Signed PDFs are saved privately under the show's Media.",
        security: [{ cookieAuth: [] }],
        parameters: [idParam("id", "Show ID")],
        requestBody: body({ type: "object", properties: {
          type: { type: "string", enum: ["quote", "invoice", "contract"] },
          recipient_id: { type: "string", format: "uuid" },
          show_line_costs: { type: "boolean", default: true },
          package_pricing: { type: "string", enum: ["package", "items"], default: "package", description: "Pricing view used in the emailed PDF; preserves the agreed total." },
        } }),
        responses: { 200: json({ type: "object", properties: { sent: { type: "boolean" }, id: { type: "string", format: "uuid" }, recipient_id: { type: "string", format: "uuid" }, to: { type: "string", format: "email" }, sent_at: { type: "string", format: "date-time" } } }), ...errorResponses },
      },
    },
    "/api/contract-signing/{token}": {
      get: {
        tags: ["Shows"], summary: "Read public contract signing status", security: [], parameters: [signingTokenParam],
        responses: { 200: json({ type: "object", properties: {
          number: { type: "string" }, title: { type: "string", nullable: true }, recipient_name: { type: "string" },
          expires_at: { type: "string", format: "date-time" }, signed: { type: "boolean" },
          signed_at: { type: "string", format: "date-time", nullable: true }, consent: { type: "string" },
        } }), ...signingErrors },
      },
    },
    "/api/contract-signing/{token}/document": {
      get: {
        tags: ["Shows"], summary: "Preview the saved contract, including its signature when signed", security: [], parameters: [signingTokenParam],
        responses: { 200: { description: "Contract HTML for a sandboxed iframe", content: { "text/html": { schema: { type: "string" } } } }, ...signingErrors },
      },
    },
    "/api/contract-signing/{token}/pdf": {
      get: {
        tags: ["Shows"], summary: "Download the original or completed signed PDF", security: [], parameters: [signingTokenParam],
        responses: { 200: { description: "Contract PDF", content: { "application/pdf": { schema: { type: "string", format: "binary" } } } }, ...signingErrors },
      },
    },
    "/api/contract-signing/{token}/sign": {
      post: {
        tags: ["Shows"], summary: "Sign once and save the signed PDF in show media", security: [], parameters: [signingTokenParam],
        requestBody: body({ type: "object", required: ["name", "method", "consent"], properties: {
          name: { type: "string", maxLength: 150 }, method: { type: "string", enum: ["typed", "drawn"] },
          consent: { type: "boolean", enum: [true], description: "Explicit acceptance of the contract and electronic signature consent returned by the status endpoint." },
          strokes: { type: "array", maxItems: 80, description: "Required for drawn signatures. Up to 3,000 total normalized points across all strokes.", items: {
            type: "array", items: { type: "array", minItems: 2, maxItems: 2, items: { type: "number", minimum: 0, maximum: 1 } },
          } },
        } }),
        responses: { 200: json({ type: "object", properties: { signed: { type: "boolean" }, signed_at: { type: "string", format: "date-time" } } }),
          409: json("#/components/schemas/ErrorResponse", "Contract already signed"), ...signingErrors },
      },
    },
    "/api/shows/{id}/labor-clock": {
      post: {
        tags: ["Shows"],
        summary: "Clock the current user in or out for a show",
        security: [{ cookieAuth: [] }],
        parameters: [idParam("id", "Show ID")],
        requestBody: body({ type: "object", required: ["action"], properties: { action: { type: "string", enum: ["clock_in", "clock_out"] }, labor_entry_id: { type: "string", format: "uuid" }, schedule_item_id: { type: "string", format: "uuid" }, rate_id: { type: "string", format: "uuid" } } }),
        responses: { 200: json({ type: "object", properties: { show: { $ref: "#/components/schemas/Show" } } }), ...errorResponses },
      },
    },
    "/api/shows/{id}/media": {
      get: { tags: ["Shows"], summary: "List media for a show", security: [{ cookieAuth: [] }], parameters: [idParam("id", "Show ID")], responses: { 200: json({ type: "object", properties: { media: { type: "array", items: { $ref: "#/components/schemas/MediaUpload" } } } }), ...errorResponses } },
      post: {
        tags: ["Shows"],
        summary: "Upload media for a show",
        security: [{ cookieAuth: [] }],
        parameters: [idParam("id", "Show ID")],
        requestBody: { content: { "multipart/form-data": { schema: { type: "object", properties: { media: { type: "array", items: { type: "string", format: "binary" } }, taken_at: { type: "string", description: "JSON array of ISO timestamps" } } } } } },
        responses: { 201: json({ type: "object", properties: { media: { type: "array", items: { $ref: "#/components/schemas/MediaUpload" } } } }), ...errorResponses },
      },
    },
    "/api/shows/{id}/media/{mediaId}/content": {
      get: { tags: ["Shows"], summary: "Serve media inline", security: [{ cookieAuth: [] }], parameters: [idParam("id", "Show ID"), idParam("mediaId", "Media ID")], responses: { 200: { description: "Binary media file" }, ...errorResponses } },
    },
    "/api/shows/{id}/media/{mediaId}/download": {
      get: { tags: ["Shows"], summary: "Download media attachment", security: [{ cookieAuth: [] }], parameters: [idParam("id", "Show ID"), idParam("mediaId", "Media ID")], responses: { 200: { description: "Binary media file attachment" }, ...errorResponses } },
    },
    "/api/shows/{id}/media/{mediaId}/public": {
      patch: {
        tags: ["Shows"],
        summary: "Approve or reject a media item for public viewing",
        security: [{ cookieAuth: [] }],
        parameters: [idParam("id", "Show ID"), idParam("mediaId", "Media ID")],
        requestBody: body({
          type: "object",
          required: ["is_public_approved"],
          properties: { is_public_approved: { type: "boolean" } },
        }),
        responses: { 200: json({ type: "object", properties: { media: { type: "array", items: { $ref: "#/components/schemas/MediaUpload" } } } }), ...errorResponses },
      },
    },
    "/api/shows/{id}/media/{mediaId}/social": {
      patch: {
        tags: ["Shows"],
        summary: "Approve or reject a media item for social media",
        security: [{ cookieAuth: [] }],
        parameters: [idParam("id", "Show ID"), idParam("mediaId", "Media ID")],
        requestBody: body({ type: "object", required: ["is_social_approved"], properties: { is_social_approved: { type: "boolean" } } }),
        responses: { 200: json({ type: "object", properties: { media: { type: "array", items: { $ref: "#/components/schemas/MediaUpload" } } } }), ...errorResponses },
      },
    },
    "/api/shows/{id}/media/{mediaId}": {
      delete: {
        tags: ["Shows"],
        summary: "Delete media for a show",
        security: [{ cookieAuth: [] }],
        parameters: [idParam("id", "Show ID"), idParam("mediaId", "Media ID")],
        requestBody: body({ type: "object", required: ["confirmation"], properties: { confirmation: { type: "string", example: "DELETE MEDIA" } } }),
        responses: { 200: json({ type: "object", properties: { deleted: { type: "object", properties: { id: { type: "string", format: "uuid" }, original_filename: { type: "string" } } } } }), ...errorResponses },
      },
    },
    "/api/inventory-items": resourcePaths("Inventory", "inventory_items", "inventory_item", "InventoryItem", "Inventory item", "InventoryItemInput"),
    "/api/inventory-items/{id}": resourceItemPaths("Inventory", "inventory_item", "InventoryItem", "Inventory item", "InventoryItemInput", "invalid_inventory_item_id"),
    "/api/clients": resourcePaths("Clients", "clients", "client", "Client", "Client", "ClientInput"),
    "/api/clients/{id}": resourceItemPaths("Clients", "client", "Client", "Client", "ClientInput", "invalid_client_id"),
    "/api/clients/merge": {
      post: {
        tags: ["Clients"],
        summary: "Merge placeholder source clients into a survivor client",
        security: [{ cookieAuth: [] }],
        requestBody: body({ type: "object", required: ["survivor_client_id", "source_client_ids"], properties: { survivor_client_id: { type: "string", format: "uuid" }, source_client_ids: { type: "array", items: { type: "string", format: "uuid" } } } }),
        responses: { 200: json({ type: "object", properties: { clients: { type: "array", items: { $ref: "#/components/schemas/Client" } } } }), ...errorResponses },
      },
    },
    "/api/venues": resourcePaths("Venues", "venues", "venue", "Venue", "Venue", "VenueInput"),
    "/api/venues/{id}": resourceItemPaths("Venues", "venue", "Venue", "Venue", "VenueInput", "invalid_venue_id"),
    "/api/packages": resourcePaths("Packages", "packages", "package", "Package", "Package", "PackageInput"),
    "/api/packages/{id}": resourceItemPaths("Packages", "package", "Package", "Package", "PackageInput", "invalid_package_id"),
    "/api/labor-rates": resourcePaths("Labor Rates", "labor_rates", "labor_rate", "LaborRate", "Labor rate", "LaborRateInput"),
    "/api/labor-rates/{id}": resourceItemPaths("Labor Rates", "labor_rate", "LaborRate", "Labor rate", "LaborRateInput", "invalid_labor_rate_id"),
    "/api/google-calendar/status": {
      get: {
        tags: ["Google Calendar"],
        summary: "Get Google Calendar configuration and connection status",
        security: [{ cookieAuth: [] }],
        responses: { 200: json({ type: "object", properties: { configured: { type: "boolean" }, connected: { type: "boolean" }, calendar_id: { type: "string", nullable: true }, calendar_summary: { type: "string", nullable: true } } }), 500: errorResponses[500] },
      },
    },
    "/api/google-calendar/connect": {
      get: {
        tags: ["Google Calendar"],
        summary: "Start Google Calendar OAuth flow",
        security: [{ cookieAuth: [] }],
        parameters: [{ name: "return_to", in: "query", schema: { type: "string", default: "/settings" } }],
        responses: { 302: { description: "Redirects to Google OAuth" }, 500: errorResponses[500] },
      },
    },
    "/api/google-calendar/callback": {
      get: {
        tags: ["Google Calendar"],
        summary: "Google OAuth callback",
        parameters: [{ name: "code", in: "query", schema: { type: "string" } }, { name: "state", in: "query", schema: { type: "string" } }],
        responses: { 302: { description: "Redirects back to the client settings page" } },
      },
    },
    "/api/google-calendar/disconnect": {
      post: { tags: ["Google Calendar"], summary: "Disconnect Google Calendar and clear synced event IDs", security: [{ cookieAuth: [] }], responses: { 200: okResponse, 500: errorResponses[500] } },
    },
    "/api/google-calendar/shows/sync-all": {
      post: {
        tags: ["Google Calendar"],
        summary: "Sync schedulable show items to Google Calendar",
        security: [{ cookieAuth: [] }],
        responses: { 200: json({ type: "object", properties: { ok: { type: "boolean" }, synced: { type: "array", items: { type: "object", additionalProperties: true } } } }), 400: errorResponses[400], 409: json("#/components/schemas/ErrorResponse", "Calendar not connected or reconnect required"), 500: errorResponses[500] },
      },
    },
  },
};

Object.assign(openApiSpec.components.schemas, {
  InventoryRelation: {
    type: "object",
    required: ["inventory_item_id", "quantity"],
    properties: {
      inventory_item_id: { type: "string", format: "uuid" },
      quantity: { type: "integer", minimum: 1 },
    },
  },
  ShowInventoryItem: {
    type: "object",
    properties: {
      inventory_item_id: { type: "string", format: "uuid" },
      name: { type: "string" },
      quantity: { type: "integer" },
      automatic_quantity: { type: "integer" },
      is_container: { type: "boolean" },
      is_rentable: { type: "boolean" },
      container_ids: { type: "array", items: { type: "string", format: "uuid" } },
    },
  },
  InventoryItemInput: {
    type: "object",
    required: ["name"],
    properties: {
      name: { type: "string" },
      is_rentable: { type: "boolean", default: true, description: "Containers always have is_rentable=false. Non-rentable inventory has zero rental price." },
      is_container: { type: "boolean", default: false },
      linked_items: { type: "array", items: { $ref: "#/components/schemas/InventoryRelation" }, description: "Automatically included per unit on shows, without extra rental charges. Circular links are rejected." },
      contents: { type: "array", items: { $ref: "#/components/schemas/InventoryRelation" }, description: "Only containers have contents. Quantities are per owned container and contents are included on shows. Total allocated across all owned containers cannot exceed item stock; conflicting inventory edits return 409 container_quantity_exceeds_stock with stock_conflict details." },
      barcodes: { type: "array", items: { type: "string" }, description: "Unit barcodes for inventory items; at most one identifying barcode for a container." },
      total_quantity: { type: "integer", default: 0 },
      cost_cents: { type: "integer", default: 0 },
      default_rental_price_cents: { type: "integer", default: 0 },
    },
  },
  ClientInput: {
    type: "object",
    properties: {
      email: { type: "string", format: "email" },
      first_name: { type: "string" },
      last_name: { type: "string" },
      company_name: { type: "string" },
      phone: { type: "string" },
    },
  },
  VenueInput: {
    type: "object",
    required: ["name"],
    properties: {
      name: { type: "string" },
      address_line1: { type: "string" },
      address_line2: { type: "string" },
      city: { type: "string" },
      state: { type: "string" },
      postal_code: { type: "string" },
      contact_name: { type: "string" },
      contact_email: { type: "string", format: "email" },
      contact_phone: { type: "string" },
      load_in_notes: { type: "string" },
      parking_notes: { type: "string" },
      power_notes: { type: "string" },
    },
  },
  PackageInput: {
    type: "object",
    required: ["package_name"],
    properties: {
      package_name: { type: "string" },
      default_rental_price_cents: { type: "integer", nullable: true },
      items: {
        type: "array",
        items: {
          type: "object",
          required: ["inventory_item_id", "quantity"],
          properties: {
            inventory_item_id: { type: "string", format: "uuid" },
            quantity: { type: "integer", minimum: 1 },
          },
        },
      },
    },
  },
  LaborRateInput: {
    type: "object",
    required: ["name", "rate_cents"],
    properties: {
      name: { type: "string" },
      rate_cents: { type: "integer" },
      pays_before_scheduled_time: { type: "boolean" },
      charges_by_hour: { type: "boolean" },
      flat_minimum_hours: { type: "boolean", description: "Use the greater of scheduled and actual hours, round up to a configured minimum, and cap at the highest minimum." },
      hourly_rounding_threshold_minutes: { type: "integer" },
      possible_minimum_hours: { type: "array", items: { type: "number" } },
      effective_rate_changes: {
        type: "array",
        items: { $ref: "#/components/schemas/EffectiveRateChange" },
      },
      overtime_days: { type: "array", items: { type: "string", format: "date" } },
      overtime_time_ranges: { type: "array", items: { $ref: "#/components/schemas/OvertimeRange" } },
      overtime_after_hours: { type: "number", nullable: true },
      double_time_after_hours: { type: "number", nullable: true },
      two_point_five_time_after_hours: { type: "number", nullable: true },
      triple_time_after_hours: { type: "number", nullable: true },
      bonuses: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            name: { type: "string" },
            amount_cents: { type: "integer" },
          },
        },
      },
    },
  },
  ShowUpsertInput: {
    type: "object",
    properties: {
      title: { type: "string", nullable: true },
      status: { type: "string", enum: ["QUOTE", "CONFIRMED", "CANCELLED"], default: "QUOTE" },
      location_text: { type: "string", nullable: true },
      venue_id: { type: "string", format: "uuid", nullable: true },
      client_user_ids: { type: "array", items: { type: "string", format: "uuid" } },
      subtotal_override_cents: { type: "integer", nullable: true },
      discount_percent: { type: "number", default: 0 },
      paid_amount_cents: { type: "integer", default: 0 },
      paid_in_full: { type: "boolean", default: false },
      parameters: { type: "object", additionalProperties: { type: "string" } },
      schedule_items: { type: "array", items: { $ref: "#/components/schemas/ScheduleItem" } },
      labor_entries: { type: "array", items: { $ref: "#/components/schemas/LaborEntry" } },
      show_equipment_items: { type: "array", items: { $ref: "#/components/schemas/ShowEquipmentItem" } },
    },
  },
});

function resourcePaths(tag, listKey, itemKey, schemaName, displayName, inputSchemaName) {
  return {
    get: {
      tags: [tag],
      summary: `List ${displayName.toLowerCase()}s`,
      security: [{ cookieAuth: [] }],
      responses: {
        200: json({
          type: "object",
          properties: {
            [listKey]: { type: "array", items: { $ref: `#/components/schemas/${schemaName}` } },
          },
        }),
        ...errorResponses,
      },
    },
    post: {
      tags: [tag],
      summary: `Create ${displayName.toLowerCase()}`,
      security: [{ cookieAuth: [] }],
      requestBody: body({ $ref: `#/components/schemas/${inputSchemaName}` }),
      responses: {
        201: json({
          type: "object",
          properties: { [itemKey]: { $ref: `#/components/schemas/${schemaName}` } },
        }),
        ...errorResponses,
      },
    },
  };
}

function resourceItemPaths(tag, itemKey, schemaName, displayName, inputSchemaName) {
  return {
    patch: {
      tags: [tag],
      summary: `Update ${displayName.toLowerCase()}`,
      security: [{ cookieAuth: [] }],
      parameters: [idParam("id", `${displayName} ID`)],
      requestBody: body({ $ref: `#/components/schemas/${inputSchemaName}` }),
      responses: {
        200: json({
          type: "object",
          properties: { [itemKey]: { $ref: `#/components/schemas/${schemaName}` } },
        }),
        ...errorResponses,
      },
    },
    delete: {
      tags: [tag],
      summary: `Delete ${displayName.toLowerCase()}`,
      security: [{ cookieAuth: [] }],
      parameters: [idParam("id", `${displayName} ID`)],
      responses: { 200: okResponse, ...errorResponses },
    },
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function responseLabel(responses = {}) {
  return Object.entries(responses)
    .map(([code, response]) => `${code} ${response.description || ""}`.trim())
    .join(", ");
}

function schemaSnippet(operation) {
  const response = operation.responses?.["200"] || operation.responses?.["201"] || operation.responses?.["204"];
  if (!response?.content) return response?.description || "No response body";
  const schema = response.content["application/json"]?.schema;
  return JSON.stringify(schema, null, 2);
}

export function renderOpenApiPage() {
  const operations = Object.entries(openApiSpec.paths).flatMap(([apiPath, pathItem]) =>
    Object.entries(pathItem)
      .filter(([method]) => ["get", "post", "patch", "delete", "put"].includes(method))
      .map(([method, operation]) => ({ apiPath, method: method.toUpperCase(), operation }))
  );

  const rows = operations.map(({ apiPath, method, operation }) => `
    <article class="endpoint">
      <div class="headline">
        <span class="method ${method.toLowerCase()}">${method}</span>
        <code>${escapeHtml(apiPath)}</code>
      </div>
      <p>${escapeHtml(operation.summary || "")}</p>
      <p class="meta">Tags: ${escapeHtml((operation.tags || []).join(", ") || "None")} | Responses: ${escapeHtml(responseLabel(operation.responses))}</p>
      <details>
        <summary>Response schema</summary>
        <pre>${escapeHtml(schemaSnippet(operation))}</pre>
      </details>
    </article>
  `).join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(openApiSpec.info.title)}</title>
  <style>
    :root { color-scheme: light; --ink: #172026; --muted: #5f6d75; --line: #d9e0e5; --soft: #f6f8f9; --brand: #12636f; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--ink); background: #fbfcfc; }
    header { padding: 32px min(5vw, 56px) 20px; border-bottom: 1px solid var(--line); background: #fff; }
    main { padding: 24px min(5vw, 56px) 48px; }
    h1 { margin: 0 0 8px; font-size: clamp(1.75rem, 3vw, 2.4rem); letter-spacing: 0; }
    p { margin: 8px 0; color: var(--muted); line-height: 1.45; }
    a { color: var(--brand); font-weight: 650; }
    .endpoint { border: 1px solid var(--line); border-radius: 8px; background: #fff; padding: 16px; margin: 0 0 12px; }
    .headline { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
    code, pre { font-family: "SFMono-Regular", Consolas, "Liberation Mono", monospace; }
    code { font-size: .95rem; color: #21313a; }
    pre { overflow: auto; padding: 14px; border-radius: 6px; background: var(--soft); border: 1px solid var(--line); font-size: .85rem; }
    summary { cursor: pointer; color: var(--brand); font-weight: 700; margin-top: 10px; }
    .method { min-width: 68px; text-align: center; border-radius: 5px; padding: 5px 8px; color: #fff; font-size: .78rem; font-weight: 800; }
    .get { background: #1864ab; } .post { background: #2b8a3e; } .patch { background: #b46b00; } .delete { background: #c92a2a; }
    .meta { font-size: .9rem; }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(openApiSpec.info.title)}</h1>
    <p>${escapeHtml(openApiSpec.info.description)}</p>
    <p><a href="/api-docs.json">Open raw OpenAPI JSON</a></p>
  </header>
  <main>${rows}</main>
</body>
</html>`;
}
