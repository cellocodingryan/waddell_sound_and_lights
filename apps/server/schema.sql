create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null check (position('@' in email) > 1),
  password_hash text not null,
  first_name text,
  last_name text,
  created_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null check (position('@' in email) > 1),
  password_hash text,
  first_name text,
  last_name text,
  is_created boolean not null default false,
  created_at timestamptz default now()
);

create table if not exists quick_questions (
  id bigserial primary key,
  name text not null,
  email text not null check (position('@' in email) > 1),
  subject text,
  message text not null,

  -- inferred
  ip inet,
  ua text,
  referer text,
  origin text,
  host text,
  accept_language text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,

  created_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),

  from_user_id uuid not null references users(id) on delete cascade,
  to_user_id uuid not null references users(id) on delete cascade,

  body text not null,
  subject text,
  created_at timestamptz not null default now()
);


create index if not exists idx_quick_questions_created_at on quick_questions(created_at desc);
create index if not exists idx_quick_questions_email on quick_questions(lower(email));


/* session table auto-created by connect-pg-simple if missing */
/* docker exec -i waddell-sound-and-lights-db-1 \
  psql -U postgres -d wsl -f - < apps/server/schema.sql */