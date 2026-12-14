-- Himaayah exam portal: database schema (Supabase Postgres).
-- Run once in Supabase > SQL Editor. Safe to run again (it only creates what is missing).
-- All times are stored as timestamptz; the school is on West Africa Time (UTC+1, no daylight saving).

create table if not exists exams (
  exam_id       text primary key,                       -- EX-001 ...
  title         text not null,
  subject       text not null default '',
  level         text not null default '',               -- one or more levels, as typed by the teacher
  start_at      timestamptz,
  minutes       integer,
  pass_mark     integer,
  oral_marks    integer not null default 0,
  instructions  text not null default '',
  shuffle       boolean not null default true,
  state         text not null default 'Draft' check (state in ('Draft','Live','Published')),
  created_by    text not null default '',
  created_at    timestamptz,
  kind          text not null default '' check (kind in ('','CA1','CA2','Exam')),
  term          text not null default '',
  instant       boolean not null default false,
  window_hours  integer,
  camera        boolean,
  draw          integer not null default 0
);
create index if not exists exams_created_by_idx on exams (lower(created_by));
create index if not exists exams_state_idx on exams (state);

create table if not exists exam_questions (
  exam_id      text not null references exams(exam_id) on delete cascade,
  qid          integer not null,
  type         text not null default 'MCQ' check (type in ('MCQ','Written')),
  question     text not null,
  option_a     text not null default '',
  option_b     text not null default '',
  option_c     text not null default '',
  option_d     text not null default '',
  correct      text not null default '',
  marks        integer not null default 1,
  explanation  text not null default '',
  model_answer text not null default '',
  penalty      numeric not null default 0,
  primary key (exam_id, qid)
);

create table if not exists exam_sittings (
  exam_id        text not null references exams(exam_id) on delete cascade,
  student_id     text not null,
  started_at     timestamptz,
  deadline_at    timestamptz,
  submitted_at   timestamptz,
  answers        jsonb not null default '{}'::jsonb,
  mcq_score      numeric,
  written_scores jsonb,
  written_marked boolean not null default false,
  comment        text not null default '',
  marked_by      text not null default '',
  grant_until    timestamptz,
  grant_minutes  integer,
  granted_by     text not null default '',
  device         text not null default '',
  seen           text not null default '',
  strikes        integer not null default 0,
  flag_log       text not null default '',
  auto_submit    boolean not null default false,
  updated_at     timestamptz not null default now(),
  primary key (exam_id, student_id)
);
create index if not exists exam_sittings_student_idx on exam_sittings (student_id);

create table if not exists exam_oral (
  exam_id    text not null references exams(exam_id) on delete cascade,
  student_id text not null,
  slot       text not null default '',
  score      numeric,
  comment    text not null default '',
  marked_by  text not null default '',
  primary key (exam_id, student_id)
);

create table if not exists exam_resits (
  exam_id    text not null references exams(exam_id) on delete cascade,
  student_id text not null,
  reason     text not null default '',
  requested_at timestamptz,
  status     text not null default 'Pending',
  decided_by text not null default '',
  decided_at timestamptz,
  primary key (exam_id, student_id)
);

create table if not exists gradebook (
  term       text not null,
  subject    text not null,
  student_id text not null,
  component  text not null,
  score      numeric,
  entered_by text not null default '',
  updated_at timestamptz,
  primary key (term, subject, student_id, component)
);

create table if not exists subject_units (
  subject text primary key,
  units   integer not null default 2
);

-- The portal's server uses the service key, which bypasses row security. Switch it on so that nobody can read these tables with the public key.
alter table exams          enable row level security;
alter table exam_questions enable row level security;
alter table exam_sittings  enable row level security;
alter table exam_oral      enable row level security;
alter table exam_resits    enable row level security;
alter table gradebook      enable row level security;
alter table subject_units  enable row level security;
