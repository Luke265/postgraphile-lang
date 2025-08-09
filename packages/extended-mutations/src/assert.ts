import {
  type PgClassSingleStep,
  PgDeleteSingleStep,
  type PgResource,
  PgSelectSingleStep,
} from '@dataplan/pg';
import type { ExecutableStep } from 'grafast';
import { PgInsertSingleStep } from './steps/pgInsertSingle.ts';
import { PgUpdateSingleStep } from './steps/pgUpdateSingle.ts';

export function assertPgClassSingleStep<
  TResource extends PgResource<any, any, any, any, any>
>(
  step: ExecutableStep | PgClassSingleStep<TResource>
): asserts step is PgClassSingleStep<TResource> {
  if (
    !(
      step instanceof PgSelectSingleStep ||
      step instanceof PgInsertSingleStep ||
      step instanceof PgUpdateSingleStep ||
      step instanceof PgDeleteSingleStep
    )
  ) {
    throw new Error(
      `Expected a PgSelectSingleStep, PgInsertSingleStep, PgUpdateSingleStep or PgDeleteSingleStep, however we received '${step}'.`
    );
  }
}
