import type {
  PgResource,
  GetPgResourceAttributes,
  PgCodec,
  PgTypedStep,
  PgCodecAttribute,
  GetPgResourceCodec,
  PgCodecWithAttributes,
  GetPgRegistryCodecRelations,
} from '@dataplan/pg';
import { sqlValueWithCodec } from '@dataplan/pg';
import type {
  ExecutionDetails,
  GrafastResultsList,
  Maybe,
  PromiseOrDirect,
  SetterCapable,
} from 'grafast';
import { access, exportAs, inspect, isDev, Step } from 'grafast';
import type { SQL, SQLable } from 'pg-sql2';
import { sql, $$toSQL, identifier } from 'pg-sql2';
import type {
  ObjectForResource,
  PgQueryBuilder,
  ReadonlyArrayOrDirect,
} from '../interfaces.ts';
import { PgRowBuilder, RootPgRowBuilder } from '../row-builder.ts';
import {
  pgClassExpression,
  type PgClassExpressionStep,
} from './pgClassExpression.ts';

interface PgInsertSinglePlanFinalizeResults {
  table: SQL;
  returning: SQL[];
  returningPart: SQL;
  returningWithId: SQL;
  idIdentifier: SQL;
  idReturning: SQL;
  idIdx: number;
}

/**
 * Inserts a row into resource with the given specified attribute values.
 */
export class PgInsertSingleStep<
    TResource extends PgResource<any, any, any, any, any> = PgResource
  >
  extends Step<
    unknown[] // tuple depending on what's selected
  >
  implements
    SetterCapable<{
      [key in keyof GetPgResourceAttributes<TResource> & string]: Step;
    }>,
    SQLable
{
  static $$export = {
    moduleName: '@dataplan/pg',
    exportName: 'PgInsertSingleStep',
  };

  isSyncAndSafe = false;

  /**
   * Tells us what we're dealing with - data type, columns, where to insert it,
   * what it's called, etc.
   */
  public readonly resource: TResource;

  /**
   * This defaults to the name of the resource but you can override it. Aids
   * in debugging.
   */
  private readonly name: string;

  /**
   * To be used as the table alias, we always use a symbol unless the calling
   * code specifically indicates a string to use.
   */
  private readonly symbol: symbol | string;

  /** = sql.identifier(this.symbol) */
  public readonly alias: SQL;

  /**
   * The attributes and their dependency ids for us to insert.
   */
  private attributes: Array<{
    name: keyof GetPgResourceAttributes<TResource>;
    depId: number;
    // This isn't really needed, we can look it up in the codec, but it acts as a quick reference.
    pgCodec: PgCodec;
  }> = [];

  /**
   * The id for the PostgreSQL context plan.
   */
  private contextId: number;

  /**
   * When locked, no more values can be set, no more selects can be added
   */
  private locked = false;

  /**
   * When finalized, we build the SQL query, queryValues, and note where to feed in
   * the relevant queryValues. This saves repeating this work at execution time.
   */
  private finalizeResults: PgInsertSinglePlanFinalizeResults | null = null;

  /**
   * The list of things we're selecting.
   */
  private selects: Array<SQL> = [];

  private applyDepIds: number[] = [];

  constructor(
    resource: TResource,
    attributes?: {
      [key in keyof GetPgResourceAttributes<TResource>]?:
        | PgTypedStep<GetPgResourceAttributes<TResource>[key]['codec']>
        | Step;
    }
  ) {
    super();
    this.resource = resource;
    this.name = resource.name;
    this.symbol = Symbol(this.name);
    this.alias = sql.identifier(this.symbol);
    this.contextId = this.addDependency(this.resource.executor.context());
    if (attributes) {
      Object.entries(attributes).forEach(([key, value]) => {
        if (value) {
          this.set(
            key as keyof GetPgResourceAttributes<TResource>,
            value as Step
          );
        }
      });
    }

    // This must happen last
    this.hasSideEffects = true;
  }

  public toStringMeta(): string | null {
    return `${this.resource.name}(${this.attributes.map((a) => a.name)})`;
  }

  set<TKey extends keyof GetPgResourceAttributes<TResource>>(
    name: TKey,
    value: Step // | PgTypedStep<TAttributes[TKey]["codec"]>
  ): void {
    if (this.locked) {
      throw new Error('Cannot set after plan is locked.');
    }
    if (isDev) {
      if (this.attributes.some((col) => col.name === name)) {
        throw new Error(
          `Attribute '${String(name)}' was specified more than once in ${this}`
        );
      }
    }
    const attribute = (
      this.resource.codec.attributes as GetPgResourceAttributes<TResource>
    )?.[name];
    if (!attribute) {
      throw new Error(
        `Attribute ${String(name)} not found in ${this.resource.codec}`
      );
    }
    const { codec: pgCodec } = attribute;
    const depId = this.addDependency(value);
    this.attributes.push({ name, depId, pgCodec });
  }

  __inferGet?: {
    [TAttr in keyof GetPgResourceAttributes<TResource>]: PgClassExpressionStep<
      GetPgResourceAttributes<TResource>[TAttr] extends PgCodecAttribute<
        infer UCodec
      >
        ? UCodec
        : never,
      TResource
    >;
  };
  /**
   * Returns a plan representing a named attribute (e.g. column) from the newly
   * inserted row.
   */
  get<TAttr extends keyof GetPgResourceAttributes<TResource>>(
    attr: TAttr
  ): PgClassExpressionStep<
    GetPgResourceAttributes<TResource>[TAttr] extends PgCodecAttribute<
      infer UCodec
    >
      ? UCodec
      : never,
    TResource
  > {
    if (!this.resource.codec.attributes) {
      throw new Error(`Cannot call .get() when there's no attributes.`);
    }
    const resourceAttribute: PgCodecAttribute =
      this.resource.codec.attributes[attr as string];
    if (!resourceAttribute) {
      throw new Error(
        `${this.resource} does not define an attribute named '${String(attr)}'`
      );
    }

    if (resourceAttribute?.via) {
      throw new Error(
        `Cannot select a 'via' attribute from PgInsertSingleStep`
      );
    }

    /*
     * Only cast to `::text` during select; we want to use it uncasted in
     * conditions/etc. The reasons we cast to ::text include:
     *
     * - to make return values consistent whether they're direct or in nested
     *   arrays
     * - to make sure that that various PostgreSQL clients we support do not
     *   mangle the data in unexpected ways - we take responsibility for
     *   decoding these string values.
     */

    const sqlExpr = pgClassExpression(
      this,
      resourceAttribute.codec,
      resourceAttribute.notNull
    );
    const colPlan = resourceAttribute.expression
      ? sqlExpr`${sql.parens(resourceAttribute.expression(this.alias))}`
      : sqlExpr`${this.alias}.${sql.identifier(String(attr))}`;
    return colPlan as any;
  }

  public getMeta(key: string) {
    return access(this, ['m', key]);
  }

  public record(): PgClassExpressionStep<
    GetPgResourceCodec<TResource>,
    TResource
  > {
    return pgClassExpression<GetPgResourceCodec<TResource>, TResource>(
      this,
      this.resource.codec as GetPgResourceCodec<TResource>,
      false
    )`${this.alias}`;
  }

  /**
   * Advanced method; rather than returning a plan it returns an index.
   * Generally useful for PgClassExpressionStep.
   *
   * @internal
   */
  public selectAndReturnIndex(fragment: SQL): number {
    // NOTE: it's okay to add selections after the plan is "locked" - lock only
    // applies to which rows are being selected, not what is being queried
    // about the rows.

    // Optimisation: if we're already selecting this fragment, return the existing one.
    const index = this.selects.findIndex((frag) =>
      sql.isEquivalent(frag, fragment)
    );
    if (index >= 0) {
      return index;
    }

    return this.selects.push(fragment) - 1;
  }

  apply(
    $step: Step<
      ReadonlyArrayOrDirect<Maybe<PgInsertSingleQueryBuilderCallback>>
    >
  ) {
    this.applyDepIds.push(this.addUnaryDependency($step));
  }

  /**
   * `execute` will always run as a root-level query. In future we'll implement a
   * `toSQL` method that allows embedding this plan within another SQL plan...
   * But that's a problem for later.
   *
   * This runs the query for every entry in the values, and then returns an
   * array of results where each entry in the results relates to the entry in
   * the incoming values.
   *
   * NOTE: we don't know what the values being fed in are, we must feed them to
   * the plans stored in this.identifiers to get actual values we can use.
   */
  async execute({
    indexMap,
    values,
  }: ExecutionDetails): Promise<GrafastResultsList<any>> {
    const { resource, contextId, finalizeResults, alias } = this;
    if (!finalizeResults) {
      throw new Error('Cannot execute PgSelectStep before finalizing it.');
    }
    const {
      table,
      returning,
      idIdentifier,
      idReturning,
      returningWithId,
      returningPart,
    } = finalizeResults;
    const contextDep = values[contextId];

    /*
     * NOTE: Though we'd like to do bulk inserts, there's no way of us
     * reliably linking the data back up again given users might:
     *
     * - rely on auto-generated primary keys
     * - have triggers manipulating the data so we can't match it back up
     *
     * Currently it seems that the order returned from `insert into ...
     * select ... order by ... returning ...` is the same order as the
     * `order by` was, however this is not guaranteed in the documentation
     * and as such cannot be relied upon. Further the pgsql-hackers list
     * explicitly declined guaranteeing this behavior:
     *
     * https://www.postgresql.org/message-id/CAKFQuwbgdJ_xNn0YHWGR0D%2Bv%2B3mHGVqJpG_Ejt96KHoJjs6DkA%40mail.gmail.com
     *
     * So we have to make do with single inserts, alas.
     */
    // We must execute each mutation on its own, but we can at least do so in
    // parallel. Note we return a list of promises, each may reject or resolve
    // without causing the others to reject.
    return indexMap<PromiseOrDirect<any>>(async (i) => {
      const context = contextDep.at(i);

      const sqlAttributes: SQL[] = [];
      const sqlValues: SQL[] = [];
      for (const { depId, name, pgCodec } of this.attributes) {
        const attVal = values[depId].at(i);
        // `null` is kept, `undefined` is skipped
        if (attVal !== undefined) {
          const sqlIdent = sql.identifier(name as string);
          const sqlVal = sqlValueWithCodec(attVal, pgCodec);
          sqlAttributes.push(sqlIdent);
          sqlValues.push(sqlVal);
        }
      }

      const meta = Object.create(null);
      let rowsAdded = 0;
      const step = this;
      const queryBuilder: PgInsertSingleQueryBuilder = {
        step,
        alias,
        pendingRowMap: {},
        [$$toSQL]() {
          return alias;
        },
        setMeta(key, value) {
          meta[key] = value;
        },
        getMetaRaw(key) {
          return meta[key];
        },
        addRowBuilder(resource) {
          rowsAdded++;
          return new PgRowBuilder(this, resource || step.resource);
        },
        set(name, attVal) {
          const pgCodec = resource.codec.attributes[name]?.codec;
          if (!pgCodec) {
            throw new Error(`Attribute ${name} not recognized on ${resource}`);
          }
          const sqlIdent = sql.identifier(name as string);
          const sqlVal = sqlValueWithCodec(attVal, pgCodec);
          sqlAttributes.push(sqlIdent);
          sqlValues.push(sqlVal);
        },
        setBuilder() {
          return new RootPgRowBuilder(this, resource || step.resource);
        },
      };

      for (const applyDepId of this.applyDepIds) {
        const val = values[applyDepId].unaryValue();
        if (Array.isArray(val)) {
          val.forEach((v) => v?.(queryBuilder));
        } else {
          val?.(queryBuilder);
        }
      }
      const query = this.qb(queryBuilder.pendingRowMap, {
        sqlAttributes,
        sqlValues,
        table,
        rowsAdded,
        returningPart: rowsAdded > 0 ? returningWithId : returningPart,
        idIdentifier,
        idReturning,
      });
      const { text, values: stmtValues } = sql.compile(query);
      const { rows } = await this.resource.executor.executeMutation({
        context,
        text,
        values: stmtValues,
      });
      return { __proto__: null, m: meta, t: rows[0] ?? [] };
    });
  }

  private qb(
    pendingRowMap: PgInsertSingleQueryBuilder['pendingRowMap'],
    {
      sqlAttributes,
      sqlValues,
      table,
      rowsAdded,
      returningPart,
      idIdentifier,
    }: {
      sqlAttributes: SQL[];
      sqlValues: SQL[];
      table: SQL;
      idIdentifier: SQL;
      idReturning: SQL;
      rowsAdded: number;
      returningPart: SQL;
    }
  ) {
    let rootInsert: SQL;
    if (sqlAttributes.length > 0) {
      // This is our common path
      const attributes = sql.join(sqlAttributes, ', ');
      const values = sql.join(sqlValues, ', ');
      rootInsert = sql`insert into ${table} (${attributes}) values (${values})${returningPart}`;
    } else {
      // No columns to insert?! Odd... but okay.
      rootInsert = sql`insert into ${table} default values${returningPart}`;
    }
    if (rowsAdded === 0) {
      return sql`${rootInsert};`;
    }
    let cte = sql`with ${this.alias} AS (
${rootInsert}
)`;
    let buckets: Record<string, SQL> = {};
    for (const [k, { rows, columns }] of Object.entries(pendingRowMap)) {
      const resource = rows[0].resource;
      const aliasStr = `w_${k}`;
      const alias = identifier(aliasStr);
      const values = rows.map((n) => n.values);
      let definition = [];
      let set = [sql`${idIdentifier} as parent_id`];
      let columnNames = [sql.identifier('parent_id')];
      for (const [name, codec] of Object.entries(columns)) {
        const id = identifier(name);
        definition.push(sql`${id} ${codec.codec.sqlType}`);
        set.push(sql.identifier('input', name));
        columnNames.push(id);
      }
      const body = sql`insert into ${resource.from as SQL} (${sql.join(
        columnNames,
        ', '
      )}) select 
  ${sql.join(set, ', ')}
  from json_to_recordset(${sql.value(JSON.stringify(values))}) input(${sql.join(
        definition,
        ', '
      )}), 
  ${this.alias}
`;

      buckets[k] = sql`${alias} AS (
${body}
)`;
    }
    const select =
      returningPart === sql.blank
        ? sql`\nselect 1`
        : sql`\nselect * from ${this.alias}`;
    cte = sql`${cte},
${sql.join(Object.values(buckets), ',')}${select}`;

    return cte;
  }

  public finalize(): void {
    if (!this.isFinalized) {
      this.locked = true;
      const resourceSource = this.resource.from;
      if (!sql.isSQL(resourceSource)) {
        throw new Error(
          `Error in ${this}: can only insert into sources defined as SQL, however ${
            this.resource
          } has ${inspect(this.resource.from)}`
        );
      }
      let selects = this.selects;

      const fragmentsWithAliases = selects.map(
        (frag, idx) => sql`${frag} as ${sql.identifier(String(idx))}`
      );
      let idIdentifier = identifier('id');
      let idIdx = selects.findIndex((frag) =>
        sql.isEquivalent(frag, idIdentifier)
      );
      if (idIdx === -1) {
        idIdx = selects.length;
      }
      idIdentifier = sql`${this.alias}.${identifier(String(idIdx))}`;
      const idReturning = sql`${identifier('id')} as ${sql.identifier(
        String(idIdx)
      )}`;

      const returningPart =
        fragmentsWithAliases.length === 0
          ? sql.blank
          : sql` returning\n${sql.indent(sql.join(fragmentsWithAliases, ','))}`;

      const withId = [...fragmentsWithAliases, idReturning];
      const returningWithId = sql` returning\n${sql.indent(
        sql.join(withId, ',')
      )}`;
      this.finalizeResults = {
        idIdentifier,
        idReturning,
        idIdx,
        table: sql`${resourceSource} as ${this.alias}`,
        returning: fragmentsWithAliases,
        returningPart,
        returningWithId,
      };
    }

    super.finalize();
  }
  [$$toSQL]() {
    return this.alias;
  }
}

/**
 * Inserts a row into resource with the given specified attribute values.
 */
export function pgInsertSingle<
  TResource extends PgResource<any, any, any, any, any>
>(
  resource: TResource,
  langRelation?: GetPgRegistryCodecRelations<any, any>,
  attributes?: {
    [key in keyof GetPgResourceAttributes<TResource>]?:
      | PgTypedStep<GetPgResourceAttributes<TResource>[key]['codec']>
      | Step;
  }
): PgInsertSingleStep<TResource> {
  return new PgInsertSingleStep(resource, attributes);
}
exportAs('@dataplan/pg', pgInsertSingle, 'pgInsertSingle');

export interface PgInsertSingleQueryBuilder<
  TResource extends PgResource<
    any,
    PgCodecWithAttributes,
    any,
    any,
    any
  > = PgResource<any, PgCodecWithAttributes, any, any, any>
> extends PgQueryBuilder,
    SetterCapable<ObjectForResource<TResource>> {
  set<TAttributeName extends keyof ObjectForResource<TResource>>(
    key: TAttributeName,
    value: ObjectForResource<TResource>[TAttributeName]
  ): void;

  step: PgInsertSingleStep;
  setBuilder(): RootPgRowBuilder;
}

type PgInsertSingleQueryBuilderCallback = (
  qb: PgInsertSingleQueryBuilder
) => void;
