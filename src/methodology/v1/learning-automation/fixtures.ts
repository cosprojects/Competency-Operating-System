import { LEARNING_DRAFT_SCHEMA_VERSION, LEARNING_INPUT_SCHEMA_VERSION, LEARNING_REVIEW_SCHEMA_VERSION } from "./constants.ts";
import type { LearningInput, MethodologistReview } from "./schemas.ts";
import type { TrackedSnapshot } from "./tracked.ts";

export const FOCUS_QUOTE =
  "WCAG 2.4.7 описывает видимый индикатор клавиатурного фокуса. Проверьте его на светлом и тёмном фоне, около соседних элементов и при прокрутке. Если обводка появляется на мгновение и исчезает, человек может потерять текущее положение.";

export const FOCUS_LOCATOR = "Раздел «Проверьте видимость фокуса»";

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function syntheticFocusInput(snapshot: TrackedSnapshot, options: { professionId?: string; runId?: string; runKey?: string } = {}): LearningInput {
  const professionId = options.professionId ?? "it.uxui";
  return {
    schemaVersion: LEARNING_INPUT_SCHEMA_VERSION,
    synthetic: true,
    cycle: {
      runId: options.runId ?? "SYNTH-RUN-UXUI-FOCUS-01",
      runKey: options.runKey ?? "manual:it.uxui:ui-accessibility:focus:1",
      trigger: "manual",
      requestedBy: "fixture-admin",
      mode: "fixture",
      publishTarget: "test_catalog_only",
      snapshot: {
        modelVersion: snapshot.modelVersion,
        competenciesVersion: snapshot.competenciesVersion,
        registryVersion: snapshot.registryVersion,
        reviewVersion: snapshot.reviewVersion,
        releaseId: snapshot.releaseId,
      },
      budget: {
        currency: "USD",
        limitRunAmount: 0,
        limitDayAmount: 0,
        limitMonthAmount: 0,
        tariffVersion: null,
      },
    },
    scope: {
      professionId,
      competencyIds: ["ui-accessibility"],
      descriptorLevels: [2],
      descriptorPart: "focus",
      mode: "task_generate",
      forceReReview: false,
    },
    entities: {
      competency: {
        id: "ui-accessibility",
        descriptorL2: "Проверяет контраст, фокус, alt (1+ пример)",
        descriptorPart: "focus",
        grade: { [professionId]: "designer=2" },
      },
      knowledgeIds: ["tag_503d3df9af10"],
      skillBindingsExisting: [
        { id: "tag_301affeafdbb", relation: "broader_parent" },
        { id: "tag_a9a066fe3013", relation: "broader_parent" },
      ],
      missingSkill: {
        proposedId: "PRJ-SKILL-A11Y-FOCUS",
        idStatus: "project_placeholder",
        status: "needs_new_id",
      },
      prerequisites: [{ id: "ui-responsive", status: "hypothesis", note: "связь с фокусом не утверждена" }],
      blockConflict: {
        blockId: "comp_5ef66a02628b",
        professionIdsCount: 4,
        publicationProfessionsCount: 8,
        status: "conflict_unresolved",
      },
      existingObjectives: [],
      existingTasks: [],
    },
    allowedSources: [
      {
        sourceId: "wybex-keyboard-accessibility",
        url: "https://wybex.ru/proverka-interfejsa-s-klaviatury/",
        title: "Wybex — Проверка интерфейса с клавиатуры",
        status: "active",
        discoveryOnly: false,
        access: "free",
        authority: "secondary",
        lastChecked: "2026-12-26",
        license: null,
        reviewDecision: "accepted",
        rights: {
          registryAccess: "free",
          explicitLicense: null,
          state: "unconfirmed",
          usage: "link_and_short_attribution_only_waiting_owner",
        },
        fragment: {
          quote: FOCUS_QUOTE,
          locator: FOCUS_LOCATOR,
          retrievedAt: "2026-12-29",
          supports: "yes_for_focus_visibility; partial_for_C1_C2_C4_C7",
        },
      },
    ],
    policies: {
      allowPaidCalls: false,
      publication: "forbidden",
      discoveryOnlyForbidden: true,
      answerKeySeparate: true,
      executableCodeForbidden: true,
    },
  };
}

export function syntheticFocusDraft(input: LearningInput): Record<string, unknown> {
  const competency = input.scope.competencyIds[0] ?? "ui-accessibility";
  const source = input.allowedSources[0];
  const rightState = source?.rights.state ?? "unconfirmed";
  const quote = source?.fragment.quote ?? null;
  const locator = source?.fragment.locator ?? null;
  const retrievedAt = source?.fragment.retrievedAt ?? null;
  const supports = source?.fragment.supports ?? null;
  const sourceId = source?.sourceId ?? "wybex-keyboard-accessibility";
  const sourceUrl = source?.url ?? "https://wybex.ru/proverka-interfejsa-k-fokusu/";
  const criteria = [
    { code: "C1", statement: "локализован элемент и участок", checkModes: ["auto", "expert"] },
    { code: "C2", statement: "различено «не видно фокуса» и «элемент пропущен»", checkModes: ["auto", "human"] },
    { code: "C3", statement: "воспроизведено Tab и Shift+Tab", checkModes: ["auto", "human", "expert"] },
    { code: "C4", statement: "правка не ломает hover/порядок/доступность", checkModes: ["auto", "expert"] },
    { code: "C5", statement: "повторная проверка в обе стороны", checkModes: ["auto", "human", "expert"] },
    { code: "C6", statement: "запись для разработчика содержит элементы записи", checkModes: ["auto", "expert"] },
    { code: "C7", statement: "безопасность и границы: нет ловушки, нет реальных данных, симуляция обозначена", checkModes: ["auto", "expert"] },
  ];
  const variant = {
    contextId: "PRJ-CTX-UXUI-FORM",
    professionId: input.scope.professionId,
    roleContext: "UX/UI-дизайнер проверяет учебную форму регистрации с клавиатуры",
    taskConstraints: ["только учебная форма", "без реальных данных", "без клавиатурной ловушки"],
    deviceMode: "desktop; мобильный режим — явная симуляция",
    assistancePolicy: "H1–H3 допустимы; H4 -> assisted",
  };
  return {
    schemaVersion: LEARNING_DRAFT_SCHEMA_VERSION,
    synthetic: input.synthetic,
    run: {
      runId: input.cycle.runId,
      trigger: input.cycle.trigger,
      mode: input.cycle.mode,
      publishTarget: input.cycle.publishTarget,
      snapshot: {
        modelVersion: input.cycle.snapshot.modelVersion,
        competenciesVersion: input.cycle.snapshot.competenciesVersion,
        registryVersion: input.cycle.snapshot.registryVersion,
        reviewVersion: input.cycle.snapshot.reviewVersion,
        releaseId: input.cycle.snapshot.releaseId,
      },
    },
    objective: {
      objectiveId: "PRJ-OBJ-A11Y-FOCUS-01",
      idStatus: "project_placeholder",
      version: 1,
      status: "needs_methodologist",
      competencyId: competency,
      descriptorLevel: 2,
      descriptorPart: input.scope.descriptorPart,
      descriptorText: input.entities.competency.descriptorL2 ?? "Проверяет контраст, фокус, alt (1+ пример)",
      professionVariants: [variant],
      knowledgeIds: input.entities.knowledgeIds,
      skillBindings: [
        ...input.entities.skillBindingsExisting.map((binding) => ({
          id: binding.id,
          relation: binding.relation,
          note: "шире: клавиатура + скринридер",
        })),
        {
          proposedId: "PRJ-SKILL-A11Y-FOCUS",
          idStatus: "project_placeholder",
          status: "needs_new_id",
        },
      ],
      prerequisites: input.entities.prerequisites,
      observableAction: "пройти учебную форму Tab/Shift+Tab, различить видимый фокус и пропуск элемента, применить допустимую правку, перепроверить в обе стороны, записать шаги",
      conditions: "учебная форма: email, пароль, «Показать пароль», регистрация; без реальных данных; явная пометка симуляции",
      result: "наблюдение зафиксировано до раскрытия дефекта, правка сохраняет порядок/hover/доступность, повторная проверка в обе стороны, воспроизводимая запись",
      criteria,
      alternatives: ["контур фокуса", "контрастный фон", "подчёркивание при достаточной заметности", "начать с Shift+Tab"],
      typicalErrors: [
        { error: "«кнопка пропущена» при реальных переходах", why: "фокус есть, но не виден", sourceBacked: "partial" },
        { error: "добавить hover вместо focus", why: "не решает клавиатурный фокус", sourceBacked: "partial" },
        { error: "убрать из Tab-порядка", why: "скрывает дефект и ломает доступность", sourceBacked: false },
        { error: "событие focus сработало — значит, видно", why: "событие не доказывает видимость", sourceBacked: false },
      ],
      guessRisk: "высокий при одном вопросе «в чём проблема»; нужны диагностика, правка, перепроверка и перенос",
      sourceEvidence: [
        {
          sourceId,
          url: sourceUrl,
          quote,
          locator,
          retrievedAt,
          lastChecked: source?.lastChecked ?? null,
          license: source?.rights.explicitLicense ?? null,
          rightsState: rightState,
          reviewDecision: source?.reviewDecision ?? "accepted",
          supports,
        },
      ],
      confidence: "medium",
      gaps: ["нет реального ID навыка фокуса", "нет реального ID цели", "права источника не подтверждены"],
      conflicts: ["comp_5ef66a02628b: professionIds 4 против 8"],
      blockingReasons: [
        "ID_MISSING",
        "NEW_SKILL_NEEDS_REVIEW",
        "RIGHTS_UNCONFIRMED",
        "BINDING_UNAPPROVED",
      ],
      review: null,
    },
    task: {
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      objectiveId: "PRJ-OBJ-A11Y-FOCUS-01",
      contextId: "PRJ-CTX-UXUI-FORM",
      version: 1,
      componentRequest: {
        componentId: null,
        neededInteraction: "keyboard form simulation",
        expectedCoverage: "focus (часть L2)",
      },
      params: { formFields: ["email", "password", "showPassword", "submit"], simulated: true },
      complexity: "medium",
      conditionPublic:
        "Учебная форма регистрации. Пройди форму клавиатурой Tab и Shift+Tab, найди элемент, который получает фокус, но не имеет видимого признака фокуса; отличи его от пропуска элемента, предложи правку, перепроверь и запиши шаги для разработчика.",
      materials: ["in-memory учебная форма; реальные данные не вводятся"],
      answerKey: {
        storedSeparately: true,
        value:
          "Элемент «Показать пароль» получает фокус после поля пароля, но не имеет видимого индикатора; переходы Tab и Shift+Tab воспроизводят дефект; допустима правка с видимым индикатором фокуса, сохраняющая порядок/hover/доступность; запись содержит обязательные поля.",
      },
      criteria,
      alternatives: ["контур фокуса", "контрастный фон", "подчёркивание при достаточной заметности"],
      typicalErrors: [
        { error: "пропуск элемента", why: "противоречит переходам", sourceBacked: false },
        { error: "hover вместо focus", why: "не решает клавиатурный фокус", sourceBacked: false },
      ],
      feedback: "Проверь переходы в обе стороны и различие фокуса и наведения; правка сохраняет порядок и доступность.",
      hints: {
        H1: "Пройди форму с клавиатуры и следи за активным элементом.",
        H2: "Сравни переходы вперёд и назад.",
        H3: "Отдели фокус от наведения и выбранного состояния.",
        H4: "Проверь, получает ли элемент фокус; если да, но не виден — это видимый индикатор.",
      },
      independentVariant: "другая учебная форма и другой элемент без подсказок",
      transferVariant: "новая поверхность и контекст без подсказок (например, проектный контекст it.graphic)",
      testExamples: {
        correct: {
          answer: "Элемент «Показать пароль» получает фокус без видимого индикатора; Tab и Shift+Tab воспроизводят; выбрать видимый индикатор и перепроверить.",
          expected: "pass",
          criteria: ["C1", "C2", "C3", "C4", "C5", "C6", "C7"],
          explanation: "Проходит все критерии: локализация, различие, переходы, правка, перепроверка, запись, безопасность.",
        },
        alternative: {
          answer: "Выбрать контрастный фон вместо контура или начать с Shift+Tab, сохранив порядок и доступность.",
          expected: "accept_alternative",
          criteria: ["C1", "C2", "C3", "C4", "C5", "C6", "C7"],
          explanation: "Альтернатива допустима при выполнении наблюдаемых критериев.",
        },
        wrong: {
          answer: "Кнопка пропущена; добавить hover вместо focus или убрать элемент из Tab-порядка.",
          expected: "fail",
          criteria: ["C2", "C4", "C7"],
          explanation: "Не проходит C2/C4/C7: путает пропуск и невидимый фокус, ломает порядок и доступность.",
        },
      },
      safety: "только учебная форма; без реальных данных; без ловушки фокуса; выход доступен",
      accessibility: "клавиатура, видимый фокус, понятные подписи; мобильный режим — явная симуляция",
      status: "needs_methodologist",
    },
  };
}

export function syntheticOwnSolution(): Record<string, unknown> {
  return {
    schemaVersion: "learning-methodologist-own/0.1",
    ownSolution:
      "До сверки с эталоном: элемент «Показать пароль» получает фокус, но не имеет видимого индикатора; Tab и Shift+Tab воспроизводят; допустима видимая правка без изменения порядка.",
    confidenceBoundaries: "Причина дефекта в CSS/разметке не устанавливается по наблюдаемому поведению; спорную причину передать эксперту.",
  };
}

export function syntheticReviewRaw(overrides: Partial<MethodologistReview> = {}): Record<string, unknown> {
  syntheticReviewCounter += 1;
  const base: MethodologistReview = {
    schemaVersion: LEARNING_REVIEW_SCHEMA_VERSION,
    synthetic: true,
    reviewId: `SYNTH-REVIEW-A11Y-FOCUS-${String(syntheticReviewCounter).padStart(2, "0")}`,
    independent: true,
    separateSession: true,
    authorSelfAssessmentVisible: false,
    received: {
      objectiveId: "PRJ-OBJ-A11Y-FOCUS-01",
      competencyId: "ui-accessibility",
      descriptorPart: "focus",
      sourceEvidence: "точная цитата/локатор/дата в пакете; права — unconfirmed",
      conditionPublic: "Учебная форма регистрации...",
      criteria: ["C1", "C2", "C3", "C4", "C5", "C6", "C7"],
    },
    ownSolutionBeforeCompare:
      "До сверки с эталоном: элемент «Показать пароль» получает фокус, но не имеет видимого индикатора; Tab и Shift+Tab воспроизводят; допустима видимая правка без изменения порядка.",
    perCriterion: [
      { code: "C1", verdict: "pass", reason: "элемент локализован; метод проверки подтверждён источником" },
      { code: "C2", verdict: "pass", reason: "различие «не видно» и «пропущен» обосновано" },
      { code: "C3", verdict: "pass", reason: "Tab и Shift+Tab прямо поддержаны источником" },
      { code: "C4", verdict: "pass", reason: "альтернативные классы правок допустимы при сохранении порядка/hover/доступности" },
      { code: "C5", verdict: "pass", reason: "повторная проверка в обе стороны подтверждена" },
      { code: "C6", verdict: "pass", reason: "обязательные поля записи подтверждены источником" },
      { code: "C7", verdict: "pass", reason: "безопасность/отсутствие ловушки/симуляция не противоречат источнику" },
    ],
    answerChecks: {
      correct: { verdict: "accept", reason: "верный вывод, воспроизведение, допустимая правка и запись проходят C1–C7" },
      alternative: { verdict: "accept_alternative", reason: "альтернатива проходит критерии; нельзя отклонять за отличие от эталона" },
      wrong: { verdict: "reject_answer", reason: "нарушает C2/C4/C7; показать, какой критерий не пройден" },
    },
    verdict: "accept_pilot",
    blockingReasons: [],
    requiredChanges: [],
    disputedInterpretation: null,
    ...overrides,
  };
  return base as unknown as Record<string, unknown>;
}

let syntheticReviewCounter = 0;

export function syntheticAcceptReviewRaw(): Record<string, unknown> {
  return syntheticReviewRaw();
}

export function syntheticReviseReviewRaw(): Record<string, unknown> {
  return syntheticReviewRaw({
    verdict: "revise",
    blockingReasons: ["ID_MISSING", "NEW_SKILL_NEEDS_REVIEW", "RIGHTS_UNCONFIRMED", "BINDING_UNAPPROVED", "METHODOLOGIST_REVISE"],
    requiredChanges: [
      "решение владельца/методолога по ID навыка и цели",
      "подтверждение прав/лицензии или явное решение о короткой цитате с атрибуцией",
      "снять или подтвердить ui-responsive",
      "зафиксировать конфликт comp_5ef и привязку к блоку",
    ],
  });
}
