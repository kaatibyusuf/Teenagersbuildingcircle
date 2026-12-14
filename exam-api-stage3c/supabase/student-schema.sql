-- Camera photos taken during an exam (the sheet keeps these in the ExamSnaps tab, which the export leaves out).
-- Run once in Supabase SQL Editor. Safe to run again.
create table if not exists exam_snaps (
  id         bigserial primary key,
  exam_id    text not null references exams(exam_id) on delete cascade,
  student_id text not null,
  at         timestamptz not null default now(),
  img        text not null
);
create index if not exists exam_snaps_by_exam_student on exam_snaps (exam_id, student_id);
alter table exam_snaps enable row level security;
