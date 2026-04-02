-- apps/server/schema.sql

-- Extensions (requires sufficient privileges; keep here if migrations run as postgres)
create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null check (position('@' in email) > 1),
  password_hash text,
  first_name text,
  last_name text,
  is_created boolean not null default false,
  created_at timestamptz default now()
);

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

create table if not exists shows (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
); -- FIX: missing semicolon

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
  (null, 'notes',    'Notes',            'Schedule, load-in limits, stage size, mic count, etc.', 'text', false, 90);

insert into show_parameter_definitions
  (parent_id, key, label, description, data_type, is_required, sort_order)
values
  ((select id from show_parameter_definitions where key = 'service'), 'service:sound',    'Sound',         null, null, false, 10),
  ((select id from show_parameter_definitions where key = 'service'), 'service:lighting', 'Lighting',      null, null, false, 20),
  ((select id from show_parameter_definitions where key = 'service'), 'service:both',     'Both',          null, null, false, 30),

  ((select id from show_parameter_definitions where key = 'pkg'),     'pkg:essentials',   'Essentials',    null, null, false, 10),
  ((select id from show_parameter_definitions where key = 'pkg'),     'pkg:lights-sound', 'Lights + Sound',null, null, false, 20),
  ((select id from show_parameter_definitions where key = 'pkg'),     'pkg:showcase',     'Showcase',      null, null, false, 30),
  ((select id from show_parameter_definitions where key = 'pkg'),     'pkg:custom',       'Custom',        null, null, false, 40);

/* session table auto-created by connect-pg-simple if missing */
/* docker exec -i waddell-sound-and-lights-db-1 psql -U postgres -d wsl -f - < apps/server/schema.sql */

/* docker exec -i waddell-sound-and-lights-db_dev-1 psql -U postgres -d wsl -f - < apps/server/schema.sql */
