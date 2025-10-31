create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null check (position('@' in email) > 1),
  password_hash text not null,
  created_at timestamptz not null default now()
);

/* session table auto-created by connect-pg-simple if missing */
