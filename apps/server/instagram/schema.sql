-- Also included in apps/server/schema.sql for the normal schema-update workflow.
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

alter table instagram_publications add column if not exists deleted_at timestamptz;
alter table instagram_publications add column if not exists deletion_status text
  check (deletion_status in ('failed', 'unknown', 'deleted'));
alter table instagram_publications add column if not exists deletion_error text;

-- Preserve deleted posts while preventing concurrent duplicate publication of a draft.
create unique index if not exists instagram_publications_current_post_idx
  on instagram_publications(social_post_id) where deleted_at is null;
alter table instagram_publications drop constraint if exists instagram_publications_social_post_id_key;
