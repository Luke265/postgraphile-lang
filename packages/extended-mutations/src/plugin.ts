import {
  type PgCodec,
  type PgResource,
  type PgCodecWithAttributes,
  type PgResourceUnique,
  type PgRegistry,
  type PgCodecAttribute,
} from '@dataplan/pg';
import {
  type GrafastFieldConfig,
  type InputObjectFieldApplyResolver,
  Setter,
} from 'grafast';
import {
  type GraphQLInputType,
  type GraphQLInputFieldConfigMap,
  GraphQLList,
  type GraphQLInputFieldConfig,
  GraphQLNonNull,
} from 'graphql';
import { RootPgRowBuilder } from './row-builder.ts';

declare global {
  namespace GraphileBuild {
    interface BehaviorEntities {}
    interface Build {
      pgUpdateLangsByResource: Map<
        string,
        { langResource: PgTableResource; inputTypeName: string }
      >;
    }
    interface Inflection {
      langInsertInput(
        this: GraphileBuild.Inflection,
        details: {
          resource: PgResource<any, any, any, any, any>;
        }
      ): string;
      langUpdateInput(
        this: GraphileBuild.Inflection,
        details: {
          resource: PgResource<any, any, any, any, any>;
        }
      ): string;
    }
    interface ScopeInputObject {
      lang?: 'create' | 'update';
    }
  }
}

export type PgTableResource = PgResource<
  string,
  PgCodecWithAttributes,
  PgResourceUnique[],
  undefined,
  PgRegistry
>;

function isPgTableResource(r: PgResource): r is PgTableResource {
  return !!r.codec.attributes && !r.parameters;
}

export const LangPlugin: GraphileConfig.Plugin = {
  name: 'LangPlugin',
  version: 'n/a',
  before: [],
  inflection: {
    add: {
      langInsertInput(_preset, details) {
        return this.upperCamelCase(
          `${this._singularizedCodecName(
            details.resource.codec
          )}-lang-create-map-input`
        );
      },
      langUpdateInput(_preset, details) {
        return this.upperCamelCase(
          `${this._singularizedCodecName(
            details.resource.codec
          )}-lang-update-map-input`
        );
      },
    },
  },
  schema: {
    hooks: {
      build(build) {
        build.pgUpdateLangsByResource = new Map();
        return build;
      },

      init: {
        after: ['PgCodecs'],
        callback(_, build) {
          const { inflection } = build;
          for (const resource of Object.values(
            build.input.pgRegistry.pgResources
          )) {
            if (!isPgTableResource(resource)) {
              continue;
            }
            const langResource =
              resource.getRelations()['langs']?.remoteResource;
            if (!langResource) {
              continue;
            }
            const details = {
              resource,
            };
            build.recoverable(null, () => {
              const langInputTypeName = inflection.langInsertInput(details);
              const TableInput = build.getGraphQLTypeNameByPgCodec(
                resource.codec,
                'input'
              )!!;
              build.pgUpdateLangsByResource.set(TableInput, {
                langResource,
                inputTypeName: langInputTypeName,
              });

              build.registerInputObjectType(
                langInputTypeName,
                {
                  lang: 'create',
                  pgCodec: resource.codec,
                  pgResource: resource,
                },
                () => {
                  return {
                    description: build.wrapDescription(`TODO`, 'type'),
                    fields: langInputFields(langResource, build),
                  };
                },
                `TODO`
              );

              const updateTypeName = inflection.langUpdateInput(details);

              const tablePatchName = build.getGraphQLTypeNameByPgCodec(
                resource.codec,
                'patch'
              )!!;
              build.pgUpdateLangsByResource.set(tablePatchName, {
                langResource,
                inputTypeName: updateTypeName,
              });
              build.registerInputObjectType(
                updateTypeName,
                {
                  lang: 'update',
                  pgCodec: resource.codec,
                  pgResource: resource,
                },
                () => {
                  return {
                    description: build.wrapDescription(`TODO`, 'type'),
                    fields: langUpdateInputFields(langResource, build),
                  };
                },
                `TODO`
              );
            });
          }
          return _;
        },
      },
      GraphQLInputObjectType_fields(
        fields: GraphQLInputFieldConfigMap,
        build,
        context
      ) {
        const {
          fieldWithHooks,
          scope: { isInputType, isPgPatch },
          Self: { name },
        } = context;
        const meta =
          (isInputType || isPgPatch) && build.pgUpdateLangsByResource.get(name);
        if (!meta) {
          return fields;
        }
        // add 'langs' field to patch type

        const type = build.getInputTypeByName(meta.inputTypeName);

        if (isInputType) {
          return build.extend(
            fields,
            {
              langs: fieldWithHooks(
                {
                  fieldName: 'langs',
                },
                () => {
                  return {
                    description: `Test description`,
                    type: new GraphQLList(new GraphQLNonNull(type)),
                    apply: ($insert: RootPgRowBuilder) => {
                      return () => $insert.setRelation('langs');
                    },
                  };
                }
              ),
            },
            'Test'
          );
        } else if (isPgPatch) {
          return build.extend(
            fields,
            {
              langs: fieldWithHooks(
                {
                  fieldName: 'langs',
                },
                () => {
                  return {
                    description: `Test description`,
                    type: new GraphQLList(new GraphQLNonNull(type)),
                    apply: ($insert: RootPgRowBuilder) => {
                      return () => $insert.setRelation('langs');
                    },
                  };
                }
              ),
            },
            'Test'
          );
        }
        return fields;
      },
    },
  },
};

function langInputFields(
  table: PgTableResource,
  build: GraphileBuild.Build
): GraphileBuild.GrafastInputObjectTypeConfig['fields'] {
  const {
    inflection,
    graphql: { GraphQLNonNull },
  } = build;
  return ({ fieldWithHooks }) => {
    const fields: { [_: string]: GraphQLInputFieldConfig } = {};
    for (const [attrName, attr] of Object.entries(table.codec.attributes)) {
      if (attrName === 'parent_id' || attrName === 'id') {
        continue;
      }
      const fieldName = inflection.attribute({
        codec: table.codec,
        attributeName: attrName,
      });
      const shouldNotNull = !!attr.notNull && !attr.hasDefault;
      fields[fieldName] = fieldWithHooks({ fieldName }, () => {
        const coreType = build.getGraphQLTypeByPgCodec(
          attr.codec,
          'input'
        )! as GraphQLInputType;
        return {
          type: shouldNotNull ? new GraphQLNonNull(coreType) : coreType,
          apply: buildApplyPlanForCodec(attrName, attr, build),
        };
      });
    }
    return fields;
  };
}

function langUpdateInputFields(
  table: PgTableResource,
  build: GraphileBuild.Build
): GraphileBuild.GrafastInputObjectTypeConfig['fields'] {
  const {
    inflection,
    graphql: { GraphQLNonNull },
  } = build;
  return ({ fieldWithHooks }) => {
    const fields: { [_: string]: GraphQLInputFieldConfig } = {};
    for (const [attrName, attr] of Object.entries(table.codec.attributes)) {
      if (attrName === 'parent_id' || attrName === 'id') {
        continue;
      }
      const fieldName = inflection.attribute({
        codec: table.codec,
        attributeName: attrName,
      });
      const shouldNotNull = attrName === 'lang_id';
      fields[fieldName] = fieldWithHooks({ fieldName }, () => {
        const coreType = build.getGraphQLTypeByPgCodec(
          attr.codec,
          'input'
        )! as GraphQLInputType;
        return {
          type: shouldNotNull ? new GraphQLNonNull(coreType) : coreType,
          apply: buildApplyPlanForCodec(attrName, attr, build),
        };
      });
    }
    return fields;
  };
}

function buildApplyPlanForCodec(
  name: string,
  { codec }: PgCodecAttribute,
  { inflection }: GraphileBuild.Build
): InputObjectFieldApplyResolver</*PgRowBuilder*/ any> {
  const fieldAttrMap = buildFieldNameToAttrNameMap(codec, inflection);
  if (fieldAttrMap) {
    return ($step, input) => {
      $step.set(name, mapFieldsToAttrs(input, fieldAttrMap));
      return $step;
    };
  }
  return ($step: Setter, input) => {
    $step.set(name, input);
    return $step;
  };
}

export type FieldNameToAttrNameMap = {
  [fieldName: string]: string | [string, FieldNameToAttrNameMap];
};

export function buildFieldNameToAttrNameMap(
  codec: PgCodec,
  inflection: GraphileBuild.Inflection
): FieldNameToAttrNameMap | undefined {
  if (codec.arrayOfCodec) {
    codec = codec.arrayOfCodec;
  }

  if (!codec.attributes) {
    return;
  }

  const map: FieldNameToAttrNameMap = {};
  for (const [attrName, attr] of Object.entries(codec.attributes)) {
    const fieldName = inflection.attribute({
      attributeName: attrName,
      // @ts-ignore
      codec,
    });
    const attrMap = buildFieldNameToAttrNameMap(attr.codec, inflection);
    map[fieldName] = attrMap ? [attrName, attrMap] : attrName;
  }

  return map;
}

function mapFieldsToAttrs(
  value: unknown,
  map: FieldNameToAttrNameMap
): unknown {
  if (Array.isArray(value)) {
    return value.map((v) => mapFieldsToAttrs(v, map));
  }

  if (typeof value !== 'object' || value === null) {
    return value;
  }

  const attrs: Record<string, unknown> = {};
  for (const [key, _value] of Object.entries(value)) {
    const attrName = map[key];
    if (typeof attrName === 'string') {
      // simple attribute, just map it
      attrs[attrName] = _value;
      continue;
    }

    const [attrNameKey, subMap] = attrName;
    attrs[attrNameKey] = mapFieldsToAttrs(_value, subMap);
  }

  return attrs;
}
