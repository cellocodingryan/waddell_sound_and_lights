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

-- Receipt retention matches the linked email message lifecycle.
create table if not exists inbound_email_events (
  owner_id uuid not null references users(id) on delete cascade,
  provider_id text not null,
  message_id uuid not null references messages(id) on delete cascade,
  primary key(owner_id,provider_id)
);
