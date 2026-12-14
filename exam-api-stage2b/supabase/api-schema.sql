-- Sign-in attempt counter for the new exam API (the old backend kept this in Apps Script's cache).
-- Run once in Supabase SQL Editor. Safe to run again.
create table if not exists login_attempts (
  key          text primary key,          -- e.g. 'T:T-001'
  fails        integer not null default 0,
  updated_at   timestamptz not null default now(),
  locked_until timestamptz
);
alter table login_attempts enable row level security;
