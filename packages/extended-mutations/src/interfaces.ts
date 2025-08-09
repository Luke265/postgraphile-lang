import type {
  GetPgResourceAttributes,
  PgCodecAttribute,
  PgCodecWithAttributes,
  PgDeleteSingleStep,
  PgResource,
  PgSelectSingleStep,
} from '@dataplan/pg';
import type { $$toSQL, SQL } from 'pg-sql2';
import type { PgTableResource } from './plugin.ts';
import type { PgRowBuilder } from './row-builder.ts';
import { PgInsertSingleStep } from './steps/pgInsertSingle.ts';
import { PgUpdateSingleStep } from './steps/pgUpdateSingle.ts';

export type PgClassSingleStep<
  TResource extends PgResource<any, any, any, any, any> = PgResource
> =
  | PgSelectSingleStep<TResource>
  | PgInsertSingleStep<TResource>
  | PgUpdateSingleStep<TResource>
  | PgDeleteSingleStep<TResource>;
export type ReadonlyArrayOrDirect<T> = T | ReadonlyArray<T>;
export type ObjectForResource<
  TResource extends PgResource<any, PgCodecWithAttributes, any, any, any>
> = {
  [key in keyof GetPgResourceAttributes<TResource> & string]?: any; // TYPES: we should be able to make this stronger using the attribute codec
};

export interface PgQueryBuilder {
  /** The alias of the current table */
  alias: SQL;
  [$$toSQL](): SQL;
  addRowBuilder(resource?: PgTableResource): PgRowBuilder;
  pendingRowMap: {
    [rscName: string]: {
      columns: Record<string, PgCodecAttribute>;
      rows: PgRowBuilder[];
    };
  };
  setMeta(key: string, value: unknown): void;
  getMetaRaw(key: string): unknown;
}
