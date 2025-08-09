import { makePgService } from 'postgraphile/adaptors/pg';
import { PostGraphileAmberPreset } from 'postgraphile/presets/amber';
import type { TestGraphileConfig } from './utils.ts';
import { CustomPgMutationCreatePlugin } from '../src/plugins/PgMutationCreatePlugin.ts';
import { CustomPgMutationUpdateDeletePlugin } from '../src/plugins/PgMutationUpdateDeletePlugin.ts';
import { LangPlugin } from '../src/plugin.ts';
import { CustomPgTablesPlugin } from '../src/plugins/PgTablesPlugin.ts';
import { makeV4Preset } from 'postgraphile/presets/v4';

export const CONFIG: TestGraphileConfig = {
  ddl: `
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
`,
  preset: {
    extends: [PostGraphileAmberPreset, makeV4Preset()],

    disablePlugins: [
      'PgTablesPlugin',
      'NodeAccessorPlugin',
      'NodePlugin',
      'PgMutationCreatePlugin',
      'PgMutationUpdateDeletePlugin',
    ],
    //disablePlugins: ['PgTablesPlugin'],
    plugins: [
      CustomPgTablesPlugin,
      CustomPgMutationCreatePlugin,
      CustomPgMutationUpdateDeletePlugin,
      LangPlugin,
    ],
    pgServices: [
      makePgService({
        // Database connection string, read from an environmental variable:
        connectionString: process.env.TEST_DATABASE_URL,
        superuserConnectionString: process.env.TEST_DATABASE_URL,
        poolConfig: { min: 0, max: 10 },
        // List of database schemas to expose:
        schemas: ['p'],
      }),
    ],
    schema: {},
  },
};
