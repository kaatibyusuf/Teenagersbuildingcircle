-- Run once in Supabase SQL Editor. Safe to run again.
-- Profile photos (the sheet keeps these in the StudentPhotos tab). Shown to teachers beside the exam camera photos.
create table if not exists student_photos (
  student_id text primary key,
  programme  text not null default 'madrasah',
  photo      text not null default '',
  updated_at timestamptz
);
alter table student_photos enable row level security;
-- Lets the camera-photo sync run again without storing the same photo twice.
create unique index if not exists exam_snaps_no_dupes on exam_snaps (exam_id, student_id, at, md5(img));
