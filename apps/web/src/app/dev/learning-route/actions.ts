"use server";

import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { readFile, realpath } from "node:fs/promises";
import { buildControlProgramFromRepo } from "../../../../../../src/methodology/v1/learning-functional/program.ts";
import { PublicLearningRouteService } from "../../../../../../src/methodology/v1/learning-functional/route.ts";
import type { PersonalLearningService, ServerContext } from "../../../../../../src/methodology/v1/learning-functional/store.ts";

import { initializeFunctionalStore, registerEdition, withLearner } from "../../../../../../src/methodology/v1/learning-functional/postgres.ts";
import type { BuiltProgram } from "../../../../../../src/methodology/v1/learning-functional/program.ts";

export type Command =
  | { action: "route" }
  | { action: "open" | "help" | "explain"; id: string }
  | { action: "save"; id: string; text: string; revision: number | null }
  | { action: "submit"; id: string; key: string; revision: number | null; response: unknown }
  | { action: "clarify" | "dispute"; id: string; text: string };

// Only the dedicated socket created by preview-pg.mjs. Never fall back to DATABASE_URL.
async function connectPreview() {
  const dir = process.env.AXIONA_PRACTICE_PG;
  if (!dir || !/^\/private\/tmp\/axiona-preview-[a-zA-Z0-9]{6}$/.test(dir) ||
      await realpath(dir) !== dir || await readFile(path.join(dir,".axiona-preview"),"utf8") !== dir)
    throw new Error("PREVIEW_CLUSTER_REQUIRED");
  const db = new PrismaClient({ datasourceUrl:
    "postgresql://axiona_preview@localhost:5432/postgres?connection_limit=4&host=" + encodeURIComponent(dir) });
  try {
    const [cluster] = await db.$queryRaw<{dir:string}[]>`SELECT current_setting('data_directory') AS dir`;
    if (cluster?.dir !== path.join(dir,"data")) throw new Error("INVALID_CLUSTER");
    const program = await buildControlProgramFromRepo(path.resolve(process.cwd(), "../.."));
    await initializeFunctionalStore(db);
    await registerEdition(db,program);
    return { db, professionId:program.spec.professionId, programEdition:program.version };
  } catch (error) {
    await db.$disconnect();
    throw error;
  }
}

let connection: ReturnType<typeof connectPreview> | undefined;

async function execute(command: Command, context: ServerContext, service: PersonalLearningService, program: BuiltProgram) {
  const api = new PublicLearningRouteService({ service, program,
    isolatedSyntheticTestMode: process.env.AXIONA_PREVIEW_SYNTHETIC_CREDIT === "1" });
  if (command.action === "route") {
    const result = await api.getRoute(context);
    if (!result.ok) throw new Error("ROUTE_UNAVAILABLE");
    return { ok: true as const, route: result.route, topic: program.spec.topic,
      profession: program.spec.professionLabel,
      kinds: Object.fromEntries(program.plan.lessons.map(l => [l.id, l.elementKind])) };
  }
  const positionId = command.id;
  if (!program.positions.some(p => p.id === positionId)) throw new Error("UNKNOWN_POSITION");
  switch (command.action) {
    case "open": return api.openPosition(context, positionId);
    case "help": return api.openHelp(context, { positionId, level: 1 });
    case "explain": return api.openExplanation(context, { positionId });
    case "save": return api.saveDraft(context, { positionId, draftText: command.text, expectedRevision: command.revision });
    case "submit": {
      const state = await service.getScopedState(context);
      const saved = state?.positions[positionId];
      if (!saved?.submissionIndex[command.key] && (saved?.draft?.revision ?? null) !== command.revision)
        return {ok:false as const, error:"DRAFT_CONFLICT" as const};
      return api.submitPosition(context, { positionId, submissionKey: command.key, response: command.response });
    }
    case "clarify": return api.clarifyPosition(context, { positionId, supplement: command.text });
    case "dispute": return api.disputePosition(context, { positionId, text: command.text });
  }
}

export async function practice(command: Command) {
  if (process.env.NODE_ENV === "production" || process.env.LEARNING_STAND !== "1") throw new Error("OFFLINE");
  if (JSON.stringify(command).length > 32000) throw new Error("TOO_LARGE");
  const jar = await cookies();
  let ref = jar.get("axiona_practice_preview")?.value;
  if (!ref || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ref)) {
    if (command.action !== "route") throw new Error("SESSION_EXPIRED");
    ref = randomUUID();
    jar.set("axiona_practice_preview", ref, { httpOnly: true, sameSite: "strict", path: "/dev/learning-route" });
  }
  const mode = process.env.AXIONA_PREVIEW_SYNTHETIC_CREDIT === "1" ? "synthetic" : "observe";
  const authenticatedLearnerRef = mode + "-" + ref;
  async function dispatch(retry: boolean): Promise<Awaited<ReturnType<typeof execute>>> {
    const active = connection ??= connectPreview().catch(error => {
      connection = undefined;
      throw error;
    });
    const {db, professionId, programEdition} = await active;
    const context = {authenticatedLearnerRef, professionId, programEdition};
    let entered = false;
    try {
      return await withLearner(db, context, (service,program) => {
        entered = true;
        return execute(command,context,service,program);
      });
    } catch (error) {
      if (!(error instanceof Error) || !("code" in error) || error.code !== "P1017") throw error;
      if (connection === active) {
        connection = undefined;
        await db.$disconnect();
      }
      // После потери соединения не повторяем произвольную запись с неизвестным итогом.
      if (!retry || (entered && command.action !== "route")) throw error;
      return dispatch(false);
    }
  }
  return dispatch(true);
}
