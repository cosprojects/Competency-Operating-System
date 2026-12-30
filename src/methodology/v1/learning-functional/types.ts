export type VariantRole = "primary" | "reserve";

export interface AssessmentCriterion {
  code: string;
  statement: string;
  checkModes: Array<"auto" | "human" | "expert">;
  autoCheck?:
    | "selection_matches_key"
    | "error_items_match"
    | "fix_matches"
    | "order_matches_key"
    | "response_within_limits";
  sourcePositionId?: string;
  variantRole?: VariantRole;
}

export type ServiceResultState =
  | "invalid_form"
  | "wrong_answer"
  | "correct_with_help"
  | "independent_success"
  | "clarification"
  | "awaiting"
  | "dispute"
  | "technical_failure"
  | "no_available_task";
