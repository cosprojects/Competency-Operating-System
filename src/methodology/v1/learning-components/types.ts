import type {
  ATTEMPT_RESULT_VERSION,
  LearningComponentFormat,
  LearningComponentId,
} from "./constants.ts";
import type {
  ComparisonAnswerKey,
  ComparisonParams,
  ComparisonResponse,
  ErrorFindingAnswerKey,
  ErrorFindingParams,
  ErrorFindingResponse,
  LearningComponentCriterion,
  LearningTaskContext,
  OpenSolutionAnswerKey,
  OpenSolutionParams,
  OpenSolutionResponse,
  QuizAnswerKey,
  QuizParams,
  QuizResponse,
  SequenceAnswerKey,
  SequenceParams,
  SequenceResponse,
} from "./schemas.ts";

export { ATTEMPT_RESULT_VERSION } from "./constants.ts";

/** Публичная часть задания: не содержит эталона и служебных полей проверки. */
export interface LearningTaskCommon {
  taskId: string;
  taskVersion: number;
  registryVersion: string;
  componentVersion: number;
  responseVersion: string;
  context: LearningTaskContext;
  conditionPublic: string;
  materials: string[];
  hints: string[];
  feedback: string;
  criteria: LearningComponentCriterion[];
  safety: string;
  accessibility: string;
}

export interface PublicTaskCommon extends LearningTaskCommon {}

export type LearningTaskDefinition =
  | (LearningTaskCommon & {
      format: "quiz";
      componentId: "learning-quiz";
      params: QuizParams;
      answerKey: QuizAnswerKey;
    })
  | (LearningTaskCommon & {
      format: "comparison";
      componentId: "learning-comparison";
      params: ComparisonParams;
      answerKey: ComparisonAnswerKey;
    })
  | (LearningTaskCommon & {
      format: "error_finding";
      componentId: "learning-error-finding";
      params: ErrorFindingParams;
      answerKey: ErrorFindingAnswerKey;
    })
  | (LearningTaskCommon & {
      format: "sequence";
      componentId: "learning-sequence";
      params: SequenceParams;
      answerKey: SequenceAnswerKey;
    })
  | (LearningTaskCommon & {
      format: "open_solution";
      componentId: "learning-open-solution";
      params: OpenSolutionParams;
      answerKey: OpenSolutionAnswerKey;
    });

export type PublicLearningTask =
  | (PublicTaskCommon & {
      format: "quiz";
      componentId: "learning-quiz";
      params: QuizParams;
    })
  | (PublicTaskCommon & {
      format: "comparison";
      componentId: "learning-comparison";
      params: ComparisonParams;
    })
  | (PublicTaskCommon & {
      format: "error_finding";
      componentId: "learning-error-finding";
      params: ErrorFindingParams;
    })
  | (PublicTaskCommon & {
      format: "sequence";
      componentId: "learning-sequence";
      params: SequenceParams;
    })
  | (PublicTaskCommon & {
      format: "open_solution";
      componentId: "learning-open-solution";
      params: OpenSolutionParams;
    });

export interface TypedResponseEnvelopeBase {
  taskId: string;
  taskVersion: number;
  componentId: LearningComponentId;
  componentVersion: number;
  paramsVersion: string;
  responseVersion: string;
  hintsUsed: number;
}

export type TypedLearningResponseEnvelope =
  | (TypedResponseEnvelopeBase & { format: "quiz"; response: QuizResponse })
  | (TypedResponseEnvelopeBase & { format: "comparison"; response: ComparisonResponse })
  | (TypedResponseEnvelopeBase & { format: "error_finding"; response: ErrorFindingResponse })
  | (TypedResponseEnvelopeBase & { format: "sequence"; response: SequenceResponse })
  | (TypedResponseEnvelopeBase & { format: "open_solution"; response: OpenSolutionResponse });

/** Публичная форма ответа для клиента: без пояснений эталона. */
export type PublicResponseEnvelope = TypedLearningResponseEnvelope;

export type CriterionVerdictValue = "pass" | "fail" | "not_auto";

export interface CriterionVerdict {
  code: string;
  statement: string;
  checkModes: Array<"auto" | "human" | "expert">;
  verdict: CriterionVerdictValue;
  reason: string;
}

export interface ReviewRubricItem {
  code: string;
  statement: string;
  guidance?: string;
}

export interface ReviewRouting {
  required: true;
  reviewer: "human" | "expert";
  rubric: ReviewRubricItem[];
  reason: string;
}

export type AttemptStatus =
  | "invalid_response"
  | "passed"
  | "failed"
  | "pending_review"
  | "pending_expert";

export type SupportLevel = "independent" | "with_hint" | "assisted";

export interface AttemptEvaluation {
  resultVersion: typeof ATTEMPT_RESULT_VERSION;
  taskId: string;
  taskVersion: number;
  taskFormat: LearningComponentFormat;
  componentId: LearningComponentId;
  componentVersion: number;
  paramsVersion: string;
  responseVersion: string;
  attemptNumber: number;
  hintsUsed: number;
  supportLevel: SupportLevel;
  checkPolicy: "deterministic_auto" | "expert_rubric";
  status: AttemptStatus;
  checks: CriterionVerdict[];
  manualCriteria: string[];
  reviewRouting?: ReviewRouting;
  feedbackTitle: string;
  feedbackText: string;
  issues: string[];
  retryAllowed: true;
}

export interface LearningAttemptRecord {
  attemptId: string;
  taskId: string;
  taskVersion: number;
  taskFormat: LearningComponentFormat;
  componentId: LearningComponentId;
  componentVersion: number;
  paramsVersion: string;
  responseVersion: string;
  attemptNumber: number;
  hintsUsed: number;
  response: unknown | null;
  status: "draft" | "auto_checked" | AttemptStatus;
  evaluation: AttemptEvaluation | null;
  createdAt: string;
  updatedAt: string;
}
