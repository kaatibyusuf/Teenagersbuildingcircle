-- Run once in the Supabase SQL editor. Safe to run again.
-- Voice messages from a teacher to one of their own students (a correction on a Hifdh or Muraja'ah recitation). Short clips, kept here, not on Google.
create table if not exists voice_notes (
  id           bigserial primary key,
  student_id   text not null,
  teacher_id   text not null,
  teacher_name text not null default '',
  rec_id       text not null default '',      -- the recitation it answers, if any
  seconds      int  not null default 0,
  mime         text not null,
  bytes        int  not null,
  audio        bytea not null,
  created_at   timestamptz not null default now(),
  heard_at     timestamptz                    -- set the first time the student plays it
);
create index if not exists voice_notes_student on voice_notes (student_id, id desc);
create index if not exists voice_notes_teacher on voice_notes (teacher_id, id desc);
alter table voice_notes enable row level security;
