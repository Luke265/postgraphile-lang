import { Modifier } from 'grafast';
import type { PgQueryBuilder } from './interfaces.ts';
import type { PgTableResource } from './plugin.ts';
import type { PgCodecAttribute } from '@dataplan/pg';

export class RootPgRowBuilder extends Modifier<any> {
  readonly resource: PgTableResource;
  readonly values: Record<string, unknown> = {};
  readonly columns: Record<string, PgCodecAttribute> = {};

  constructor(parent: PgQueryBuilder, resource: PgTableResource) {
    super(parent);
    this.resource = resource;
  }

  apply(): void {}

  set(key: string, value: unknown): void {
    this.parent.set(key, value);
  }

  setRelation(relationName: string) {
    const rel = this.resource.getRelation(relationName);
    if (!rel) {
      throw new Error(
        `Relation ${relationName} not found on resource ${this.resource.name}`
      );
    }

    const rb = this.parent.addRowBuilder(rel.remoteResource as PgTableResource);

    return rb;
  }
}

export class PgRowBuilder extends RootPgRowBuilder {
  readonly resource: PgTableResource;
  readonly values: Record<string, unknown> = {};

  constructor(parent: PgQueryBuilder, resource: PgTableResource) {
    super(parent, resource);
    this.resource = resource;
  }

  apply(): void {
    const rows = (this.parent.pendingRowMap[this.resource.name] ??= {
      columns: {},
      rows: [],
    });
    Object.assign(rows.columns, this.columns);
    rows.rows.push(this);
  }

  set(key: string, value: unknown): void {
    if (this.values[key]) {
      throw new Error(`Value for ${key} already set for ${this.resource.name}`);
    }
    const pgAttribute = this.resource.codec.attributes[key];
    if (!pgAttribute) {
      throw new Error(`Attribute ${key} not recognized on ${this.resource}`);
    }
    this.columns[key] = pgAttribute;
    this.values[key] = value;
  }

  setRelation(relationName: string) {
    const rel = this.resource.getRelation(relationName);
    if (!rel) {
      throw new Error(
        `Relation ${relationName} not found on resource ${this.resource.name}`
      );
    }

    const rb = this.parent.addRowBuilder(rel.remoteResource as PgTableResource);

    return rb;
  }
}
