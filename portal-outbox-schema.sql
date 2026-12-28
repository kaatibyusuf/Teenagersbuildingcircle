-- Run once in the Supabase SQL editor. Safe to run again.
-- Work a student hands in is saved here FIRST and sent to the sheet (Apps Script) after, so it is never lost if Google is down.
create table if not exists portal_outbox (
  id         bigserial primary key,
  kind       text not null,                 -- submission
  payload    jsonb not null,
  created_at timestamptz not null default now(),
  sent_at    timestamptz,                   -- set when Apps Script confirmed it
  attempts   int not null default 0,
  result     text not null default ''
);
create index if not exists portal_outbox_waiting on portal_outbox (id) where sent_at is null;
alter table portal_outbox enable row level security;
