-- Portal mirror: a read-only copy of chosen sheet tabs, one row per sheet row, kept in step by PortalSync.gs.
-- Run once in the Supabase SQL editor. Safe to run again.
create table if not exists sheet_mirror (
  tab    text  not null,
  row_no int   not null,          -- the row number in the sheet (header is row 1)
  data   jsonb not null,          -- the row as {column name: value}
  primary key (tab, row_no)
);
create table if not exists mirror_tabs (
  tab       text primary key,
  rows      int not null default 0,
  hash      text,
  synced_at timestamptz not null default now()
);
alter table sheet_mirror enable row level security;
alter table mirror_tabs  enable row level security;
