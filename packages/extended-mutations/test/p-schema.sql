create extension if not exists hstore;
create extension if not exists citext;

drop schema if exists p cascade;

create schema p;

create table p.post (
  id INTEGER PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "name" text not null
);

create table p.post_lang (
  id INTEGER PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  lang_id   INTEGER NOT NULL,
  parent_id INTEGER NOT NULL REFERENCES p.post,
  "name" text not null
);

COMMENT ON CONSTRAINT post_lang_parent_id_fkey ON p.post_lang IS '@foreignFieldName langs';