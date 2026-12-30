import type { Tariff } from "../learning-automation/budget.ts";
import type { UsageRecord } from "../learning-automation/store.ts";
import type {
  CostBasis,
  CostOrigin,
  LifecyclePhase,
  ManualEntryKind,
  OperationCategory,
  ReviewVerdict,
} from "./constants.ts";

export type EconomicsCurrency = string;
export type VariantRole = "base" | "additional" | "unknown";
export type ChangeType = "initial_fill" | "update" | "none";
export type ReviewKind = "initial" | "recheck" | "manual_edit_recheck";
export type CheckMode = "local" | "model" | "expert";
export type LearnerOutcome = "correct" | "wrong" | "assisted" | "awaiting_expert" | "invalid" | "draft";

/** Тариф DS-09.4 с явной пометкой, что ставка тестовая, а не фактическая. */
export interface EconomicsTariff extends Tariff {
  syntheticTestRate?: boolean;
  origin?: CostOrigin;
}

/**
 * Расширение `UsageRecord` DS-09.4 только необязательными экономическими
 * метаданными. Обязательные поля, единицы и семантика DS-09.4 сохранены.
 */
export interface EconomicsUsageRecord extends UsageRecord {
  operationId?: string;
  revision?: number;
  operationKind?: OperationCategory;
  changeType?: ChangeType;
  professionId?: string | null;
  professionIds?: string[];
  contextId?: string | null;
  variantId?: string | null;
  variantRole?: VariantRole;
  objectiveVersion?: number;
  reviewKind?: ReviewKind;
  accepted?: boolean;
  synthetic?: boolean;
  origin?: CostOrigin;
  chargeEvidence?: "actual_provider_statement" | "synthetic_fixture" | "unknown";
  learnerCaseId?: string | null;
  learnerAttemptId?: string | null;
  note?: string;
}

export interface TaskVersionMeta {
  taskId: string;
  taskVersion: number;
  objectiveId: string;
  objectiveVersion?: number;
  cycleId?: string | null;
  professionId?: string | null;
  contextId?: string | null;
  variantId?: string | null;
  variantRole?: VariantRole;
  changeType?: ChangeType;
  accepted?: boolean;
}

export interface ReviewOutcome {
  reviewId: string;
  taskId: string;
  taskVersion: number;
  objectiveId?: string | null;
  objectiveVersion?: number;
  cycleId?: string | null;
  professionId?: string | null;
  contextId?: string | null;
  verdict: ReviewVerdict;
  reviewKind?: ReviewKind;
  reviewedAt: string;
  independent?: boolean;
  synthetic?: boolean;
}

export interface ManualEntry {
  id: string;
  operationId?: string;
  revision?: number;
  kind: ManualEntryKind;
  reviewKind?: ReviewKind;
  minutes: number | null;
  hourlyRate: number | null;
  currency: string | null;
  rateVersion?: string | null;
  occurredAt: string;
  cycleId?: string | null;
  objectiveId?: string | null;
  objectiveVersion?: number;
  taskId?: string | null;
  taskVersion?: number | null;
  professionId?: string | null;
  professionIds?: string[];
  contextId?: string | null;
  variantId?: string | null;
  variantRole?: VariantRole;
  changeType?: ChangeType;
  synthetic?: boolean;
  origin?: CostOrigin;
  note?: string;
}

export interface ComponentInvestment {
  id: string;
  componentId: string;
  componentVersion: string;
  developmentHours: number | null;
  developmentHourlyRate: number | null;
  supportHoursPerPeriod?: number | null;
  supportPeriods?: number | null;
  supportHourlyRate?: number | null;
  expectedTotalUses?: number | null;
  currency: string | null;
  synthetic?: boolean;
  origin?: CostOrigin;
  note?: string;
}

export interface LearnerActivityEntry {
  id: string;
  attemptId: string;
  caseId?: string | null;
  taskId: string;
  taskVersion: number;
  objectiveId?: string | null;
  professionId?: string | null;
  occurredAt: string;
  outcome: LearnerOutcome;
  checkMode: CheckMode;
  completed?: boolean;
  modelUsageId?: string | null;
  expertMinutes?: number | null;
  expertHourlyRate?: number | null;
  expertCurrency?: string | null;
  synthetic?: boolean;
  origin?: CostOrigin;
  note?: string;
}

export interface CompositeCaseSummary {
  caseId: string;
  professionId: string;
  totalActions: number;
  completedActions: number;
  caseCompleted: boolean;
  source?: string;
}

export interface OperationCounts {
  generator: number;
  generatorRevision: number;
  methodologistOwn: number;
  methodologistCompare: number;
  recheckOwn: number;
  recheckCompare: number;
}

export interface ManualMinutesPlan {
  review: number;
  revision: number;
  correction: number;
}

export interface UpdateScenario {
  id: string;
  professionId: string;
  mode: "no_change" | "partial_update" | "full_update";
  changedObjectives: number;
  changedTaskVariants: number;
  sharedObjectives: string[];
  professionSpecificOperations: OperationCounts;
  sharedOperations?: OperationCounts;
  manualMinutes: ManualMinutesPlan;
  sharedManualMinutes?: ManualMinutesPlan;
  origin?: CostOrigin;
  note?: string;
}

export interface SensitivityConfig {
  returnShares?: number[];
  priceMultipliers?: number[];
  volumeMultipliers?: number[];
  expertShares?: number[];
  reuseScales?: number[];
  professionCounts?: number[];
  expertReviewUnit?: { minutes: number; hourlyRate: number; currency: string; origin?: CostOrigin };
}

export interface EconomicsPeriod {
  id: string;
  from: string;
  to: string;
  timezone: string;
}

export interface EconomicsInput {
  schemaVersion?: string;
  label?: string;
  period: EconomicsPeriod;
  tariffs: EconomicsTariff[];
  usage: EconomicsUsageRecord[];
  reviews?: ReviewOutcome[];
  taskVersions?: TaskVersionMeta[];
  manualEntries?: ManualEntry[];
  componentInvestments?: ComponentInvestment[];
  learnerActivities?: LearnerActivityEntry[];
  compositeCases?: CompositeCaseSummary[];
  updateScenarios?: UpdateScenario[];
  sensitivity?: SensitivityConfig;
  acceptedObjectives?: Array<{ objectiveId: string; version?: number }>;
  notes?: string[];
}

export interface Gap {
  code: string;
  message: string;
  recordId: string | null;
  operationId: string | null;
  field: string | null;
  severity: "error" | "warning";
}

export interface BasisBreakdown {
  amount: number;
  count: number;
}

export interface CurrencyTotal {
  currency: string;
  knownAmount: number;
  totalAmount: number | null;
  complete: boolean;
  unknownCount: number;
  byBasis: Record<string, BasisBreakdown>;
  confirmedChargeCount: number;
  confirmedChargeProvenCount: number;
}

export interface MoneyTotal {
  currency: string | null;
  knownAmount: number | null;
  totalAmount: number | null;
  complete: boolean;
  unknownCount: number;
  empty: boolean;
  reason: string | null;
  byCurrency: Record<string, CurrencyTotal>;
  byBasis: Record<string, BasisBreakdown>;
  confirmedCharge: {
    count: number;
    syntheticCount: number;
    provenActualChargeCount: number;
    proven: boolean;
    note: string;
  };
  gapCodes: string[];
}

export interface CostSlice {
  model: MoneyTotal;
  manual: MoneyTotal;
  combined: MoneyTotal;
}

export interface UnitValue {
  currency: string | null;
  model: number | null;
  manual: number | null;
  combined: number | null;
  complete: boolean;
  reason: string | null;
}

export interface UnitCost {
  id: string;
  title: string;
  numerator: CostSlice;
  denominator: number;
  denominatorLabel: string;
  unit: UnitValue | null;
  unitByCurrency: Record<string, UnitValue>;
  reason: string | null;
  criterion: string;
  formula: string;
  additive: false;
  overlapsWith: string[];
  origin: CostOrigin;
}

export interface UsageTotals {
  money: MoneyTotal;
  attempts: number;
  failedAttempts: number;
  retries: number;
  byBasis: Record<CostBasis, { amount: number; count: number }>;
}
