-- Run once in the Supabase SQL editor. Safe to run again.
-- Tables for the free public UTME weekend mock (page: utme-mock), moved off Apps Script.
create sequence if not exists pmock_pid_seq;
create table if not exists pmock_people (
  pid        text primary key,                         -- PM00001
  name       text not null,
  phone      text not null,                            -- digits only, country code first
  email      text not null,                            -- lower case
  token      text not null,                            -- 32 hex characters; the browser holds PID.token
  show_name  text not null default 'FULL',
  created_at timestamptz not null default now(),
  last_seen  timestamptz
);
create unique index if not exists pmock_people_phone on pmock_people (phone);
create unique index if not exists pmock_people_email on pmock_people (lower(email));
create table if not exists pmock_weeks (
  weekend  text primary key,                           -- the Saturday, yyyy-mm-dd
  built_at timestamptz not null default now()
);
-- The questions of one weekend, frozen the first time anyone starts, so every candidate gets the same questions.
create table if not exists pmock_qs (
  weekend     text not null,
  subject     text not null,
  ord         int  not null,
  bank_id     text not null,
  passage     text not null default '',
  question    text not null,
  right_opt   text not null,
  wrong1      text not null,
  wrong2      text not null,
  wrong3      text not null,
  explanation text not null default '',
  primary key (weekend, subject, ord)
);
create index if not exists pmock_qs_bank on pmock_qs (bank_id);
create table if not exists pmock_attempts (
  weekend      text not null,
  pid          text not null references pmock_people (pid),
  combo        text not null,
  started_ms   bigint not null,
  deadline_ms  bigint not null,
  answers      jsonb not null default '{}'::jsonb,
  switches     int not null default 0,
  submitted_at timestamptz,
  how          text not null default '',
  s1 numeric, s2 numeric, s3 numeric, s4 numeric, total numeric,
  primary key (weekend, pid)
);
create index if not exists pmock_attempts_open on pmock_attempts (deadline_ms) where submitted_at is null;
create table if not exists pmock_top (
  weekend  text not null,
  rank     int  not null,
  pid      text not null,
  name     text not null,
  phone    text not null default '',
  email    text not null default '',
  combo    text not null default '',
  total    numeric not null,
  shown    text not null default '',
  recorded timestamptz not null default now(),
  primary key (weekend, pid)
);
create table if not exists pmock_limits (
  key      text primary key,
  n        int not null,
  until_ms bigint not null
);
alter table pmock_people   enable row level security;
alter table pmock_weeks    enable row level security;
alter table pmock_qs       enable row level security;
alter table pmock_attempts enable row level security;
alter table pmock_top      enable row level security;
alter table pmock_limits   enable row level security;
