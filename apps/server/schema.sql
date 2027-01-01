-- apps/server/schema.sql

-- Extensions (requires sufficient privileges when applying this schema)
create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null check (position('@' in email) > 1),
  password_hash text,
  first_name text,
  last_name text,
  company_name text,
  phone text,
  is_created boolean not null default false,
  created_at timestamptz default now()
);

alter table users
  alter column email drop not null;

alter table users
  add column if not exists phone text;

alter table users
  add column if not exists company_name text;

alter table users add column if not exists email_signature text not null default '';

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),

  from_user_id uuid not null references users(id) on delete cascade,
  to_user_id uuid not null references users(id) on delete cascade,

  body text not null,
  subject text,
  is_filtered boolean not null default false,
  filter_reasons text[] not null default '{}',
  created_at timestamptz not null default now()
);

alter table messages
  add column if not exists is_filtered boolean not null default false;

alter table messages
  add column if not exists filter_reasons text[] not null default '{}';

alter table messages
  add column if not exists email_message_id text;

create index if not exists messages_email_message_id_idx
  on messages(email_message_id)
  where email_message_id is not null;

-- Email provider metadata: additive, with original bodies preserved.
alter table messages add column if not exists email_raw bytea;
alter table messages add column if not exists email_in_reply_to text;
alter table messages add column if not exists email_references text[] not null default '{}';
alter table messages add column if not exists email_provider text;
alter table messages add column if not exists email_thread_id text;
alter table messages add column if not exists email_sent_at timestamptz;
alter table messages add column if not exists email_reply_to text;
alter table messages add column if not exists email_from_header text;
alter table messages add column if not exists delivery_channel text not null default 'email' check (delivery_channel in ('email','platform'));
alter table messages add column if not exists reply_to_message_id uuid references messages(id) on delete set null;
create index if not exists messages_reply_to_message_idx on messages(reply_to_message_id) where reply_to_message_id is not null;
alter table messages add column if not exists email_to_header text;
alter table messages add column if not exists email_cc_header text;
create index if not exists messages_email_thread_idx on messages(email_provider,email_thread_id) where email_thread_id is not null;

create table if not exists analytics_visitors (
  visitor_id text primary key,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ip_hash text,
  user_agent text,
  referrer text,
  landing_path text
);

create table if not exists analytics_events (
  id uuid primary key default gen_random_uuid(),
  visitor_id text not null references analytics_visitors(visitor_id) on delete cascade,
  session_id text,
  event_name text not null,
  path text not null,
  title text,
  referrer text,
  element_text text,
  element_selector text,
  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);

alter table analytics_visitors
  add column if not exists user_id uuid references users(id) on delete set null;

alter table analytics_visitors
  add column if not exists fingerprint_id text;

alter table analytics_events
  add column if not exists user_id uuid references users(id) on delete set null;

alter table analytics_events
  add column if not exists fingerprint_id text;

create table if not exists analytics_fingerprints (
  fingerprint_id text primary key,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  traits jsonb not null default '{}'::jsonb,
  visitor_count int not null default 0
);

alter table analytics_visitors
  drop constraint if exists analytics_visitors_fingerprint_id_fkey;

alter table analytics_visitors
  add constraint analytics_visitors_fingerprint_id_fkey
  foreign key (fingerprint_id) references analytics_fingerprints(fingerprint_id) on delete set null;

alter table analytics_events
  drop constraint if exists analytics_events_fingerprint_id_fkey;

alter table analytics_events
  add constraint analytics_events_fingerprint_id_fkey
  foreign key (fingerprint_id) references analytics_fingerprints(fingerprint_id) on delete set null;

create index if not exists analytics_events_occurred_at_idx
  on analytics_events(occurred_at desc);

create index if not exists analytics_events_visitor_idx
  on analytics_events(visitor_id, occurred_at desc);

create index if not exists analytics_events_event_name_idx
  on analytics_events(event_name, occurred_at desc);

create index if not exists analytics_events_fingerprint_idx
  on analytics_events(fingerprint_id, occurred_at desc)
  where fingerprint_id is not null;

create table if not exists analytics_bot_events (
  id uuid primary key default gen_random_uuid(),
  event_name text not null,
  path text not null,
  method text not null,
  reason text not null,
  ip_hash text,
  user_agent text,
  referrer text,
  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);

create index if not exists analytics_bot_events_occurred_at_idx
  on analytics_bot_events(occurred_at desc);

create index if not exists analytics_bot_events_reason_idx
  on analytics_bot_events(reason, occurred_at desc);

create table if not exists analytics_garbage_ips (
  ip_hash text primary key,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  probe_count int not null default 0,
  is_garbage boolean not null default false,
  reasons text[] not null default '{}'::text[],
  sample_paths text[] not null default '{}'::text[]
);

create index if not exists analytics_garbage_ips_last_seen_idx
  on analytics_garbage_ips(last_seen_at desc);

create index if not exists analytics_garbage_ips_is_garbage_idx
  on analytics_garbage_ips(is_garbage, last_seen_at desc);

create table if not exists venues (
  id uuid primary key default gen_random_uuid(),

  name text not null,
  address_line1 text,
  address_line2 text,
  city text,
  state text,
  postal_code text,

  contact_name text,
  contact_email text,
  contact_phone text,

  load_in_notes text,
  parking_notes text,
  power_notes text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists shows (
  id uuid primary key default gen_random_uuid(),

  client_user_id uuid references users(id) on delete set null,
  venue_id uuid references venues(id) on delete set null,

  title text,
  status text not null default 'new'
    check (status in ('new', 'quoted', 'confirmed', 'completed', 'cancelled')),

  starts_at timestamptz,
  ends_at timestamptz,
  location_text text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

alter table shows
  add column if not exists client_user_id uuid references users(id) on delete set null;

alter table shows
  add column if not exists venue_id uuid references venues(id) on delete set null;

alter table shows
  add column if not exists title text;

alter table shows
  add column if not exists status text not null default 'new';

alter table shows
  add column if not exists starts_at timestamptz;

alter table shows
  add column if not exists ends_at timestamptz;

alter table shows
  add column if not exists location_text text;

alter table shows
  add column if not exists show_importance text not null default 'setup_support';

alter table shows
  add column if not exists updated_at timestamptz not null default now();

alter table shows
  add column if not exists subtotal_override_cents int;

alter table shows
  add column if not exists discount_percent numeric(5,2) not null default 0;

alter table shows
  add column if not exists paid_amount_cents int not null default 0;

alter table shows
  add column if not exists paid_in_full boolean not null default false;

alter table shows
  add column if not exists deleted_at timestamptz;

alter table shows
  drop constraint if exists shows_subtotal_override_cents_check;

alter table shows
  add constraint shows_subtotal_override_cents_check
  check (subtotal_override_cents is null or subtotal_override_cents >= 0);

alter table shows
  drop constraint if exists shows_discount_percent_check;

alter table shows
  add constraint shows_discount_percent_check
  check (discount_percent >= 0 and discount_percent <= 100);

alter table shows
  drop constraint if exists shows_paid_amount_cents_check;

alter table shows
  add constraint shows_paid_amount_cents_check
  check (paid_amount_cents >= 0);

alter table shows
  drop constraint if exists shows_show_importance_check;

alter table shows
  add constraint shows_show_importance_check
  check (show_importance in (
    'setup_support',
    'a2',
    'v1',
    'l1',
    'l2',
    'a1',
    'monitor_tech_a2',
    'unimportant_stagehand',
    'support_role',
    'standard_support',
    'featured_production',
    'full_waddell_production'
  ));

create table if not exists show_clients (
  show_id uuid not null references shows(id) on delete cascade,
  client_user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),

  primary key (show_id, client_user_id)
);

create table if not exists show_document_sends (
  id uuid primary key default gen_random_uuid(),
  show_id uuid not null references shows(id) on delete cascade,
  document_type text not null check (document_type in ('quote', 'invoice', 'contract')),
  document_number text not null,
  recipient_user_id uuid not null references users(id) on delete cascade,
  bcc_user_id uuid references users(id) on delete set null,
  sent_at timestamptz not null default now()
);

create index if not exists show_document_sends_show_idx
  on show_document_sends(show_id, document_type, sent_at desc);

create index if not exists show_document_sends_recipient_idx
  on show_document_sends(recipient_user_id, sent_at desc);

insert into show_clients (show_id, client_user_id)
select id, client_user_id
from shows
where client_user_id is not null
on conflict do nothing;

create index if not exists show_clients_client_user_idx
  on show_clients(client_user_id);

create table if not exists show_schedule_items (
  id uuid primary key default gen_random_uuid(),
  show_id uuid not null references shows(id) on delete cascade,
  venue_id uuid references venues(id) on delete set null,

  item_type text not null default 'OTHER',
  starts_at timestamptz,
  ends_at timestamptz,
  notes text,
  sort_order int not null default 0,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

alter table show_schedule_items
  add column if not exists item_type text not null default 'OTHER';

alter table show_schedule_items
  add column if not exists starts_at timestamptz;

alter table show_schedule_items
  add column if not exists ends_at timestamptz;

alter table show_schedule_items
  add column if not exists notes text;

alter table show_schedule_items
  add column if not exists sort_order int not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'show_schedule_items_item_type_check'
      and conrelid = 'show_schedule_items'::regclass
  ) and exists (
    -- The legacy check applies only before item_type is upgraded to an enum.
    select 1
    from pg_attribute
    where attrelid = 'show_schedule_items'::regclass
      and attname = 'item_type'
      and atttypid = 'text'::regtype
  ) then
    alter table show_schedule_items
      add constraint show_schedule_items_item_type_check
      check (item_type in ('LOAD_IN', 'SHOW_DAY', 'LOAD_OUT', 'TRAVEL_DAY', 'SHOP_DAY', 'OTHER'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'show_schedule_items_time_check'
      and conrelid = 'show_schedule_items'::regclass
  ) then
    alter table show_schedule_items
      add constraint show_schedule_items_time_check
      check (ends_at is null or starts_at is null or ends_at >= starts_at);
  end if;
end $$;

create index if not exists show_schedule_items_show_idx
  on show_schedule_items(show_id);

create table if not exists labor_rates (
  id uuid primary key default gen_random_uuid(),

  name text not null,
  rate_cents int not null check (rate_cents >= 0),
  pays_before_scheduled_time boolean not null default false,
  charges_by_hour boolean not null default false,
  flat_minimum_hours boolean not null default false,
  hourly_rounding_threshold_minutes int not null default 1
    check (hourly_rounding_threshold_minutes between 0 and 59),
  possible_minimum_hours numeric(6,2)[] not null default '{}'::numeric(6,2)[],
  effective_rate_changes jsonb not null default '[]'::jsonb,
  overtime_days text[] not null default '{}'::text[],
  overtime_after_hours numeric(6,2),
  double_time_after_hours numeric(6,2),
  two_point_five_time_after_hours numeric(6,2),
  triple_time_after_hours numeric(6,2),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists labor_rate_bonuses (
  id uuid primary key default gen_random_uuid(),
  labor_rate_id uuid not null references labor_rates(id) on delete cascade,
  name text not null,
  amount_cents int not null check (amount_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists labor_rate_bonuses_labor_rate_idx
  on labor_rate_bonuses(labor_rate_id);

alter table labor_rates
  add column if not exists pays_before_scheduled_time boolean not null default false;

alter table labor_rates
  add column if not exists charges_by_hour boolean not null default false;

alter table labor_rates
  add column if not exists flat_minimum_hours boolean not null default false;

alter table labor_rates
  add column if not exists hourly_rounding_threshold_minutes int not null default 1;

alter table labor_rates
  add column if not exists effective_rate_changes jsonb not null default '[]'::jsonb;

alter table labor_rates
  drop constraint if exists labor_rates_hourly_rounding_threshold_minutes_check;

alter table labor_rates
  add constraint labor_rates_hourly_rounding_threshold_minutes_check
  check (hourly_rounding_threshold_minutes between 0 and 59);

alter table labor_rates
  add column if not exists overtime_days text[] not null default '{}'::text[];

alter table labor_rates
  add column if not exists overtime_after_hours numeric(6,2);

alter table labor_rates
  add column if not exists double_time_after_hours numeric(6,2);

alter table labor_rates
  add column if not exists two_point_five_time_after_hours numeric(6,2);

alter table labor_rates
  add column if not exists triple_time_after_hours numeric(6,2);

alter table labor_rates
  drop constraint if exists labor_rates_overtime_after_hours_check;

alter table labor_rates
  add constraint labor_rates_overtime_after_hours_check
  check (
    (overtime_after_hours is null or overtime_after_hours >= 0)
    and (double_time_after_hours is null or double_time_after_hours >= 0)
    and (two_point_five_time_after_hours is null or two_point_five_time_after_hours >= 0)
    and (triple_time_after_hours is null or triple_time_after_hours >= 0)
  );

alter table labor_rates
  drop constraint if exists labor_rates_overtime_time_ranges_check;

alter table labor_rates
  drop column if exists overtime_time_ranges;

alter table show_schedule_items
  add column if not exists labor_rate_id uuid references labor_rates(id) on delete set null;

create index if not exists show_schedule_items_labor_rate_idx
  on show_schedule_items(labor_rate_id);

create table if not exists inventory_item (
  id uuid primary key default gen_random_uuid(),

  name text not null,
  total_quantity int not null default 0 check (total_quantity >= 0),
  cost_cents int not null default 0 check (cost_cents >= 0),
  default_rental_price_cents int not null default 0 check (default_rental_price_cents >= 0),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table inventory_item
  add column if not exists barcode text;

create index if not exists inventory_item_name_idx
  on inventory_item(lower(name));

create unique index if not exists inventory_item_barcode_unique_idx
  on inventory_item(barcode)
  where barcode is not null and barcode <> '';

create table if not exists inventory_item_barcodes (
  id uuid primary key default gen_random_uuid(),
  inventory_item_id uuid not null references inventory_item(id) on delete cascade,
  barcode text not null,
  created_at timestamptz not null default now(),
  unique (barcode)
);

insert into inventory_item_barcodes (inventory_item_id, barcode)
select id, barcode
from inventory_item
where barcode is not null and barcode <> ''
on conflict (barcode) do nothing;

create index if not exists inventory_item_barcodes_item_idx
  on inventory_item_barcodes(inventory_item_id);

-- Existing inventory remains rentable. Containers and support items carry no rental price.
alter table inventory_item
  add column if not exists is_rentable boolean not null default true;
alter table inventory_item
  add column if not exists is_container boolean not null default false;
alter table inventory_item
  drop constraint if exists inventory_item_rentability_check;
alter table inventory_item
  add constraint inventory_item_rentability_check check (
    (not is_container or not is_rentable)
    and (is_rentable or default_rental_price_cents = 0)
  );

create table if not exists inventory_item_relations (
  inventory_item_id uuid not null references inventory_item(id) on delete cascade,
  related_item_id uuid not null references inventory_item(id) on delete restrict,
  relation_type text not null check (relation_type in ('linked', 'contents')),
  quantity int not null check (quantity > 0),
  primary key (inventory_item_id, related_item_id, relation_type),
  check (inventory_item_id <> related_item_id)
);
create index if not exists inventory_item_relations_related_idx
  on inventory_item_relations(related_item_id);

create table if not exists packages (
  id uuid primary key default gen_random_uuid(),
  package_name text not null,
  default_rental_price_cents int not null default 0 check (default_rental_price_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists package_inventory_items (
  package_id uuid not null references packages(id) on delete cascade,
  inventory_item_id uuid not null references inventory_item(id) on delete restrict,
  quantity int not null check (quantity > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (package_id, inventory_item_id)
);

create index if not exists packages_package_name_idx
  on packages(lower(package_name));

create index if not exists package_inventory_items_inventory_item_idx
  on package_inventory_items(inventory_item_id);

create table if not exists show_equipment_items (
  id uuid primary key default gen_random_uuid(),
  show_id uuid not null references shows(id) on delete cascade,
  package_id uuid references packages(id) on delete restrict,
  equipment_id uuid references inventory_item(id) on delete restrict,
  quantity int not null check (quantity > 0),
  price_cents int check (price_cents is null or price_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  check (
    (package_id is null and equipment_id is not null)
    or
    (package_id is not null and equipment_id is null)
  )
);

create index if not exists show_equipment_items_show_idx
  on show_equipment_items(show_id);

create index if not exists show_equipment_items_package_idx
  on show_equipment_items(package_id);

create index if not exists show_equipment_items_equipment_idx
  on show_equipment_items(equipment_id);

create table if not exists user_google_calendar_tokens (
  user_id uuid primary key references users(id) on delete cascade,
  access_token text not null,
  refresh_token text,
  calendar_id text,
  calendar_summary text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table user_google_calendar_tokens
  add column if not exists calendar_id text;

alter table user_google_calendar_tokens
  add column if not exists calendar_summary text;

alter table show_schedule_items
  add column if not exists google_calendar_id text;

alter table show_schedule_items
  add column if not exists google_event_id text;

alter table show_schedule_items
  add column if not exists google_event_html_link text;

alter table show_schedule_items
  add column if not exists google_synced_at timestamptz;

alter table show_schedule_items
  drop column if exists name;

alter table labor_rates
  drop column if exists unit;

create table if not exists show_labor_entries (
  id uuid primary key default gen_random_uuid(),
  show_id uuid not null references shows(id) on delete cascade,
  schedule_item_id uuid references show_schedule_items(id) on delete set null,
  person_user_id uuid references users(id) on delete set null,
  rate_id uuid references labor_rates(id) on delete set null,

  clock_in_at timestamptz,
  clock_out_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  check (clock_out_at is null or clock_in_at is null or clock_out_at >= clock_in_at)
);

create index if not exists show_labor_entries_show_idx
  on show_labor_entries(show_id);

create index if not exists show_labor_entries_schedule_item_idx
  on show_labor_entries(schedule_item_id);

create index if not exists show_labor_entries_rate_idx
  on show_labor_entries(rate_id);

create index if not exists show_labor_entries_person_open_idx
  on show_labor_entries(show_id, person_user_id)
  where clock_out_at is null;

create table if not exists custom_quotes (
  id uuid primary key default gen_random_uuid(),
  show_id uuid not null references shows(id) on delete cascade,

  total_cents int not null check (total_cents >= 0),
  description text,
  is_accepted boolean not null default false,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists custom_quotes_show_idx
  on custom_quotes(show_id);

create table if not exists media_uploads (
  id uuid primary key default gen_random_uuid(),

  venue_id uuid references venues(id) on delete set null,
  show_id uuid references shows(id) on delete set null,
  uploaded_by_user_id uuid references users(id) on delete set null,
  filename text not null
);

alter table media_uploads
  add column if not exists original_filename text;

alter table media_uploads
  add column if not exists storage_path text;

alter table media_uploads
  add column if not exists mime_type text;

alter table media_uploads
  add column if not exists byte_size bigint;

alter table media_uploads
  add column if not exists taken_at timestamptz;

alter table media_uploads
  add column if not exists uploaded_at timestamptz not null default now();

alter table media_uploads
  add column if not exists compressed_at timestamptz;

alter table media_uploads
  add column if not exists compressed_from_media_upload_id uuid references media_uploads(id) on delete cascade;

alter table media_uploads
  drop constraint if exists media_uploads_compressed_from_media_upload_id_fkey;

alter table media_uploads
  add constraint media_uploads_compressed_from_media_upload_id_fkey
  foreign key (compressed_from_media_upload_id) references media_uploads(id) on delete set null;

alter table media_uploads
  add column if not exists is_public_approved boolean;

alter table media_uploads
  add column if not exists is_social_approved boolean;

create index if not exists media_uploads_venue_idx
  on media_uploads(venue_id);

create index if not exists media_uploads_show_idx
  on media_uploads(show_id);

-- Each email signs its immutable contract snapshot, independently of later show edits.
create table if not exists contract_signing_requests (
  id uuid primary key default gen_random_uuid(),
  show_id uuid not null references shows(id) on delete cascade,
  recipient_user_id uuid references users(id) on delete set null,
  recipient_name text not null,
  recipient_email text not null,
  token_hash text not null unique,
  document_snapshot jsonb not null,
  original_pdf bytea not null,
  original_sha256 text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  revoked_at timestamptz,
  signed_at timestamptz,
  signature jsonb,
  signer_ip text,
  signer_user_agent text,
  signed_media_upload_id uuid references media_uploads(id) on delete set null,
  signed_sha256 text
);

create index if not exists contract_signing_requests_show_idx on contract_signing_requests(show_id);

create unique index if not exists media_uploads_compressed_variant_unique_idx
  on media_uploads(compressed_from_media_upload_id)
  where compressed_from_media_upload_id is not null;

create table if not exists show_expenses (
  id uuid primary key default gen_random_uuid(),
  show_id uuid not null references shows(id) on delete cascade,
  name text not null,
  amount_cents int not null check (amount_cents >= 0),
  is_reimbursable boolean not null default false,
  receipt_media_upload_id uuid references media_uploads(id) on delete set null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table show_expenses
  add column if not exists is_reimbursable boolean not null default false;

alter table show_expenses
  add column if not exists receipt_media_upload_id uuid references media_uploads(id) on delete set null;

alter table show_expenses
  add column if not exists sort_order int not null default 0;

create index if not exists show_expenses_show_idx
  on show_expenses(show_id);

create index if not exists show_expenses_receipt_media_idx
  on show_expenses(receipt_media_upload_id);

-- Actual business overhead, recorded once on the date incurred.
create table if not exists overhead_expenses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  category text not null check (category in ('insurance', 'storage', 'software', 'vehicle', 'marketing', 'utilities', 'other')),
  amount_cents int not null check (amount_cents > 0),
  incurred_on date not null,
  created_at timestamptz not null default now()
);

-- Seed categories once; deleted unused categories stay deleted on schema reapplication.
do $$
begin
  if to_regclass('overhead_expense_categories') is null then
    create table overhead_expense_categories (
      id text primary key,
      name text not null check (length(trim(name)) between 1 and 100)
    );
    insert into overhead_expense_categories(id,name) values
      ('insurance','Insurance'), ('storage','Storage'), ('software','Software'),
      ('vehicle','Vehicle'), ('marketing','Marketing'), ('utilities','Utilities'), ('other','Other'),
      ('equipment','Equipment'), ('supplies','Supplies');
  end if;
end $$;
create unique index if not exists overhead_expense_categories_name_idx on overhead_expense_categories(lower(name));
alter table overhead_expenses drop constraint if exists overhead_expenses_category_check;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='overhead_expenses'::regclass and conname='overhead_expenses_category_fkey') then
    alter table overhead_expenses add constraint overhead_expenses_category_fkey
      foreign key(category) references overhead_expense_categories(id);
  end if;
end $$;
-- Receipts live with their expense and are included in normal PostgreSQL backups.
create table if not exists overhead_expense_receipts (
  expense_id uuid primary key references overhead_expenses(id) on delete cascade,
  filename text not null,
  content bytea not null check (octet_length(content) between 5 and 15728640),
  updated_at timestamptz not null default now()
);

create index if not exists overhead_expenses_date_idx on overhead_expenses(incurred_on);

create table if not exists event_pages (
  id uuid primary key default gen_random_uuid(),
  show_id uuid not null references shows(id) on delete cascade,

  slug text not null unique,
  title text not null,
  event_type text not null,
  city text not null,
  state text,
  venue_name text,
  services_provided text[] not null default '{}'::text[],
  equipment_used text,
  summary text,
  quote_cta text not null default 'Request a quote for your event',
  media_upload_ids uuid[] not null default '{}'::uuid[],
  is_published boolean not null default false,
  published_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table event_pages
  add column if not exists show_id uuid references shows(id) on delete cascade;

alter table event_pages
  add column if not exists slug text;

alter table event_pages
  add column if not exists title text;

alter table event_pages
  add column if not exists event_type text;

alter table event_pages
  alter column event_type drop not null;

alter table event_pages
  add column if not exists city text;

alter table event_pages
  alter column city drop not null;

alter table event_pages
  add column if not exists state text;

alter table event_pages
  add column if not exists venue_name text;

alter table event_pages
  add column if not exists services_provided text[] not null default '{}'::text[];

alter table event_pages
  add column if not exists equipment_used text;

alter table event_pages
  add column if not exists summary text;

alter table event_pages
  add column if not exists quote_cta text not null default 'Request a quote for your event';

alter table event_pages
  add column if not exists media_upload_ids uuid[] not null default '{}'::uuid[];

alter table event_pages
  add column if not exists is_published boolean not null default false;

alter table event_pages
  add column if not exists published_at timestamptz;

alter table event_pages
  add column if not exists created_at timestamptz not null default now();

alter table event_pages
  add column if not exists updated_at timestamptz not null default now();

-- Private author guidance, returned only by authenticated event-page endpoints.
alter table event_pages
  add column if not exists llm_instructions text not null default '';

create unique index if not exists event_pages_show_idx
  on event_pages(show_id);

create unique index if not exists event_pages_slug_idx
  on event_pages(slug);

create index if not exists event_pages_published_idx
  on event_pages(is_published, published_at desc);

create table if not exists app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists event_page_social_posts (
  id uuid primary key default gen_random_uuid(),
  event_page_id uuid not null references event_pages(id) on delete cascade,
  platform text not null,
  post_type text,
  body text not null,
  notes text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table event_page_social_posts
  add column if not exists event_page_id uuid references event_pages(id) on delete cascade;

alter table event_page_social_posts
  add column if not exists platform text;

alter table event_page_social_posts
  add column if not exists post_type text;

alter table event_page_social_posts
  add column if not exists body text;

alter table event_page_social_posts
  add column if not exists notes text;

alter table event_page_social_posts
  add column if not exists sort_order int not null default 0;

alter table event_page_social_posts
  add column if not exists created_at timestamptz not null default now();

alter table event_page_social_posts
  add column if not exists updated_at timestamptz not null default now();

create index if not exists event_page_social_posts_event_page_idx
  on event_page_social_posts(event_page_id, sort_order);

create table if not exists event_page_social_post_media (
  social_post_id uuid not null references event_page_social_posts(id) on delete cascade,
  media_upload_id uuid not null references media_uploads(id) on delete cascade,
  sort_order int not null default 0,
  primary key (social_post_id, media_upload_id)
);

alter table event_page_social_post_media
  add column if not exists social_post_id uuid references event_page_social_posts(id) on delete cascade;

alter table event_page_social_post_media
  add column if not exists media_upload_id uuid references media_uploads(id) on delete cascade;

alter table event_page_social_post_media
  add column if not exists sort_order int not null default 0;

create index if not exists event_page_social_post_media_post_idx
  on event_page_social_post_media(social_post_id, sort_order);

update media_uploads mu
set is_public_approved = true
where mu.is_public_approved is null
  and (
    exists (select 1 from event_pages ep where mu.id = any(ep.media_upload_ids))
    or exists (select 1 from event_page_social_post_media espm where espm.media_upload_id = mu.id)
  );

update media_uploads
set is_public_approved = false
where is_public_approved is null;

alter table media_uploads
  alter column is_public_approved set default false;

alter table media_uploads
  alter column is_public_approved set not null;

update media_uploads
set is_social_approved = is_public_approved
where is_social_approved is null;

alter table media_uploads
  alter column is_social_approved set default false;

alter table media_uploads
  alter column is_social_approved set not null;

do $$
declare
  page_record record;
  post_record record;
  media_record record;
  inserted_social_post_id uuid;
begin
  if exists (
    select 1
    from information_schema.columns
    where table_name = 'event_pages'
      and column_name = 'social_posts'
  ) then
    for page_record in
      execute 'select id, social_posts from event_pages where jsonb_typeof(social_posts) = ''array'''
    loop
      if exists (select 1 from event_page_social_posts where event_page_id = page_record.id) then
        continue;
      end if;

      for post_record in
        select value as post, ordinality - 1 as sort_order
        from jsonb_array_elements(page_record.social_posts) with ordinality
      loop
        if coalesce(post_record.post->>'platform', '') = '' or coalesce(post_record.post->>'text', '') = '' then
          continue;
        end if;

        insert into event_page_social_posts (event_page_id, platform, post_type, body, notes, sort_order)
        values (
          page_record.id,
          post_record.post->>'platform',
          nullif(post_record.post->>'post_type', ''),
          post_record.post->>'text',
          nullif(post_record.post->>'notes', ''),
          post_record.sort_order
        )
        returning id into inserted_social_post_id;

        if jsonb_typeof(post_record.post->'photo_ids') = 'array' then
          for media_record in
            select value as media_upload_id, ordinality - 1 as sort_order
            from jsonb_array_elements_text(post_record.post->'photo_ids') with ordinality
          loop
            if media_record.media_upload_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
              insert into event_page_social_post_media (social_post_id, media_upload_id, sort_order)
              select inserted_social_post_id, media_record.media_upload_id::uuid, media_record.sort_order
              where exists (
                select 1
                from media_uploads
                where id = media_record.media_upload_id::uuid
              )
              on conflict (social_post_id, media_upload_id) do update set sort_order = excluded.sort_order;
            end if;
          end loop;
        end if;
      end loop;
    end loop;
  end if;
end
$$;

alter table event_pages
  drop column if exists social_posts;

create table if not exists notes (
  id uuid primary key default gen_random_uuid(),

  venue_id uuid references venues(id) on delete set null,
  show_id uuid references shows(id) on delete set null,
  created_by_user_id uuid references users(id) on delete set null,

  body text not null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists notes_venue_idx
  on notes(venue_id);

create index if not exists notes_show_idx
  on notes(show_id);

create table if not exists show_parameter_definitions (
  id bigserial primary key,
  parent_id bigint references show_parameter_definitions(id) on delete cascade,

  key text not null,
  label text not null,
  description text,

  data_type text
    check (data_type in ('text', 'date', 'int', 'bool', 'json', 'select', 'multi_select')),

  is_required boolean default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),

  constraint param_or_option_check check (
    (parent_id is null and data_type is not null)
    or
    (parent_id is not null and data_type is null)
  )
);

alter table show_parameter_definitions
  add column if not exists is_active boolean not null default true;

-- Actual values for a given show and parameter
create table if not exists show_parameter_values (
  id bigserial primary key,

  show_id uuid not null references shows(id) on delete cascade,
  parameter_id bigint not null
    references show_parameter_definitions(id) on delete restrict,

  -- store value as text; convert in app based on data_type
  value text not null,

  created_at timestamptz not null default now(),

  -- one value per (show, parameter)
  unique (show_id, parameter_id)
);

create unique index if not exists show_param_parent_key_uq
  on show_parameter_definitions(key)
  where parent_id is null;

create unique index if not exists show_param_option_parent_key_uq
  on show_parameter_definitions(parent_id, key)
  where parent_id is not null;

insert into show_parameter_definitions
  (parent_id, key, label, description, data_type, is_required, sort_order)
values
  (null, 'name',     'Name',             'Requestor full name',                          'text',   true,  10),
  (null, 'email',    'Email',            'Primary contact email',                        'text',   true,  20),
  (null, 'phone',    'Phone',            'Optional contact phone number',                'text',   false, 30),
  (null, 'date',     'Event date',       'Event date',                                   'date',   true,  40),
  (null, 'location', 'Location / Venue', 'City, venue, or address',                      'text',   true,  50),
  (null, 'service',  'Service',          'Requested service type',                       'select', false, 60),
  (null, 'pkg',      'Package',          'Requested package tier',                       'select', false, 70),
  (null, 'audience', 'Audience size',    'Estimated audience size (free-form)',          'text',   false, 80),
  (null, 'notes',    'Notes',            'Schedule, load-in limits, stage size, mic count, etc.', 'text', false, 90)
on conflict do nothing;

insert into show_parameter_definitions
  (parent_id, key, label, description, data_type, is_required, sort_order)
values
  ((select id from show_parameter_definitions where key = 'service'), 'service:sound',    'Sound',         null, null, false, 10),
  ((select id from show_parameter_definitions where key = 'service'), 'service:lighting', 'Lighting',      null, null, false, 20),
  ((select id from show_parameter_definitions where key = 'service'), 'service:both',     'Both',          null, null, false, 30),

  ((select id from show_parameter_definitions where key = 'pkg'),     'pkg:essentials',   'Essentials',    null, null, false, 10),
  ((select id from show_parameter_definitions where key = 'pkg'),     'pkg:lights-sound', 'Lights + Sound',null, null, false, 20),
  ((select id from show_parameter_definitions where key = 'pkg'),     'pkg:showcase',     'Showcase',      null, null, false, 30),
  ((select id from show_parameter_definitions where key = 'pkg'),     'pkg:custom',       'Custom',        null, null, false, 40)
on conflict do nothing;

do $$
begin
  create type show_status as enum ('QUOTE', 'CONFIRMED', 'CANCELLED');
exception
  when duplicate_object then null;
end
$$;

alter table shows
  alter column status drop default;

alter table shows
  drop constraint if exists shows_status_check;

alter table shows
  alter column status type show_status
  using (
    case upper(status::text)
      when 'NEW' then 'QUOTE'
      when 'QUOTED' then 'QUOTE'
      when 'QUOTE' then 'QUOTE'
      when 'CONFIRMED' then 'CONFIRMED'
      when 'COMPLETED' then 'CONFIRMED'
      when 'CANCELLED' then 'CANCELLED'
      when 'CANCELED' then 'CANCELLED'
      else 'QUOTE'
    end
  )::show_status;

alter table shows
  alter column status set default 'QUOTE'::show_status;

do $$
begin
  create type schedule_item_type as enum ('load in', 'load out', 'show', 'travel day', 'prep');
exception
  when duplicate_object then null;
end
$$;

alter type schedule_item_type
  add value if not exists 'travel day';

alter table show_schedule_items
  drop constraint if exists show_schedule_items_item_type_check;

alter table show_schedule_items
  alter column item_type drop default;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_name = 'show_schedule_items'
      and column_name = 'item_type'
      and udt_name = 'schedule_item_type'
  ) then
    update show_schedule_items
    set item_type = (
      case
        when item_type::text in ('LOAD_IN', 'load in') then 'load in'
        when item_type::text in ('LOAD_OUT', 'load out') then 'load out'
        when item_type::text in ('SHOW_DAY', 'show day', 'SHOW', 'show') then 'show'
        when item_type::text in ('TRAVEL_DAY', 'travel day') then 'travel day'
        when item_type::text in ('SHOP_DAY', 'PREP', 'prep') then 'prep'
        else 'show'
      end
    )::schedule_item_type;
  else
    update show_schedule_items
    set item_type = case
      when item_type::text in ('LOAD_IN', 'load in') then 'load in'
      when item_type::text in ('LOAD_OUT', 'load out') then 'load out'
      when item_type::text in ('SHOW_DAY', 'show day', 'SHOW', 'show') then 'show'
      when item_type::text in ('TRAVEL_DAY', 'travel day') then 'travel day'
      when item_type::text in ('SHOP_DAY', 'PREP', 'prep') then 'prep'
      else 'show'
    end;

    alter table show_schedule_items
      alter column item_type type schedule_item_type
      using item_type::schedule_item_type;
  end if;
end
$$;

alter table show_schedule_items
  alter column item_type set default 'show'::schedule_item_type;

alter table shows
  drop constraint if exists shows_check;

alter table shows
  drop column if exists starts_at;

alter table shows
  drop column if exists ends_at;

alter table show_schedule_items
  drop constraint if exists show_schedule_items_minimum_hours_check;

alter table show_schedule_items
  drop column if exists minimum_hours;

alter table labor_rates
  add column if not exists possible_minimum_hours numeric(6,2)[] not null default '{}'::numeric(6,2)[];

alter table labor_rates
  add column if not exists overtime_days text[] not null default '{}'::text[];

alter table labor_rates
  add column if not exists overtime_after_hours numeric(6,2);

alter table labor_rates
  add column if not exists double_time_after_hours numeric(6,2);

alter table labor_rates
  add column if not exists two_point_five_time_after_hours numeric(6,2);

alter table labor_rates
  add column if not exists triple_time_after_hours numeric(6,2);

alter table labor_rates
  drop constraint if exists labor_rates_overtime_after_hours_check;

alter table labor_rates
  add constraint labor_rates_overtime_after_hours_check
  check (
    (overtime_after_hours is null or overtime_after_hours >= 0)
    and (double_time_after_hours is null or double_time_after_hours >= 0)
    and (two_point_five_time_after_hours is null or two_point_five_time_after_hours >= 0)
    and (triple_time_after_hours is null or triple_time_after_hours >= 0)
  );

alter table labor_rates
  drop constraint if exists labor_rates_overtime_time_ranges_check;

alter table labor_rates
  drop column if exists overtime_time_ranges;

alter table labor_rates
  add column if not exists overtime_time_ranges jsonb not null default '[]'::jsonb;

alter table labor_rates
  drop constraint if exists labor_rates_overtime_time_ranges_check;

alter table labor_rates
  add constraint labor_rates_overtime_time_ranges_check
  check (jsonb_typeof(overtime_time_ranges) = 'array');

alter table labor_rates
  drop constraint if exists labor_rates_effective_rate_changes_check;

alter table labor_rates
  add constraint labor_rates_effective_rate_changes_check
  check (jsonb_typeof(effective_rate_changes) = 'array');

alter table show_schedule_items
  add column if not exists labor_rate_id uuid references labor_rates(id) on delete set null;

create index if not exists show_schedule_items_labor_rate_idx
  on show_schedule_items(labor_rate_id);


/* session table auto-created by connect-pg-simple if missing */
/* docker exec -i waddell-sound-and-lights-db-1 psql -U postgres_production -d wsl -f - < apps/server/schema.sql */

/* docker exec -i waddell-sound-and-lights-db_dev-1 psql -U postgres -d wsl -f - < apps/server/schema.sql */

-- Labor billing history. Preserve legacy selections before removing old columns.
alter table labor_rates add column if not exists deleted_at timestamptz;

create table if not exists applied_labor_bonuses (
  id uuid primary key default gen_random_uuid(),
  schedule_item_id uuid references show_schedule_items(id) on delete cascade,
  labor_entry_id uuid references show_labor_entries(id) on delete cascade,
  bonus_id uuid not null,
  -- Migrated selections can reference a deleted definition. Preserve their ID;
  -- NULL means unknown historical details, never a confirmed zero-value bonus.
  name text,
  amount_cents int check (amount_cents >= 0),
  is_applied boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(schedule_item_id, labor_entry_id) = 1)
);
alter table applied_labor_bonuses alter column name drop not null;
alter table applied_labor_bonuses alter column amount_cents drop not null;

create unique index if not exists applied_labor_bonuses_schedule_bonus_idx
  on applied_labor_bonuses(schedule_item_id, bonus_id) where schedule_item_id is not null;
create unique index if not exists applied_labor_bonuses_actual_bonus_idx
  on applied_labor_bonuses(labor_entry_id, bonus_id) where labor_entry_id is not null;

-- One-time import: all selections, including missing definitions, become table
-- rows. Both old array formats are removed only after their rows are copied.
do $$
declare
  owner_table text;
  owner_column text;
  rate_column text;
  source_column text;
begin
  foreach owner_table in array array['show_schedule_items', 'show_labor_entries'] loop
    owner_column := case when owner_table = 'show_schedule_items' then 'schedule_item_id' else 'labor_entry_id' end;
    rate_column := case when owner_table = 'show_schedule_items' then 'labor_rate_id' else 'rate_id' end;
    foreach source_column in array array['selected_labor_bonus_ids', 'legacy_labor_bonus_ids'] loop
      if exists (select 1 from information_schema.columns
        where table_schema = current_schema() and table_name = owner_table and column_name = source_column) then
        execute format($migration$
          insert into applied_labor_bonuses (%I, bonus_id, name, amount_cents)
          select distinct owner.id, selected.bonus_id, b.name, b.amount_cents
          from %I owner cross join lateral unnest(owner.%I) selected(bonus_id)
          left join labor_rate_bonuses b on b.id = selected.bonus_id and b.labor_rate_id = owner.%I
          where selected.bonus_id is not null
          on conflict (%I, bonus_id) where %I is not null do nothing
        $migration$, owner_column, owner_table, source_column, rate_column, owner_column, owner_column);
        execute format('alter table %I drop column %I', owner_table, source_column);
      end if;
    end loop;
    -- Restoring definitions can resolve unknown details directly in the table.
    -- Existing names, amounts and enabled/disabled decisions are preserved.
    execute format($recovery$
      update applied_labor_bonuses ab set name = b.name, amount_cents = b.amount_cents, updated_at = now()
      from %I owner, labor_rate_bonuses b
      where ab.%I = owner.id and ab.bonus_id = b.id and b.labor_rate_id = owner.%I
        and ab.name is null and ab.amount_cents is null
    $recovery$, owner_table, owner_column, rate_column);
  end loop;
end;
$$;

create table if not exists show_labor_rates (
  show_id uuid not null references shows(id) on delete cascade,
  labor_rate_id uuid not null,
  rate jsonb not null check (jsonb_typeof(rate) = 'object'),
  primary key (show_id, labor_rate_id)
);

create or replace function capture_show_labor_rate() returns trigger language plpgsql as $$
declare selected_rate_id uuid;
begin
  if tg_table_name = 'show_schedule_items' then
    selected_rate_id := new.labor_rate_id;
  else
    selected_rate_id := new.rate_id;
  end if;
  insert into show_labor_rates (show_id, labor_rate_id, rate)
  select new.show_id, lr.id, to_jsonb(lr) - 'created_at' - 'updated_at'
  from labor_rates lr where lr.id = selected_rate_id
  for share
  on conflict do nothing;
  return new;
end;
$$;


do $$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'show_schedule_items'::regclass and tgname = 'capture_scheduled_labor_rate') then
    create trigger capture_scheduled_labor_rate after insert or update of labor_rate_id on show_schedule_items
      for each row execute function capture_show_labor_rate();
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'show_labor_entries'::regclass and tgname = 'capture_actual_labor_rate') then
    create trigger capture_actual_labor_rate after insert or update of rate_id on show_labor_entries
      for each row execute function capture_show_labor_rate();
  end if;
end $$;

-- Capture old terms only when the user explicitly edits a catalog rate. This
-- appends missing history before that edit; deployment itself copies no records.
create or replace function retain_referenced_show_rate() returns trigger language plpgsql as $$
begin
  insert into show_labor_rates (show_id, labor_rate_id, rate)
  select used.show_id, old.id, to_jsonb(old) - 'created_at' - 'updated_at'
  from (
    select show_id from show_schedule_items where labor_rate_id = old.id
    union select show_id from show_labor_entries where rate_id = old.id
  ) used
  on conflict do nothing;
  return new;
end;
$$;
do $$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'labor_rates'::regclass and tgname = 'retain_referenced_show_rate') then
    create trigger retain_referenced_show_rate before update on labor_rates
      for each row execute function retain_referenced_show_rate();
  end if;
end $$;

-- Instagram connection and durable publishing jobs.
create table if not exists instagram_connection (
  id integer primary key check (id = 1),
  account_id text not null,
  username text not null default '',
  access_token text not null,
  expires_at timestamptz,
  business_id text,
  config_id text not null,
  updated_at timestamptz not null default now()
);

create table if not exists instagram_publications (
  id uuid primary key default gen_random_uuid(),
  show_id uuid not null references shows(id) on delete cascade,
  -- Intentionally not a foreign key: marketing saves replace the draft rows.
  social_post_id uuid not null,
  snapshot jsonb not null,
  status text not null default 'queued' check (status in ('queued', 'preparing', 'processing', 'publishing', 'published', 'failed', 'unknown')),
  media_token text not null,
  media_expires_at timestamptz not null,
  container_id text,
  instagram_media_id text,
  error text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table instagram_connection add column if not exists login_method text not null default 'unified'
  check (login_method in ('unified', 'facebook'));

create index if not exists instagram_publications_show_idx on instagram_publications(show_id);
create index if not exists instagram_publications_active_idx on instagram_publications(created_at)
  where status in ('queued', 'preparing', 'processing', 'publishing');

-- Persistent scheduled jobs are claimed only once their requested time arrives.
alter table instagram_publications add column if not exists scheduled_at timestamptz;
alter table instagram_publications drop constraint if exists instagram_publications_status_check;
alter table instagram_publications add constraint instagram_publications_status_check
  check (status in ('queued', 'preparing', 'processing', 'publishing', 'published', 'failed', 'unknown', 'cancelled'));
create index if not exists instagram_publications_scheduled_idx on instagram_publications(scheduled_at)
  where status = 'queued';

alter table instagram_publications add column if not exists deleted_at timestamptz;
alter table instagram_publications add column if not exists deletion_status text
  check (deletion_status in ('failed', 'unknown', 'deleted'));
alter table instagram_publications add column if not exists deletion_error text;

-- Preserve deleted posts while preventing concurrent duplicate publication of a draft.
create unique index if not exists instagram_publications_current_post_idx
  on instagram_publications(social_post_id) where deleted_at is null;
alter table instagram_publications drop constraint if exists instagram_publications_social_post_id_key;

-- Ready shows reserve evenly spaced Instagram slots across the shared queue.
create table if not exists instagram_auto_schedule (
  id integer primary key check (id = 1),
  enabled boolean not null default false,
  posts_per_week integer not null default 3 check (posts_per_week between 1 and 21),
  last_slot_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into instagram_auto_schedule (id) values (1) on conflict (id) do nothing;
alter table instagram_publications add column if not exists auto_scheduled boolean not null default false;
create index if not exists instagram_publications_auto_queue_idx on instagram_publications(scheduled_at)
  where auto_scheduled and status = 'queued';

-- Automatic reply drafts, explicit approval and audit history.
create table if not exists reply_drafts (
  id uuid primary key default gen_random_uuid(),
  channel text not null,
  conversation_key text not null,
  source_id text not null,
  incoming_id text not null,
  recipient text not null,
  fingerprint text not null,
  revision integer not null default 1,
  status text not null check(status in ('generating','pending','failed','dismissed','sending','sent','unknown','stale')),
  body text not null default '',
  missing_information jsonb not null default '[]'::jsonb,
  error text,
  provider_message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(channel, conversation_key)
);
create table if not exists reply_draft_events (
  id bigint generated always as identity primary key,
  draft_id uuid not null references reply_drafts(id) on delete cascade,
  actor_id uuid references users(id) on delete set null,
  action text not null,
  revision integer not null,
  created_at timestamptz not null default now()
);

-- Old subject-only drafts cannot be approved for the new header-based threads.
update reply_drafts set status='stale', revision=revision+1,
  error='Email threading was upgraded. Generate and review a fresh draft.', updated_at=now()
where channel='email' and conversation_key not like 'email-thread:%' and status in ('pending','failed','generating');

-- Receipt retention matches the linked email message lifecycle.
create table if not exists inbound_email_events (
  owner_id uuid not null references users(id) on delete cascade,
  provider_id text not null,
  message_id uuid not null references messages(id) on delete cascade,
  primary key(owner_id,provider_id)
);

-- Durable, unsent email AI work survives browser navigation and server restarts.
create table if not exists email_ai_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users(id) on delete cascade,
  kind text not null check(kind in ('compose','reply')),
  dedupe_key text not null,
  input jsonb not null,
  status text not null default 'queued' check(status in ('queued','running','completed','failed')),
  result jsonb,
  error text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists email_ai_jobs_active_idx on email_ai_jobs(owner_id,dedupe_key) where status in ('queued','running');
create index if not exists email_ai_jobs_owner_idx on email_ai_jobs(owner_id,created_at desc);


alter table show_schedule_items drop column if exists selected_labor_bonus_ids;
alter table show_schedule_items drop column if exists legacy_labor_bonus_ids;
alter table show_labor_entries drop column if exists selected_labor_bonus_ids;
alter table show_labor_entries drop column if exists legacy_labor_bonus_ids;

-- Managed public pages reference existing assets; removal never deletes a source file.
create table if not exists site_pages (
  id uuid primary key default gen_random_uuid(),
  path text unique not null check (path ~ '^/[a-z0-9/-]*$'),
  kind text not null check(kind in ('about','home','service','event','article')),
  title text not null,
  description text not null default '',
  intro text not null default '',
  sections jsonb not null default '[]',
  faqs jsonb not null default '[]',
  testimonials jsonb not null default '[]',
  featured_event_ids uuid[] not null default '{}',
  related_paths text[] not null default '{}',
  is_published boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists site_page_media (
  page_id uuid not null references site_pages(id) on delete cascade,
  media_upload_id uuid not null references media_uploads(id) on delete cascade,
  role text not null default 'gallery' check(role in ('hero','gallery')),
  alt text not null,
  caption text not null default '',
  sort_order int not null default 0,
  primary key(page_id,media_upload_id)
);
create unique index if not exists site_page_hero_idx on site_page_media(page_id) where role='hero';
insert into site_pages(path,kind,title,description,intro,sections,is_published)
values('/about','about','About Waddell Sound & Lights',
'Meet Ryan Waddell: owner-operated live sound, lighting and event production across DC, Maryland and Northern Virginia.',
'I’m Ryan Waddell. I work directly with event organizers to plan and operate live sound, lighting and audiovisual production across DC, Maryland and Northern Virginia.',
'[{"heading":"One point of contact, from planning to showtime","body":"Work directly with the person advancing your event and operating your production. We coordinate the schedule, venue requirements and performer needs before load-in, then handle setup, sound checks, show operation and strike."},{"heading":"Production built around your event","body":"Clear speech for a presentation, balanced sound for a band and lighting that supports the room: the plan starts with your audience, venue and goals. Services include live mixing, stage and room lighting, microphone coordination, cabling and power planning."},{"heading":"Local knowledge and practical planning","body":"Based near Frederick, Maryland, serving Washington, DC, Gaithersburg, Bethesda and Northern Virginia. Share your venue, audience size, event date and production needs so we can build a practical proposal. Travel is available by arrangement."}]',true)
on conflict(path) do nothing;

-- Resource articles are seeded once; owner edits survive schema reapplication.
insert into site_pages(path,kind,title,description,intro,sections,related_paths,is_published) values('/learn/event-sound-production-cost','article','How much does sound production cost for an event?','An event sound quote should reflect the audience, venue, programme and crew time. A speaker hire price alone does not describe a complete production service. Start with the event brief so proposals cover the same work.','An event sound quote should reflect the audience, venue, programme and crew time. A speaker hire price alone does not describe a complete production service. Start with the event brief so proposals cover the same work.','[{"heading": "What changes the price?", "body": "Audience size and layout determine coverage. A spoken-word programme needs a different microphone and monitoring plan from a full band. Outdoor sites, long cable runs, difficult access, early setup and late collection can all add equipment or crew time. Share your venue address, timings, audience estimate and performer requirements before comparing proposals."}, {"heading": "Compare the scope, not just the total", "body": "Ask whether a quote includes delivery, setup, sound checks, an engineer during the event and pack-down. Check the operating hours, travel, access arrangements and any responsibilities assigned to the venue. A clear scope helps prevent missing services and unexpected changes."}, {"heading": "Prepare a useful quote request", "body": "Send the event date, expected attendance, floor plan or site photographs, running order and performer technical information. Tell us whether power and a weather-protected operating area are available. If your budget is fixed, share it so we can discuss priorities and explain any limits."}, {"heading": "Plan for changes", "body": "Extra performers, a larger audience or a longer programme may change the scope. Confirm the final schedule and production requirements before approving a proposal. We provide an event-specific written quote rather than an assumed price for an unknown site."}]'::jsonb,array['/services/live-sound'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,related_paths,is_published) values('/learn/pa-system-size-for-events','article','What size PA system does my event need?','The right sound system helps the whole audience hear clearly without overwhelming the people nearest the stage. Attendance matters, but the room layout, programme and listening areas matter too.','The right sound system helps the whole audience hear clearly without overwhelming the people nearest the stage. Attendance matters, but the room layout, programme and listening areas matter too.','[{"heading": "Describe the listening area", "body": "Tell us whether guests will be seated, standing or moving between spaces. A long room, a wide outdoor lawn and a small conference room need different coverage plans. Include the distance from the stage to the last audience position and any walls or obstructions."}, {"heading": "Match the system to the programme", "body": "Speech needs intelligibility across the audience. Live bands may also need low-frequency support and a separate stage monitoring plan. Background music and a headline concert should not be specified from the same attendance number alone."}, {"heading": "Account for the venue", "body": "Outdoor sound has different coverage and weather considerations from an enclosed room. Venue limits, neighbouring properties, power access and safe speaker positions should be discussed during planning. Share any sound restrictions set by the venue."}, {"heading": "Ask for a coverage plan", "body": "Rather than choosing equipment by wattage, ask how the proposed system will cover your audience and who will operate it. Send a venue plan, attendance estimate and programme when requesting a quote so we can explain the proposed approach."}]'::jsonb,array['/services/live-sound'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,related_paths,is_published) values('/learn/wedding-band-production','article','What equipment does a wedding band require?','A wedding band production plan connects the performers, venue and running order. Confirm what the band brings before booking additional sound and lighting, so responsibilities are clear.','A wedding band production plan connects the performers, venue and running order. Confirm what the band brings before booking additional sound and lighting, so responsibilities are clear.','[{"heading": "Start with the band\u2019s technical information", "body": "Request the band\u2019s input list, stage layout and monitoring requirements. Ask whether they bring microphones, stands, instrument connections, a mixing system or an engineer. Pass the current information to the production company rather than assuming every band has the same needs."}, {"heading": "Plan the other moments", "body": "Ceremony audio, reception speeches, background music and the evening performance may happen in different places. Include each location and timing in the brief. Discuss who supplies playback material and how the band\u2019s breaks will be covered."}, {"heading": "Coordinate access and sound checks", "body": "Confirm when the room is available, where equipment can be unloaded and how setup will work around guests and venue staff. Allow time for a sound check before the performance. Share venue noise limits and any restrictions on lighting or equipment placement."}, {"heading": "Book one coordinated scope", "body": "A written proposal should identify the sound system, microphones, monitoring, lighting and crew responsibilities. Send us the band\u2019s technical information, venue details and wedding schedule to build a production plan."}]'::jsonb,array['/services/wedding-audio'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,related_paths,is_published) values('/learn/concert-lighting-cost','article','How much does concert lighting cost?','Concert lighting cost depends on the stage, creative goals, available rigging and time needed to prepare and operate the show. Start by describing what the audience and performers need to see.','Concert lighting cost depends on the stage, creative goals, available rigging and time needed to prepare and operate the show. Start by describing what the audience and performers need to see.','[{"heading": "Separate visibility from effects", "body": "Front light helps the audience see performers. Colour, movement and changes between songs support the atmosphere. Decide which outcomes matter most before choosing effects, so the essential visibility is covered first."}, {"heading": "Understand the production scope", "body": "The quote may include lighting design, equipment, control, cabling, setup, programming, an operator and strike. Venue access, available hanging positions and rehearsal time affect the plan. Ask which services and operating hours are included."}, {"heading": "Share the venue constraints", "body": "Tell us the stage dimensions, audience position, ceiling height, available power and whether the event is outdoors. Do not assume an existing beam or structure is suitable for hanging equipment; rigging and structural arrangements must be agreed with the venue and qualified providers."}, {"heading": "Request a practical proposal", "body": "Send stage photographs, the performance schedule and reference images that communicate your goals. Share your budget so we can discuss priorities. The final quote should describe the agreed coverage and operation rather than a fixture count alone."}]'::jsonb,array['/services/event-lighting'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,related_paths,is_published) values('/learn/outdoor-concert-power','article','What are the power requirements for outdoor concerts?','Outdoor concert power needs a coordinated plan between the venue, production team and a qualified electrical or generator provider. Agree the supply before equipment arrives.','Outdoor concert power needs a coordinated plan between the venue, production team and a qualified electrical or generator provider. Agree the supply before equipment arrives.','[{"heading": "Provide a complete production brief", "body": "Sound, lighting, video and other event suppliers should each provide their requirements to the responsible power provider. Share operating times and equipment locations. Catering, vendors and other site loads need to be considered separately rather than silently added to production supplies."}, {"heading": "Confirm the supply with qualified people", "body": "Ask the venue or power provider to confirm capacity, distribution, protective arrangements and connection locations. Do not assume a nearby outlet is suitable because equipment can be plugged into it. Electrical design, temporary distribution and generator work belong with appropriately qualified providers."}, {"heading": "Plan for the outdoor site", "body": "Discuss weather protection, cable routes, public access, grounding and emergency arrangements with the responsible suppliers. Keep distribution and cable planning coordinated with stage positions and audience routes. Confirm who can safely isolate the supply if needed."}, {"heading": "Include power in the production advance", "body": "Send us a site plan, stage location, event schedule and details of the proposed power provider. We can supply our production requirements for the provider to incorporate into their plan. Agree responsibilities in writing before the event."}]'::jsonb,array['/services/live-sound'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,related_paths,is_published) values('/learn/professional-event-production','article','What is included in professional event production?','Professional production brings planning, equipment and people together so an event can run to an agreed programme. The exact service should be described in the proposal rather than left to assumptions.','Professional production brings planning, equipment and people together so an event can run to an agreed programme. The exact service should be described in the proposal rather than left to assumptions.','[{"heading": "Before the event", "body": "The production advance covers the schedule, venue access, performers or presenters, technical requirements and responsibilities. It may include a site discussion, document review and coordination with other suppliers. Finalise the running order and share changes early."}, {"heading": "Setup and preparation", "body": "Crew unload, position and connect the agreed equipment, check the system and prepare microphones, playback and lighting cues. The venue needs to provide the agreed access, working areas and power arrangements. Confirm when presenters or performers are available for checks."}, {"heading": "During and after the show", "body": "An operator manages the agreed production systems during the programme. After the event, crew power down, pack and remove the equipment within the agreed access window. Extra spaces, streaming, recording or extended hours should be specified separately."}, {"heading": "Know what your proposal covers", "body": "Look for clear equipment coverage, crew roles, service hours and venue requirements. Ask about exclusions and changes before approval. Send your date, venue, audience size and programme to request a complete production proposal."}]'::jsonb,array['/services/corporate-event-av'],true) on conflict(path) do nothing;

alter table site_pages add column if not exists ai_prompt text;
alter table site_pages add column if not exists ai_status text;
alter table site_pages add column if not exists ai_result jsonb;
alter table site_pages add column if not exists ai_error text;

-- Independently managed service and event pages. Existing URLs remain canonical.
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/services/live-sound','service','Live sound and audio engineering','Clear, consistent sound for performers, presenters and audiences. We plan coverage, stage inputs and monitoring around your programme and venue.','Clear, consistent sound for performers, presenters and audiences. We plan coverage, stage inputs and monitoring around your programme and venue.','[{"heading": "Audience coverage and mixing", "body": "Share the expected attendance, audience layout, performer input list and event schedule. We coordinate system setup, sound checks and live operation, with speech clarity and balanced musical coverage as the priorities."}, {"heading": "What to include in your enquiry", "body": "Send the event date, venue, expected attendance, access times and running order. We will confirm the available production scope, crew, responsibilities and pricing in a written proposal."}]'::jsonb,'[{"question": "Does the service include an engineer?", "answer": "Operation and crew hours are specified in your proposal. Tell us the setup, rehearsal and performance times so the quote covers the complete event."}]'::jsonb,array['/packages','/learn/professional-event-production'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/services/event-lighting','service','Event lighting','Lighting that makes performers visible and supports the mood of the room. We plan front light, colour and show operation around your venue and programme.','Lighting that makes performers visible and supports the mood of the room. We plan front light, colour and show operation around your venue and programme.','[{"heading": "Design, setup and show operation", "body": "Send stage dimensions, reference photographs and your running order. We coordinate practical positions, cabling and programming with the venue, then operate the agreed lighting plan during the event."}, {"heading": "What to include in your enquiry", "body": "Send the event date, venue, expected attendance, access times and running order. We will confirm the available production scope, crew, responsibilities and pricing in a written proposal."}]'::jsonb,'[{"question": "Can lighting be installed outdoors?", "answer": "Outdoor work requires a suitable weather, power and structural plan. We review the site and agree responsibilities with the venue and qualified suppliers before confirming a design."}]'::jsonb,array['/packages','/learn/professional-event-production'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/services/corporate-event-av','service','Corporate audiovisual production','Help every presenter be heard and every session run to plan. We coordinate microphones, playback and presentation support for meetings, panels and corporate programmes.','Help every presenter be heard and every session run to plan. We coordinate microphones, playback and presentation support for meetings, panels and corporate programmes.','[{"heading": "Presenters, sessions and transitions", "body": "Share the agenda, room layout, presenter count and media requirements. We plan microphone handovers, system checks and technical support around the session schedule, with clear responsibilities for presentation materials."}, {"heading": "What to include in your enquiry", "body": "Send the event date, venue, expected attendance, access times and running order. We will confirm the available production scope, crew, responsibilities and pricing in a written proposal."}]'::jsonb,'[{"question": "Can you support a panel discussion?", "answer": "Include the panel size, room layout, moderator requirements and audience questions in your brief. We will describe the microphone and operator plan in the proposal."}]'::jsonb,array['/packages','/learn/professional-event-production'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/services/led-video-wall-rental','service','LED video wall rental and production planning','Explore a video-wall solution for presentations, performances and event visuals. We scope the viewing requirements and confirm equipment availability and specialist support for your date.','Explore a video-wall solution for presentations, performances and event visuals. We scope the viewing requirements and confirm equipment availability and specialist support for your date.','[{"heading": "Screen planning starts with the audience", "body": "Tell us the viewing distance, available footprint, content format and whether the installation is indoors or outdoors. The proposal will confirm dimensions, mounting arrangements, crew responsibilities and available equipment before booking."}, {"heading": "What to include in your enquiry", "body": "Send the event date, venue, expected attendance, access times and running order. We will confirm the available production scope, crew, responsibilities and pricing in a written proposal."}]'::jsonb,'[{"question": "Is a video wall available for my event?", "answer": "Availability and the complete installation scope must be confirmed for your date and venue. Submit your brief to discuss an appropriate solution; this page is not a guarantee of inventory."}]'::jsonb,array['/packages','/learn/professional-event-production'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/services/sound-technician','service','Freelance technical support','Add practical sound engineering and production support to your team. We agree the role, hours and responsibilities with the production lead before the call.','Add practical sound engineering and production support to your team. We agree the role, hours and responsibilities with the production lead before the call.','[{"heading": "Fit the role to the production", "body": "Share the venue, schedule, technical brief and expected duties. Support can include audio operation, stage patching, preparation and load-in or strike within the agreed role. Equipment hire is specified separately."}, {"heading": "What to include in your enquiry", "body": "Send the event date, venue, expected attendance, access times and running order. We will confirm the available production scope, crew, responsibilities and pricing in a written proposal."}]'::jsonb,'[{"question": "Can I book crew without equipment?", "answer": "Yes, send the required role, location and working hours. Availability, responsibilities and any supplied equipment are confirmed in the written proposal."}]'::jsonb,array['/packages','/learn/professional-event-production'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/services/wedding-audio','service','Wedding audio and band production','Coordinate the ceremony, speeches and live performance with a practical audio plan. We work from your wedding schedule, venue details and band requirements.','Coordinate the ceremony, speeches and live performance with a practical audio plan. We work from your wedding schedule, venue details and band requirements.','[{"heading": "A clear plan for each part of the day", "body": "Tell us where the ceremony, speeches and reception will take place. Share the band\u2019s technical information, venue sound restrictions and access times so we can identify what is needed and coordinate handovers."}, {"heading": "What to include in your enquiry", "body": "Send the event date, venue, expected attendance, access times and running order. We will confirm the available production scope, crew, responsibilities and pricing in a written proposal."}]'::jsonb,'[{"question": "Can you work with our wedding band?", "answer": "Send the band\u2019s current input list and stage layout. We will confirm what the band supplies and what our production scope needs to include."}]'::jsonb,array['/packages','/learn/professional-event-production'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/event-types/concerts-festivals','event','Concerts and festivals','Production planning for live performances, artist changeovers and outdoor audiences.','Production planning for live performances, artist changeovers and outdoor audiences.','[{"heading": "Artists and running order", "body": "Send artist technical information, stage layouts, changeover timings and the audience plan. We coordinate the sound and lighting scope around the programme and agree site, power and weather responsibilities before the show."}, {"heading": "A proposal for your event", "body": "Your proposal identifies equipment coverage, crew roles, operating hours and the responsibilities agreed with the venue. Share your date, attendance estimate and production brief to discuss availability and a suitable plan."}]'::jsonb,'[{"question": "What do you need to prepare a quote?", "answer": "Send the event date, venue, attendance estimate and programme, plus any performer or presenter requirements. We will discuss the scope and confirm availability before booking."}]'::jsonb,array['/services/live-sound','/services/event-lighting'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/event-types/municipal-community-events','event','Municipal and community events','Clear announcements and dependable production planning for civic gatherings and community celebrations.','Clear announcements and dependable production planning for civic gatherings and community celebrations.','[{"heading": "Public spaces and varied programmes", "body": "Share the event footprint, audience access, performance schedule and announcement requirements. We coordinate with organizers and the venue on practical coverage, equipment locations and working times."}, {"heading": "A proposal for your event", "body": "Your proposal identifies equipment coverage, crew roles, operating hours and the responsibilities agreed with the venue. Share your date, attendance estimate and production brief to discuss availability and a suitable plan."}]'::jsonb,'[{"question": "What do you need to prepare a quote?", "answer": "Send the event date, venue, attendance estimate and programme, plus any performer or presenter requirements. We will discuss the scope and confirm availability before booking."}]'::jsonb,array['/services/live-sound','/services/event-lighting'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/event-types/corporate-events','event','Corporate events','Support presentations, panels and company events with clear sound and coordinated technical operation.','Support presentations, panels and company events with clear sound and coordinated technical operation.','[{"heading": "Make the agenda the starting point", "body": "Provide the agenda, presenter information, room layout and presentation requirements. We plan technical checks and transitions so speakers know where to go and what support is available."}, {"heading": "A proposal for your event", "body": "Your proposal identifies equipment coverage, crew roles, operating hours and the responsibilities agreed with the venue. Share your date, attendance estimate and production brief to discuss availability and a suitable plan."}]'::jsonb,'[{"question": "What do you need to prepare a quote?", "answer": "Send the event date, venue, attendance estimate and programme, plus any performer or presenter requirements. We will discuss the scope and confirm availability before booking."}]'::jsonb,array['/services/corporate-event-av','/services/led-video-wall-rental'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/event-types/wedding-band-production','event','Wedding band production','Bring the band, venue and wedding schedule into one coordinated production brief.','Bring the band, venue and wedding schedule into one coordinated production brief.','[{"heading": "Prepare the performance and the handovers", "body": "Share the band\u2019s technical information, venue access times, reception running order and sound restrictions. We agree the stage monitoring, audience sound and lighting scope before the day."}, {"heading": "A proposal for your event", "body": "Your proposal identifies equipment coverage, crew roles, operating hours and the responsibilities agreed with the venue. Share your date, attendance estimate and production brief to discuss availability and a suitable plan."}]'::jsonb,'[{"question": "What do you need to prepare a quote?", "answer": "Send the event date, venue, attendance estimate and programme, plus any performer or presenter requirements. We will discuss the scope and confirm availability before booking."}]'::jsonb,array['/services/wedding-audio','/services/event-lighting'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/event-types/graduation-ceremonies','event','Graduation ceremonies','Help families hear speeches, names and programme announcements across the ceremony audience.','Help families hear speeches, names and programme announcements across the ceremony audience.','[{"heading": "Speech coverage and ceremony cues", "body": "Tell us the venue layout, seating plan, lectern positions, music cues and rehearsal schedule. We plan microphone coverage and technical support around the procession, speeches and presentation sequence."}, {"heading": "A proposal for your event", "body": "Your proposal identifies equipment coverage, crew roles, operating hours and the responsibilities agreed with the venue. Share your date, attendance estimate and production brief to discuss availability and a suitable plan."}]'::jsonb,'[{"question": "What do you need to prepare a quote?", "answer": "Send the event date, venue, attendance estimate and programme, plus any performer or presenter requirements. We will discuss the scope and confirm availability before booking."}]'::jsonb,array['/services/live-sound','/services/corporate-event-av'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,sections,faqs,related_paths,is_published) values('/event-types/private-events','event','Private events','Sound and lighting planned around your guests, venue and occasion.','Sound and lighting planned around your guests, venue and occasion.','[{"heading": "Start with the spaces and programme", "body": "Tell us the date, guest count, venue and programme, including speeches, live entertainment and background music. We can then describe the production coverage and operating hours that fit your event."}, {"heading": "A proposal for your event", "body": "Your proposal identifies equipment coverage, crew roles, operating hours and the responsibilities agreed with the venue. Share your date, attendance estimate and production brief to discuss availability and a suitable plan."}]'::jsonb,'[{"question": "What do you need to prepare a quote?", "answer": "Send the event date, venue, attendance estimate and programme, plus any performer or presenter requirements. We will discuss the scope and confirm availability before booking."}]'::jsonb,array['/services/live-sound','/services/event-lighting'],true) on conflict(path) do nothing;
insert into site_pages(path,kind,title,description,intro,is_published) values('/','home','Homepage photographs','Photographs from previous productions.','Previous productions',true) on conflict(path) do nothing;

-- Drafts are saved before asynchronous quote generation starts.
alter table shows add column if not exists quote_generation_prompt text;
alter table shows add column if not exists quote_generation_status text
  check(quote_generation_status in ('queued','running','completed','review_required','failed'));
alter table shows add column if not exists quote_generation_created_by uuid references users(id) on delete set null;
alter table shows add column if not exists quote_generation_result jsonb;
alter table shows add column if not exists quote_generation_error text;
alter table shows add column if not exists quote_generation_finished_at timestamptz;

-- Prospect records are independent of login/client accounts until explicitly converted.
create table if not exists marketing_contacts (
 id uuid primary key default gen_random_uuid(),
 client_user_id uuid unique references users(id) on delete set null,
 company_name text not null default '', contact_name text not null default '',
 email text not null default '',phone text not null default '',website text not null default '',
 industry text not null default '',location text not null default '',acquisition_source text not null default '',
 tags text[] not null default '{}',notes text not null default '',
 status text not null default 'new' check(status in ('new','contacted','follow-up required','interested','quote requested','converted','not interested')),
 dedupe_key text unique not null,
 follow_up_days int not null default 14 check(follow_up_days between 1 and 3650),
 follow_up_disabled boolean not null default false,follow_up_dismissed boolean not null default false,
 snoozed_until timestamptz,last_contact_at timestamptz,
 do_not_contact boolean not null default false,opted_out boolean not null default false,
 archived_at timestamptz,created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create unique index if not exists marketing_contacts_email_idx on marketing_contacts(lower(email)) where email<>'';
create table if not exists marketing_communications (
 id uuid primary key default gen_random_uuid(),contact_id uuid not null references marketing_contacts(id) on delete cascade,
 channel text not null check(channel in ('email','text','phone','instagram','linkedin','in-person')),
 direction text not null default 'outgoing' check(direction in ('incoming','outgoing')),
 occurred_at timestamptz not null default now(),notes text not null default '',outcome text not null default '',
 message_id uuid unique references messages(id) on delete set null,
 external_id text unique,created_by uuid references users(id) on delete set null
);
create index if not exists marketing_communication_contact_idx on marketing_communications(contact_id,occurred_at desc);
create table if not exists marketing_tracking_settings (
 singleton boolean primary key default true check(singleton),owner_user_id uuid references users(id) on delete set null
);
create table if not exists marketing_contact_identities (
 contact_id uuid not null references marketing_contacts(id) on delete cascade,
 channel text not null check(channel in ('instagram','linkedin')),external_id text not null,
 primary key(channel,external_id)
);
create or replace function refresh_marketing_contact() returns trigger language plpgsql as $$
begin
 update marketing_contacts set last_contact_at=greatest(last_contact_at,new.occurred_at),
  follow_up_dismissed=false,snoozed_until=null,
  status=case when status='new' then 'contacted' else status end,updated_at=now() where id=new.contact_id;
 return new;
end $$;
drop trigger if exists marketing_contact_communication on marketing_communications;
create trigger marketing_contact_communication after insert on marketing_communications for each row execute function refresh_marketing_contact();
create or replace function track_marketing_message() returns trigger language plpgsql as $$
declare owner_id uuid;contact_record record;
begin
 select owner_user_id into owner_id from marketing_tracking_settings where singleton;
 if owner_id is null or new.delivery_channel<>'email' or new.is_filtered or (new.from_user_id<>owner_id and new.to_user_id<>owner_id) then return new;end if;
 for contact_record in select c.id from marketing_contacts c join users u on (u.id=c.client_user_id or (c.email<>'' and lower(u.email)=lower(c.email)))
  where u.id=case when new.from_user_id=owner_id then new.to_user_id else new.from_user_id end loop
  insert into marketing_communications(contact_id,channel,direction,occurred_at,notes,message_id)
   values(contact_record.id,'email',case when new.from_user_id=owner_id then 'outgoing' else 'incoming' end,least(coalesce(new.email_sent_at,new.created_at),now()),coalesce(new.subject,''),new.id) on conflict do nothing;
 end loop;
 return new;
end $$;
drop trigger if exists marketing_message_tracking on messages;
create trigger marketing_message_tracking after insert on messages for each row execute function track_marketing_message();

-- Outreach is opt-in per campaign/enrollment; drafts require owner approval.
create table if not exists outreach_settings (
 singleton boolean primary key default true check(singleton),enabled boolean not null default false,
 daily_limit int not null default 20 check(daily_limit between 1 and 1000),
 cooldown_days int not null default 14 check(cooldown_days between 1 and 365),
 mailing_address text not null default '',timezone text not null default 'America/New_York',
 start_hour int not null default 9 check(start_hour between 0 and 23),end_hour int not null default 17 check(end_hour between 1 and 24),
 weekdays int[] not null default '{1,2,3,4,5}',check(end_hour>start_hour)
);
insert into outreach_settings(singleton) values(true) on conflict do nothing;
create table if not exists outreach_templates (
 id uuid primary key default gen_random_uuid(),name text not null,subject text not null,body text not null,updated_at timestamptz not null default now()
);
create table if not exists outreach_campaigns (
 id uuid primary key default gen_random_uuid(),name text not null,
 kind text not null check(kind in ('cold','existing','general')),
 status text not null default 'draft' check(status in ('draft','active','paused','cancelled','completed')),
 subject_template text not null,body_template text not null,
 follow_up_days int[] not null default '{14,30}',recurrence_days int check(recurrence_days between 1 and 3650),
 starts_at timestamptz not null default now(),daily_limit int not null default 20 check(daily_limit between 1 and 1000),
 created_by uuid not null references users(id),created_at timestamptz not null default now()
);
create table if not exists outreach_enrollments (
 id uuid primary key default gen_random_uuid(),campaign_id uuid not null references outreach_campaigns(id) on delete cascade,
 contact_id uuid not null references marketing_contacts(id) on delete cascade,
 state text not null default 'active' check(state in ('active','stopped','cancelled')),
 stop_reason text,enrolled_at timestamptz not null default now(),first_sent_at timestamptz,last_sent_at timestamptz,
 unsubscribe_token text unique not null default encode(gen_random_bytes(32),'hex'),unique(campaign_id,contact_id)
);
create table if not exists outreach_emails (
 id uuid primary key default gen_random_uuid(),enrollment_id uuid not null references outreach_enrollments(id) on delete cascade,
 sequence_index int not null default 0,cycle int not null default 0,
 subject text not null,body text not null,due_at timestamptz not null,
 status text not null default 'draft' check(status in ('draft','approved','sending','sent','failed','unknown','cancelled')),
 approved_at timestamptz,approved_by uuid references users(id),approved_sender jsonb,
 generation_status text,ai_result jsonb,error text,
 attempted_at timestamptz,sent_at timestamptz,provider_message_id text,
 created_at timestamptz not null default now(),unique(enrollment_id,cycle,sequence_index)
);
create index if not exists outreach_due_idx on outreach_emails(due_at) where status='approved';
create table if not exists email_suppressions(email text primary key,reason text not null,created_at timestamptz not null default now());
create table if not exists outreach_audit (
 id bigserial primary key,campaign_id uuid references outreach_campaigns(id) on delete set null,
 email_id uuid references outreach_emails(id) on delete set null,action text not null,details jsonb not null default '{}',
 provider_event_id text unique,created_at timestamptz not null default now()
);
alter table messages add column if not exists outreach_email_id uuid references outreach_emails(id) on delete set null;
alter table marketing_communications add column if not exists outreach_email_id uuid references outreach_emails(id) on delete set null;
create or replace function track_marketing_message() returns trigger language plpgsql as $$
declare owner_id uuid;contact_record record;
begin
 select owner_user_id into owner_id from marketing_tracking_settings where singleton;
 if owner_id is null or new.delivery_channel<>'email' or new.is_filtered or (new.from_user_id<>owner_id and new.to_user_id<>owner_id) then return new;end if;
 for contact_record in select c.id from marketing_contacts c join users u on (u.id=c.client_user_id or (c.email<>'' and lower(u.email)=lower(c.email)))
  where u.id=case when new.from_user_id=owner_id then new.to_user_id else new.from_user_id end loop
  insert into marketing_communications(contact_id,channel,direction,occurred_at,notes,message_id,outreach_email_id)
   values(contact_record.id,'email',case when new.from_user_id=owner_id then 'outgoing' else 'incoming' end,least(coalesce(new.email_sent_at,new.created_at),now()),coalesce(new.subject,''),new.id,new.outreach_email_id) on conflict do nothing;
 end loop;return new;
end $$;
create or replace function coordinate_outreach_communication() returns trigger language plpgsql as $$
declare source_campaign uuid;cooldown int;
begin
 select e.campaign_id into source_campaign from outreach_emails m join outreach_enrollments e on e.id=m.enrollment_id where m.id=new.outreach_email_id;
 select cooldown_days into cooldown from outreach_settings where singleton;
 if new.direction='incoming' then
  update outreach_emails m set status='cancelled',error='Recipient responded.' from outreach_enrollments e where m.enrollment_id=e.id and e.contact_id=new.contact_id and e.enrolled_at<=new.occurred_at and m.status in ('draft','approved');
  update outreach_enrollments set state='stopped',stop_reason='reply' where contact_id=new.contact_id and enrolled_at<=new.occurred_at and state='active';
 else
  update outreach_emails m set status='draft',approved_at=null,approved_by=null,approved_sender=null,
   due_at=greatest(m.due_at,new.occurred_at+make_interval(days=>coalesce(cooldown,14))),error='New communication: review the revised follow-up.'
   from outreach_enrollments e where m.enrollment_id=e.id and e.contact_id=new.contact_id and e.enrolled_at<=new.occurred_at and (source_campaign is null or e.campaign_id<>source_campaign) and m.status in ('draft','approved');
 end if;return new;
end $$;
drop trigger if exists outreach_communication_coordination on marketing_communications;
create trigger outreach_communication_coordination after insert on marketing_communications for each row execute function coordinate_outreach_communication();
create or replace function stop_suppressed_outreach() returns trigger language plpgsql as $$
begin
 if new.opted_out or new.do_not_contact or new.archived_at is not null or new.status='not interested' then
  update outreach_emails m set status='cancelled',error='Contact suppressed or archived.' from outreach_enrollments e where m.enrollment_id=e.id and e.contact_id=new.id and m.status in ('draft','approved');
  update outreach_enrollments set state='stopped',stop_reason='contact preference' where contact_id=new.id and state='active';
 end if;return new;
end $$;
drop trigger if exists outreach_contact_preference on marketing_contacts;
create trigger outreach_contact_preference after update of opted_out,do_not_contact,archived_at,status on marketing_contacts for each row execute function stop_suppressed_outreach();

create or replace function invalidate_outreach_contact_edits() returns trigger language plpgsql as $$
begin
 if (new.email,new.company_name,new.contact_name,new.notes) is distinct from (old.email,old.company_name,old.contact_name,old.notes) then
  update outreach_emails m set status='draft',approved_at=null,approved_sender=null,error='Contact information changed; review again.' from outreach_enrollments e where m.enrollment_id=e.id and e.contact_id=new.id and m.status='approved';
 end if;return new;
end $$;
drop trigger if exists outreach_contact_edits on marketing_contacts;
create trigger outreach_contact_edits after update of email,company_name,contact_name,notes on marketing_contacts for each row execute function invalidate_outreach_contact_edits();
