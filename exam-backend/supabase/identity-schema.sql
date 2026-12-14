-- Himaayah identity tables (Supabase). Run once in SQL Editor, after exam-schema.sql. Safe to run again.
-- For now the Google Sheet stays the master and a timed Apps Script job copies Students and Teachers here (IdentitySync.gs).
-- These tables are shaped so that they can become the master later, with no change to the exam API.
-- Access codes are stored exactly as in the sheet: protected hashes ("h1$salt$hash"), never plain text.

create table if not exists teachers (
  teacher_id  text primary key,
  name        text not null default '',
  access_code text not null default '',
  email       text not null default '',
  role        text not null default 'Teacher',
  active      boolean not null default true,
  synced_at   timestamptz not null default now()
);

create table if not exists students (
  student_id     text primary key,
  name           text not null default '',
  level          text not null default '',
  teacher        text not null default '',          -- up to 3 teachers (names or IDs), as typed in the sheet
  active         boolean not null default true,
  access_code    text not null default '',
  payment_status text not null default '',
  next_due       date,
  synced_at      timestamptz not null default now()
);
create index if not exists students_level_idx on students (lower(level));

alter table teachers enable row level security;
alter table students enable row level security;
