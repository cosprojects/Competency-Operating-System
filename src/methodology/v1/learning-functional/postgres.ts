import type { PrismaClient, Prisma } from "@prisma/client";
import { PersonalLearningService, PERSONAL_STORE_SCHEMA_VERSION, resolveServerScope } from "./store.ts";
import type { ServerContext, LearnerScopeState } from "./store.ts";
import { SharedBudgetLedger } from "./budget.ts";
import type { BudgetLimits, SharedBudgetState } from "./budget.ts";
import type { BuiltProgram } from "./program.ts";

// Серверная граница транзакции для изолированного стенда. Внешние вызовы внутри запрещены.
export async function initializeFunctionalStore(db: PrismaClient) {
  await db.$transaction(async tx => {
    await tx.$executeRaw`CREATE TABLE IF NOT EXISTS ds10_program (
      profession text NOT NULL, edition text NOT NULL, content jsonb NOT NULL,
      PRIMARY KEY (profession, edition))`;
    await tx.$executeRaw`CREATE TABLE IF NOT EXISTS ds10_state (
      area text PRIMARY KEY, payload jsonb, revision bigint NOT NULL DEFAULT 0)`;
  });
}

async function locked<T>(tx: Prisma.TransactionClient, area: string, fn: (value: unknown) => Promise<[T, unknown]>) {
  await tx.$executeRaw`INSERT INTO ds10_state(area) VALUES (${area}) ON CONFLICT DO NOTHING`;
  const [row] = await tx.$queryRaw<{payload:unknown}[]>`SELECT payload FROM ds10_state WHERE area=${area} FOR UPDATE`;
  if (!row) throw new Error("STATE_MISSING");
  const [result, updated] = await fn(row.payload);
  const json = JSON.stringify(updated);
  await tx.$executeRaw`UPDATE ds10_state SET payload=${json}::jsonb, revision=revision+1
    WHERE area=${area} AND payload IS DISTINCT FROM ${json}::jsonb`;
  return result;
}

export async function registerEdition(db: PrismaClient, program: BuiltProgram) {
  const profession = program.spec.professionId;
  const edition = program.version;
  const content = JSON.stringify(program);
  await db.$executeRaw`INSERT INTO ds10_program(profession,edition,content)
    VALUES (${profession},${edition},${content}::jsonb) ON CONFLICT DO NOTHING`;
  const [row] = await db.$queryRaw<{matches:boolean}[]>`SELECT content = ${content}::jsonb AS matches
    FROM ds10_program WHERE profession=${profession} AND edition=${edition}`;
  if (!row?.matches) throw new Error("EDITION_CONFLICT");
}

export function withLearner<T>(db: PrismaClient, context: ServerContext,
  operation: (service: PersonalLearningService, program: BuiltProgram) => Promise<T>) {
  const scope = resolveServerScope(context);
  const area = JSON.stringify(["personal",scope.learnerRef,scope.professionId,scope.gradeId,scope.programEdition]);
  return db.$transaction(async tx => {
    const [row] = await tx.$queryRaw<{content:BuiltProgram}[]>`SELECT content FROM ds10_program
      WHERE profession=${scope.professionId} AND edition=${scope.programEdition}`;
    if (!row) throw new Error("EDITION_UNAVAILABLE");
    return locked<T>(tx,area,async value => {
      const state = value as {schemaVersion:string; record:LearnerScopeState} | null;
      const record = state?.record;
      if (state && (state.schemaVersion !== PERSONAL_STORE_SCHEMA_VERSION || !record ||
          record.learnerRef !== scope.learnerRef || record.professionId !== scope.professionId ||
          record.gradeId !== scope.gradeId || record.programEdition !== scope.programEdition)) {
        throw new Error("INVALID_PERSONAL_STATE");
      }
      const service = PersonalLearningService.fromSnapshot({
        schemaVersion: PERSONAL_STORE_SCHEMA_VERSION, scopes: record ? {[scope.key]:record} : {},
      });
      service.registerProgram({edition:scope.programEdition, program:row.content});
      const result = await operation(service,row.content);
      const snapshot = service.snapshot();
      if (Object.keys(snapshot.scopes).some(key => key !== scope.key)) throw new Error("AREA_FORBIDDEN");
      const saved = snapshot.scopes[scope.key];
      return [result,saved ? {schemaVersion:snapshot.schemaVersion,record:saved} : null];
    });
  }, {isolationLevel:"ReadCommitted",timeout:15000});
}

export function withBudget<T>(db: PrismaClient, limits: Record<string,BudgetLimits>,
  operation: (ledger: SharedBudgetLedger) => Promise<T>) {
  return db.$transaction(tx => locked<T>(tx,"budget",async value => {
    const stored = value as SharedBudgetState | null;
    const ledger = await SharedBudgetLedger.load({limits:structuredClone(limits)});
    if (stored) {
      if (stored.version !== 1 || !Array.isArray(stored.records)) throw new Error("INVALID_LEDGER");
      ledger.state.records = stored.records;
    }
    const result = await operation(ledger);
    return [result,ledger.state];
  }), {isolationLevel:"ReadCommitted",timeout:15000});
}
