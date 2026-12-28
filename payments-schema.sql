-- Run once in the Supabase SQL editor. Safe to run again.
-- Every successful card payment that Bachs reports is stored here FIRST, before anything else is tried,
-- so a payment can never be lost because Google (Apps Script) is down. forwarded_at stays empty until the
-- payment has also been recorded in the sheet. No bank details are stored here.
create table if not exists card_events (
  event_id       text primary key,          -- Bachs event id; the same event arriving twice is stored once
  ref            text not null default '',
  kind           text not null default '',  -- fee, sponsor, guide, placement, bootcamp, or blank for enrolments
  status         text not null default '',
  amount         text not null default '',
  currency       text not null default '',
  email          text not null default '',
  record         jsonb not null,            -- everything the sheet needs to record the payment
  received_at    timestamptz not null default now(),
  forwarded_at   timestamptz,               -- set when Apps Script confirmed it recorded the payment
  forward_result text not null default ''
);
create index if not exists card_events_pending on card_events (received_at) where forwarded_at is null;
alter table card_events enable row level security;

-- Added with the fee fix: a payment can now also be put on the student's account here.
alter table card_events add column if not exists applied_at  timestamptz;                 -- set when the fee is on the student's account in Supabase
alter table card_events add column if not exists apply_result text not null default '';   -- what happened, in words
create index if not exists card_events_unapplied on card_events (received_at) where applied_at is null;
-- A simple counter that stops the Pay fees page being used to try many Student IDs.
create table if not exists fee_limits (
  key      text primary key,
  n        int not null,
  until_ms bigint not null
);
alter table fee_limits enable row level security;
