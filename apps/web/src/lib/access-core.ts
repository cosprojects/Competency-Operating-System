/** Чистые capabilities без Next.js/БД — покрываются unit-тестами. */
export type Capability =
  | "account:self"
  | "feedback:create"
  | "feedback:read"
  | "feedback:write"
  | "metrics:read"
  | "users:read"
  | "users:manage"
  | "source-review:moderate"
  | "audit:read"
  | "learning:read"
  | "learning:settings"
  | "learning:run"
  | "learning:review"
  | "learning:publish";

export type LearningRole =
  | "viewer"
  | "operator"
  | "methodologist"
  | "publisher"
  | "settings_manager";

const OWNER_CAPABILITIES: Capability[] = [
  "account:self",
  "feedback:create",
  "feedback:read",
  "feedback:write",
  "metrics:read",
  "users:read",
  "users:manage",
  "source-review:moderate",
  "audit:read",
  "learning:read",
  "learning:settings",
  "learning:run",
  "learning:review",
  "learning:publish",
];

const USER_CAPABILITIES: Capability[] = ["account:self", "feedback:create"];

const LEARNING_ROLE_CAPABILITIES: Record<LearningRole, Capability[]> = {
  viewer: ["learning:read"],
  operator: ["learning:read", "learning:run"],
  methodologist: ["learning:read", "learning:review"],
  publisher: ["learning:read", "learning:publish"],
  settings_manager: ["learning:read", "learning:settings"],
};

export function capabilitiesForOwner(isOwner: boolean): Capability[] {
  return isOwner ? [...OWNER_CAPABILITIES] : [...USER_CAPABILITIES];
}

/**
 * Раздельные права DS-09.4: настройка, запуск, ревью и публикация/откат
 * выдаются независимыми capability. Владелец получает полный набор.
 */
export function capabilitiesForRoles(isOwner: boolean, roles: LearningRole[] = []): Capability[] {
  if (isOwner) return [...OWNER_CAPABILITIES];
  const caps = new Set<Capability>([...USER_CAPABILITIES]);
  for (const role of roles) {
    for (const capability of LEARNING_ROLE_CAPABILITIES[role] ?? []) caps.add(capability);
  }
  return [...caps];
}

export function hasCapability(capabilities: Capability[], capability: Capability): boolean {
  return capabilities.includes(capability);
}
