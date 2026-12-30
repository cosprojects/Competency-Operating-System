export * from "./snapshot.ts";
export * from "./planner.ts";
export * from "./control-spec.ts";
export * from "./program.ts";
export * from "./review.ts";
export * from "./open-review.ts";
export * from "./store.ts";
export * from "./budget.ts";
export * from "./release.ts";
export * from "./economics.ts";
export * from "./flow.ts";
export * from "./scenario.ts";
export * from "./route.ts";
export * from "./synthetic-solver.ts";

import type { BuiltProgram } from "./program.ts";

export function getLesson6Components(program: BuiltProgram): {
  positions: string[];
  variantCount: number;
  variants: Array<{
    positionId: string;
    variantId: string;
    role: "primary" | "reserve";
    version: number;
    format: string;
    taskId: string;
    hasOwnKey: boolean;
    hasOwnCheck: boolean;
    contentHash: string;
  }>;
} {
  const positions = ["6.1", "6.2", "6.3"];
  const variants = program.positions
    .filter((position) => positions.includes(position.id))
    .flatMap((position) =>
      position.variants.map((variant) => ({
        positionId: position.id,
        variantId: variant.id,
        role: variant.role,
        version: variant.version,
        format: variant.format,
        taskId: variant.task.taskId,
        hasOwnKey: Boolean(variant.task.answerKey && Object.keys(variant.task.answerKey).length > 0),
        hasOwnCheck: variant.task.criteria.some((criterion) => criterion.checkModes.length > 0),
        contentHash: variant.contentHash,
      })),
    );
  return { positions, variantCount: variants.length, variants };
}
