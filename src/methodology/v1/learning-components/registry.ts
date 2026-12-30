import {
  ANSWER_KEY_VERSIONS,
  CHECK_POLICY_BY_FORMAT,
  COMPONENT_FORMAT_BY_ID,
  COMPONENT_REGISTRY_VERSION,
  COMPONENT_VERSIONS,
  FORMAT_LABELS,
  LEARNING_COMPONENT_FORMATS,
  LEARNING_COMPONENT_IDS,
  PARAMS_VERSIONS,
  RESPONSE_VERSIONS,
  TASK_COUNT_LIMITS,
  type ComponentCheckMode,
  type LearningComponentFormat,
  type LearningComponentId,
} from "./constants.ts";

export interface ComponentCapabilities {
  keyboard: true;
  mobileInput: true;
  dragAlternative: boolean;
  hintLevels: number;
  expertReview: boolean;
}

export interface ComponentRegistryEntry {
  registryVersion: string;
  componentId: LearningComponentId;
  componentVersion: number;
  format: LearningComponentFormat;
  label: string;
  description: string;
  rendererKey: string;
  paramsVersion: string;
  responseVersion: string;
  answerKeyVersion: string;
  checkPolicy: "deterministic_auto" | "expert_rubric";
  supportedCheckModes: readonly ComponentCheckMode[];
  allowedAutoChecks: readonly string[];
  capabilities: ComponentCapabilities;
}

const SUPPORTED_CHECK_MODES: ComponentCheckMode[] = ["auto", "human", "expert"];
const EXPERT_CHECK_MODES: ComponentCheckMode[] = ["human", "expert"];

function entryFor(format: LearningComponentFormat, description: string, dragAlternative: boolean): ComponentRegistryEntry {
  const componentId = LEARNING_COMPONENT_IDS.find((id) => COMPONENT_FORMAT_BY_ID[id] === format);
  if (!componentId) throw new Error(`Нет компонента для формата ${format}`);
  const policy = CHECK_POLICY_BY_FORMAT[format];
  return Object.freeze({
    registryVersion: COMPONENT_REGISTRY_VERSION,
    componentId,
    componentVersion: COMPONENT_VERSIONS[format],
    format,
    label: FORMAT_LABELS[format],
    description,
    rendererKey: `learning-task-renderer:${format}`,
    paramsVersion: PARAMS_VERSIONS[format],
    responseVersion: RESPONSE_VERSIONS[format],
    answerKeyVersion: ANSWER_KEY_VERSIONS[format],
    checkPolicy: policy.policy,
    supportedCheckModes: policy.policy === "expert_rubric" ? EXPERT_CHECK_MODES : SUPPORTED_CHECK_MODES,
    allowedAutoChecks: [...policy.allowedAutoChecks],
    capabilities: Object.freeze({
      keyboard: true,
      mobileInput: true,
      dragAlternative,
      hintLevels: TASK_COUNT_LIMITS.hintsMax,
      expertReview: policy.policy === "expert_rubric",
    }),
  });
}

export const REGISTRY_COMPONENTS: readonly ComponentRegistryEntry[] = Object.freeze([
  entryFor(
    "quiz",
    "Выбор одного или нескольких вариантов ответа; детерминированная сверка выбора.",
    false,
  ),
  entryFor(
    "comparison",
    "Сравнение вариантов по критериям в таблице; выбор варианта и детерминированная сверка.",
    false,
  ),
  entryFor(
    "error_finding",
    "Поиск ошибочного элемента в артефакте и выбор исправления; детерминированная сверка.",
    false,
  ),
  entryFor(
    "sequence",
    "Упорядочивание шагов кнопками «поднять/опустить»; перетаскивание необязательно.",
    true,
  ),
  entryFor(
    "open_solution",
    "Развёрнутый ответ без автоприговора; маршрутизация эксперту с рубрикой.",
    false,
  ),
]);

const BY_ID = new Map(REGISTRY_COMPONENTS.map((entry) => [entry.componentId, entry]));

export function isKnownRegistryVersion(version: string): boolean {
  return version === COMPONENT_REGISTRY_VERSION;
}

export function getRegistrySnapshot(version: string = COMPONENT_REGISTRY_VERSION) {
  if (!isKnownRegistryVersion(version)) return null;
  return {
    registryVersion: COMPONENT_REGISTRY_VERSION,
    components: REGISTRY_COMPONENTS.map((entry) => ({
      componentId: entry.componentId,
      componentVersion: entry.componentVersion,
      format: entry.format,
      label: entry.label,
      description: entry.description,
      paramsVersion: entry.paramsVersion,
      responseVersion: entry.responseVersion,
      answerKeyVersion: entry.answerKeyVersion,
      checkPolicy: entry.checkPolicy,
      supportedCheckModes: [...entry.supportedCheckModes],
      allowedAutoChecks: [...entry.allowedAutoChecks],
      capabilities: { ...entry.capabilities },
    })),
  };
}

export function getComponentEntry(componentId: string): ComponentRegistryEntry | null {
  return BY_ID.get(componentId as LearningComponentId) ?? null;
}

export function getComponentEntryForFormat(format: LearningComponentFormat): ComponentRegistryEntry {
  const entry = REGISTRY_COMPONENTS.find((item) => item.format === format);
  if (!entry) throw new Error(`Компонент формата ${format} не зарегистрирован`);
  return entry;
}

export function listRegistryFormats(): LearningComponentFormat[] {
  return [...LEARNING_COMPONENT_FORMATS];
}

export function listRegistryComponentIds(): LearningComponentId[] {
  return REGISTRY_COMPONENTS.map((entry) => entry.componentId);
}
