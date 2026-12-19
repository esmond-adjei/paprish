-- Applied on every start; each statement must stay idempotent.
create table if not exists papers (
  id text primary key,
  title text not null,
  authors jsonb not null default '[]',
  year int,
  venue text,
  arxiv_id text unique,
  sha256 text unique,
  source text not null,
  status text not null,
  error text,
  page_count int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table papers add column if not exists zotero_key text unique;
alter table papers add column if not exists tags jsonb not null default '[]';
alter table papers add column if not exists collections jsonb not null default '[]';
alter table papers add column if not exists doi text;
alter table papers add column if not exists abstract text;
alter table papers add column if not exists kind text;

create table if not exists documents (
  paper_id text primary key references papers on delete cascade,
  parser text not null,
  doc jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists graphs (
  paper_id text not null references papers on delete cascade,
  version int not null,
  graph jsonb not null,
  model text,
  created_at timestamptz not null default now(),
  primary key (paper_id, version)
);

create table if not exists annotations (
  id text primary key,
  paper_id text not null references papers on delete cascade,
  kind text not null,
  page int not null,
  bboxes jsonb not null default '[]',
  quote text,
  color text not null,
  comment text not null default '',
  node_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists annotations_paper on annotations (paper_id, page);

create table if not exists notes (
  id text primary key,
  paper_id text references papers on delete cascade,
  title text not null default '',
  doc jsonb not null,
  text text not null default '',
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists notes_paper on notes (paper_id) where paper_id is not null;

create table if not exists map_edits (
  paper_id text not null references papers on delete cascade,
  node_id text not null,
  body jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (paper_id, node_id)
);

create table if not exists lenses (
  paper_id text not null references papers on delete cascade,
  version int not null,
  kind text not null,
  body jsonb not null,
  primary key (paper_id, version, kind)
);

create table if not exists library_answers (
  id text primary key,
  question text not null,
  answer jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists library_threads (
  id text primary key,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table library_answers add column if not exists thread_id text references library_threads on delete cascade;

-- Answers kept before there were conversations become one.
insert into library_threads (id, title, created_at, updated_at)
select 'earlier', 'Earlier questions', min(created_at), max(created_at)
from library_answers where thread_id is null having count(*) > 0
on conflict (id) do nothing;
update library_answers set thread_id = 'earlier' where thread_id is null;

create table if not exists view_states (
  paper_id text not null references papers on delete cascade,
  view text not null,
  state jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (paper_id, view)
);

create table if not exists settings (
  key text primary key,
  value text not null
);

create table if not exists glossaries (
  paper_id text primary key references papers on delete cascade,
  glossary jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists chat_messages (
  id text primary key,
  paper_id text not null references papers on delete cascade,
  role text not null,
  content text not null,
  context text,
  citations jsonb not null default '[]',
  model text,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists chat_messages_paper on chat_messages (paper_id, created_at);
alter table chat_messages add column if not exists thinking text;
alter table chat_messages add column if not exists study text;
alter table chat_messages add column if not exists cards jsonb not null default '[]';
alter table chat_messages add column if not exists figures jsonb not null default '[]';

create table if not exists chats (
  id text primary key,
  paper_id text not null references papers on delete cascade,
  title text not null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index if not exists chats_paper on chats (paper_id, updated_at);
alter table chat_messages add column if not exists chat_id text references chats on delete cascade;
alter table chat_messages add column if not exists status text not null default 'done';
-- Messages from before conversations existed become one conversation per paper, named by its first question.
insert into chats (id, paper_id, title, created_at, updated_at)
  select 'c' || m.paper_id, m.paper_id,
         coalesce(
           (select left(f.content, 80) from chat_messages f
             where f.paper_id = m.paper_id and f.role = 'user' order by f.created_at limit 1),
           'Conversation'),
         min(m.created_at), max(m.created_at)
  from chat_messages m where m.chat_id is null group by m.paper_id
  on conflict do nothing;
update chat_messages set chat_id = 'c' || paper_id where chat_id is null;
create index if not exists chat_messages_chat on chat_messages (chat_id, created_at);

-- Folders also come from papers.collections; this keeps empty ones.
create table if not exists folders (path text primary key);

-- Seconds the reader spent on each page, by their own calendar day.
create table if not exists reading_time (
  paper_id text not null references papers on delete cascade,
  day date not null,
  page int not null,
  seconds int not null,
  primary key (paper_id, day, page)
);
create index if not exists reading_time_day on reading_time (day);

alter table papers add column if not exists deleted_at timestamptz;
alter table papers add column if not exists merged_into text references papers on delete set null;
-- What the merge moved or changed, so restoring the paper can put it back.
alter table papers add column if not exists merge jsonb;

-- Pairs the reader said are different papers, smaller id first.
create table if not exists not_duplicates (
  a text not null references papers on delete cascade,
  b text not null references papers on delete cascade,
  primary key (a, b)
);

create table if not exists cards (
  id text primary key,
  paper_id text not null references papers on delete cascade,
  made_by text not null,
  body jsonb not null,
  -- Kept once removed, so a card made from the map does not come back.
  removed boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists cards_paper on cards (paper_id);
alter table cards add column if not exists archived boolean not null default false;
-- The reader's wording, which a new map does not replace.
alter table cards add column if not exists edited boolean not null default false;

-- Which map and glossary a paper's free cards were made from, and whether a model has written it questions.
create table if not exists card_decks (
  paper_id text primary key references papers on delete cascade,
  made_from text,
  written boolean not null default false
);

create table if not exists card_answers (
  id bigint generated always as identity primary key,
  card_id text not null references cards on delete cascade,
  day date not null,
  sure text not null,
  correct boolean not null,
  daily boolean not null default false,
  box int not null,
  due date not null
);
create index if not exists card_answers_card on card_answers (card_id, id desc);
create index if not exists card_answers_day on card_answers (day) where daily;
