import {
  COMPONENT_REGISTRY_VERSION,
  LEARNING_COMPONENT_IDS,
  PARAMS_VERSIONS,
  RESPONSE_VERSIONS,
  type LearningComponentFormat,
} from "./constants.ts";
import { getComponentEntryForFormat } from "./registry.ts";
import type { LearningTaskDefinition } from "./types.ts";

const UXUI_CONTEXT = {
  professionId: "it.uxui",
  professionLabel: "UX/UI-дизайнер",
  contextId: "PRJ-CTX-UXUI-FORM",
  roleContext: "UX/UI-дизайнер проверяет учебную форму регистрации с клавиатуры",
} as const;

const GRAPHIC_CONTEXT = {
  professionId: "it.graphic",
  professionLabel: "Графический дизайнер",
  contextId: "PRJ-CTX-GRAPHIC-PORTFOLIO",
  roleContext: "Графический дизайнер проверяет интерактивный прототип портфолио",
} as const;

const COMMON = {
  registryVersion: COMPONENT_REGISTRY_VERSION,
  componentVersion: 1,
  taskVersion: 1,
  safety: "Синтетический пример без реальных данных; HTML и исполняемый код запрещены.",
  accessibility:
    "Управление с клавиатуры, видимый фокус, понятные подписи; на телефоне доступны крупные кнопки и поля.",
} as const;

const quizUxui: LearningTaskDefinition = {
  ...COMMON,
  taskId: "SYNTH-QUIZ-UXUI-01",
  format: "quiz",
  componentId: "learning-quiz",
  responseVersion: RESPONSE_VERSIONS.quiz,
  context: UXUI_CONTEXT,
  conditionPublic:
    "Дан текстовый протокол учебной формы регистрации: Email, пароль, «Показать пароль», «Зарегистрироваться». По протоколу определи элемент, который получает фокус после поля пароля, но не показывает видимый индикатор. Интерактивная симуляция формы в этой среде не требуется.",
  materials: [
    "Протокол фокуса: Email — получает фокус, видна рамка; пароль — получает фокус, видна рамка; «Показать пароль» — получает фокус после пароля, видимый индикатор не задан; «Зарегистрироваться» — получает фокус, видна рамка.",
  ],
  hints: [
    "Сопоставь элементы протокола с описанием видимого индикатора.",
    "Найди элемент, у которого индикатор не задан.",
    "Отдели фокус от наведения и выбранного состояния.",
    "Проверь, виден ли индикатор у каждого элемента под фокусом.",
  ],
  feedback: "Проверь переходы в обе стороны и видимость индикатора у каждого элемента.",
  criteria: [
    {
      code: "C1",
      statement: "Выбран элемент с невидимым индикатором фокуса",
      checkModes: ["auto"],
      autoCheck: "selection_matches_key",
    },
  ],
  params: {
    paramsVersion: PARAMS_VERSIONS.quiz,
    question: "Какой элемент формы получает фокус, но не имеет видимого индикатора?",
    selectionMode: "single",
    options: [
      { id: "opt-email", label: "Поле Email" },
      { id: "opt-password", label: "Поле пароля" },
      { id: "opt-toggle", label: "Кнопка «Показать пароль»" },
      { id: "opt-submit", label: "Кнопка «Зарегистрироваться»" },
    ],
  },
  answerKey: {
    answerKeyVersion: "ds09.5-quiz-answer/1",
    correctOptionIds: ["opt-toggle"],
    rationale:
      "Кнопка «Показать пароль» получает фокус после поля пароля, но индикатор фокуса не отрисован.",
  },
};

const quizGraphic: LearningTaskDefinition = {
  ...COMMON,
  taskId: "SYNTH-QUIZ-GRAPHIC-01",
  format: "quiz",
  componentId: "learning-quiz",
  responseVersion: RESPONSE_VERSIONS.quiz,
  context: GRAPHIC_CONTEXT,
  conditionPublic:
    "Интерактивный прототип портфолио открыт в тестовом стенде. Проверь подписи на светлом фоне и определи, какая подпись не проходит порог 4,5:1 для обычного текста.",
  materials: ["Палитра прототипа: #132238, #DF9696, #E2E8F0 на белом фоне."],
  hints: [
    "Сравни цвет подписи с цветом фона.",
    "Порог для обычного текста — 4,5:1.",
    "Крупный заголовок и тонкая рамка не равны обычной подписи.",
    "Проверь отношение контраста, а не только оттенок.",
  ],
  feedback: "Сравни контраст подписей с порогом 4,5:1.",
  criteria: [
    {
      code: "C1",
      statement: "Выбрана подпись, не проходящая порог контраста",
      checkModes: ["auto"],
      autoCheck: "selection_matches_key",
    },
  ],
  params: {
    paramsVersion: PARAMS_VERSIONS.quiz,
    question: "Какая подпись на белом фоне не проходит порог 4,5:1?",
    selectionMode: "single",
    options: [
      { id: "g-opt-title", label: "Заголовок #132238 на белом" },
      { id: "g-opt-caption", label: "Подпись «Смотреть работы» #DF9696 на белом" },
      { id: "g-opt-border", label: "Рамка карточки #E2E8F0 на белом" },
    ],
  },
  answerKey: {
    answerKeyVersion: "ds09.5-quiz-answer/1",
    correctOptionIds: ["g-opt-caption"],
    rationale: "Цвет #DF9696 на белом даёт контраст 2,35:1, это ниже порога 4,5:1 для обычного текста.",
  },
};

const comparisonUxui: LearningTaskDefinition = {
  ...COMMON,
  taskId: "SYNTH-COMPARISON-UXUI-01",
  format: "comparison",
  componentId: "learning-comparison",
  responseVersion: RESPONSE_VERSIONS.comparison,
  context: UXUI_CONTEXT,
  conditionPublic:
    "Сравни три варианта индикатора фокуса для учебной формы и выбери вариант, который выполняет ограничения из таблицы.",
  materials: ["Учебная форма регистрации; ограничения: видимость, сохранение раскладки, отличие от hover."],
  hints: [
    "Начни с критерия видимости на разных фонах.",
    "Смена цвета только у текста не видна на кнопке без текста.",
    "Проверь, не мешает ли индикатор раскладке.",
    "Сопоставь каждый вариант со всеми тремя критериями.",
  ],
  feedback: "Сопоставь каждый вариант со всеми критериями и проверь ограничения.",
  criteria: [
    {
      code: "C1",
      statement: "Выбран вариант, удовлетворяющий всем ограничениям",
      checkModes: ["auto"],
      autoCheck: "selection_matches_key",
    },
  ],
  params: {
    paramsVersion: PARAMS_VERSIONS.comparison,
    prompt: "Какой индикатор фокуса подходит для формы регистрации?",
    options: [
      { id: "c-outline", label: "Контурная обводка", summary: "Видимая рамка вокруг активного элемента." },
      { id: "c-background", label: "Контрастный фон", summary: "Фон элемента меняется на контрастный." },
      { id: "c-text", label: "Только цвет текста", summary: "Меняется цвет подписи без рамки и фона." },
    ],
    criteria: [
      {
        id: "k-visible",
        label: "Заметен на светлом и тёмном фоне",
        optionValues: {
          "c-outline": "Да, при контрастном цвете и толщине",
          "c-background": "Да, если контраст с окружением достаточен",
          "c-text": "Нет, у кнопки может не быть текста",
        },
      },
      {
        id: "k-layout",
        label: "Не сдвигает соседние элементы",
        optionValues: {
          "c-outline": "Да",
          "c-background": "Да",
          "c-text": "Да",
        },
      },
      {
        id: "k-hover",
        label: "Отличим от наведения",
        optionValues: {
          "c-outline": "Да",
          "c-background": "Да",
          "c-text": "Нет, совпадает с hover",
        },
      },
    ],
  },
  answerKey: {
    answerKeyVersion: "ds09.5-comparison-answer/1",
    preferredOptionId: "c-outline",
    acceptedOptionIds: ["c-outline", "c-background"],
    rationale: "Контурная обводка и контрастный фон проходят ограничения; цвет текста не показывает фокус.",
  },
};

const comparisonGraphic: LearningTaskDefinition = {
  ...COMMON,
  taskId: "SYNTH-COMPARISON-GRAPHIC-01",
  format: "comparison",
  componentId: "learning-comparison",
  responseVersion: RESPONSE_VERSIONS.comparison,
  context: GRAPHIC_CONTEXT,
  conditionPublic:
    "Сравни три варианта сетки страницы кейса в портфолио и выбери вариант для быстрого чтения на телефоне.",
  materials: ["Страница кейса: обложка, задача, результат, подписи к изображениям."],
  hints: [
    "Начни с читаемости на узком экране.",
    "Проверь, держит ли сетка порядок блоков.",
    "Свободная раскладка ломает ритм подписей.",
    "Сопоставь варианты с критериями таблицы.",
  ],
  feedback: "Сопоставь варианты с критериями и проверь узкий экран.",
  criteria: [
    {
      code: "C1",
      statement: "Выбран вариант, удовлетворяющий критериям страницы кейса",
      checkModes: ["auto"],
      autoCheck: "selection_matches_key",
    },
  ],
  params: {
    paramsVersion: PARAMS_VERSIONS.comparison,
    prompt: "Какая сетка подходит для страницы кейса в портфолио?",
    options: [
      { id: "g-grid", label: "Модульная сетка", summary: "Колонки и предсказуемые отступы." },
      { id: "g-single", label: "Одна колонка", summary: "Один поток блоков на всю ширину." },
      { id: "g-free", label: "Свободная раскладка", summary: "Блоки стоят вручную без общей сетки." },
    ],
    criteria: [
      {
        id: "g-read",
        label: "Читаемость на телефоне",
        optionValues: {
          "g-grid": "Да",
          "g-single": "Да",
          "g-free": "Нет, подписи и блоки смещаются",
        },
      },
      {
        id: "g-order",
        label: "Порядок блоков предсказуем",
        optionValues: {
          "g-grid": "Да",
          "g-single": "Да",
          "g-free": "Нет",
        },
      },
      {
        id: "g-contrast",
        label: "Подписи можно проверить по сетке",
        optionValues: {
          "g-grid": "Да",
          "g-single": "Да",
          "g-free": "Нет",
        },
      },
    ],
  },
  answerKey: {
    answerKeyVersion: "ds09.5-comparison-answer/1",
    preferredOptionId: "g-grid",
    acceptedOptionIds: ["g-grid", "g-single"],
    rationale: "Модульная сетка и одна колонка дают читаемый порядок; свободная раскладка ломает подписи.",
  },
};

const errorFindingUxui: LearningTaskDefinition = {
  ...COMMON,
  taskId: "SYNTH-ERROR-UXUI-01",
  format: "error_finding",
  componentId: "learning-error-finding",
  responseVersion: RESPONSE_VERSIONS.error_finding,
  context: UXUI_CONTEXT,
  conditionPublic:
    "В учебной форме проверены переходы клавиатуры. Найди элемент с дефектом фокуса и выбери исправление.",
  materials: ["Протокол проверки формы: Email, пароль, «Показать пароль», «Зарегистрироваться»."],
  hints: [
    "Сравни описание каждого элемента с видимым индикатором.",
    "Фокус может быть у элемента, но не виден.",
    "Правка должна сохранять порядок и доступность.",
    "Проверь, не подменяет ли исправление focus на hover.",
  ],
  feedback: "Проверь видимость индикатора и сохранность порядка после правки.",
  criteria: [
    {
      code: "C1",
      statement: "Найден элемент с дефектом фокуса",
      checkModes: ["auto"],
      autoCheck: "error_items_match",
    },
    {
      code: "C2",
      statement: "Выбрано исправление, сохраняющее доступность",
      checkModes: ["auto"],
      autoCheck: "fix_matches",
    },
  ],
  params: {
    paramsVersion: PARAMS_VERSIONS.error_finding,
    prompt: "Отметь элемент с дефектом и выбери исправление.",
    artifactTitle: "Учебная форма регистрации: переходы клавиатуры",
    items: [
      { id: "e-email", label: "Поле Email", detail: "Фокус видим: рамка 2px" },
      { id: "e-password", label: "Поле пароля", detail: "Фокус видим: подчёркивание" },
      { id: "e-toggle", label: "Кнопка «Показать пароль»", detail: "Фокус получает, обводки нет" },
      { id: "e-submit", label: "Кнопка «Зарегистрироваться»", detail: "Фокус видим: контур" },
    ],
    allowMultipleErrors: false,
    fixes: [
      { id: "f-focus", label: "Добавить видимый индикатор focus" },
      { id: "f-hover", label: "Заменить focus на hover" },
      { id: "f-remove", label: "Убрать элемент из Tab-порядка" },
    ],
  },
  answerKey: {
    answerKeyVersion: "ds09.5-error-finding-answer/1",
    correctErrorItemIds: ["e-toggle"],
    correctFixId: "f-focus",
    rationale: "Элемент получает фокус без видимого индикатора; нужен видимый focus, порядок и hover сохраняются.",
  },
};

const errorFindingGraphic: LearningTaskDefinition = {
  ...COMMON,
  taskId: "SYNTH-ERROR-GRAPHIC-01",
  format: "error_finding",
  componentId: "learning-error-finding",
  responseVersion: RESPONSE_VERSIONS.error_finding,
  context: GRAPHIC_CONTEXT,
  conditionPublic:
    "В прототипе портфолио проверены контрасты. Найди блок с нарушением порога 4,5:1 и выбери исправление.",
  materials: ["Протокол проверки: навигация, подпись кнопки, заголовок."],
  hints: [
    "Сравни каждый контраст с порогом 4,5:1.",
    "Рамка и заголовок не равны обычной подписи.",
    "Исправление должно сохранять читаемость без скрытия текста.",
    "Больший размер без условия не меняет порог.",
  ],
  feedback: "Сравни контраст с порогом и проверь, не скрывает ли правка подпись.",
  criteria: [
    {
      code: "C1",
      statement: "Найден блок с нарушением контраста",
      checkModes: ["auto"],
      autoCheck: "error_items_match",
    },
    {
      code: "C2",
      statement: "Выбрано исправление, сохраняющее подпись",
      checkModes: ["auto"],
      autoCheck: "fix_matches",
    },
  ],
  params: {
    paramsVersion: PARAMS_VERSIONS.error_finding,
    prompt: "Отметь блок с дефектом и выбери исправление.",
    artifactTitle: "Прототип портфолио: проверка контраста",
    items: [
      { id: "g-nav", label: "Навигация", detail: "Контраст 7,44:1" },
      { id: "g-caption", label: "Подпись кнопки «Смотреть работы»", detail: "Цвет #DF9696 на белом, 2,35:1" },
      { id: "g-title", label: "Заголовок кейса", detail: "Контраст 12,1:1" },
    ],
    allowMultipleErrors: false,
    fixes: [
      { id: "g-fix-color", label: "Заменить цвет подписи на #A32323" },
      { id: "g-fix-hide", label: "Скрыть подпись кнопки" },
      { id: "g-fix-size", label: "Увеличить размер до крупного без условия" },
    ],
  },
  answerKey: {
    answerKeyVersion: "ds09.5-error-finding-answer/1",
    correctErrorItemIds: ["g-caption"],
    correctFixId: "g-fix-color",
    rationale: "Подпись #DF9696 на белом даёт 2,35:1; цвет #A32323 на белом проходит порог и сохраняет текст.",
  },
};

const sequenceUxui: LearningTaskDefinition = {
  ...COMMON,
  taskId: "SYNTH-SEQUENCE-UXUI-01",
  format: "sequence",
  componentId: "learning-sequence",
  responseVersion: RESPONSE_VERSIONS.sequence,
  context: UXUI_CONTEXT,
  conditionPublic:
    "Расставь шаги проверки видимого фокуса учебной формы по порядку. Порядок меняется кнопками «Поднять» и «Опустить».",
  materials: ["Чек-лист: Tab, Shift+Tab, видимый индикатор, правка, перепроверка."],
  hints: [
    "Сначала пройди форму вперёд, затем назад.",
    "Правка идёт после наблюдения.",
    "Перепроверка завершает цикл.",
    "Начать можно с Tab или Shift+Tab, если оба прохода есть.",
  ],
  feedback: "Проверь последовательность: наблюдение, правка, повторная проверка.",
  criteria: [
    {
      code: "C1",
      statement: "Шаги проверки стоят в допустимом порядке",
      checkModes: ["auto"],
      autoCheck: "order_matches_key",
    },
  ],
  params: {
    paramsVersion: PARAMS_VERSIONS.sequence,
    prompt: "Собери порядок проверки фокуса формы.",
    items: [
      { id: "s-verify", label: "Перепроверить правку в обе стороны" },
      { id: "s-tab", label: "Пройти форму клавиатурой Tab" },
      { id: "s-fix", label: "Внести видимый индикатор фокуса" },
      { id: "s-back", label: "Пройти форму Shift+Tab" },
    ],
  },
  answerKey: {
    answerKeyVersion: "ds09.5-sequence-answer/1",
    correctOrder: ["s-tab", "s-back", "s-fix", "s-verify"],
    acceptedOrders: [["s-back", "s-tab", "s-fix", "s-verify"]],
    rationale: "Сначала два прохода клавиатурой, затем правка и повторная проверка в обе стороны.",
  },
};

const sequenceGraphic: LearningTaskDefinition = {
  ...COMMON,
  taskId: "SYNTH-SEQUENCE-GRAPHIC-01",
  format: "sequence",
  componentId: "learning-sequence",
  responseVersion: RESPONSE_VERSIONS.sequence,
  context: GRAPHIC_CONTEXT,
  conditionPublic:
    "Расставь шаги проверки контраста подписи в прототипе портфолио по порядку кнопками «Поднять» и «Опустить».",
  materials: ["Палитра: #DF9696, #A32323, белый фон; порог 4,5:1."],
  hints: [
    "Сначала замерь цвета текста и фона.",
    "Контраст считают после замера.",
    "Сравнение с порогом идёт до замены цвета.",
    "Новую пару перепроверяют после правки.",
  ],
  feedback: "Проверь порядок: замер, расчёт, сравнение с порогом, правка.",
  criteria: [
    {
      code: "C1",
      statement: "Шаги проверки контраста стоят в допустимом порядке",
      checkModes: ["auto"],
      autoCheck: "order_matches_key",
    },
  ],
  params: {
    paramsVersion: PARAMS_VERSIONS.sequence,
    prompt: "Собери порядок проверки контраста.",
    items: [
      { id: "g-ratio", label: "Посчитать контраст пары цветов" },
      { id: "g-pick", label: "Заменить пару и перепроверить" },
      { id: "g-measure", label: "Замерить цвета текста и фона" },
      { id: "g-check", label: "Сравнить значение с порогом 4,5:1" },
    ],
  },
  answerKey: {
    answerKeyVersion: "ds09.5-sequence-answer/1",
    correctOrder: ["g-measure", "g-ratio", "g-check", "g-pick"],
    rationale: "Замер цветов предшествует расчёту, затем идёт порог и замена пары с перепроверкой.",
  },
};

const openUxui: LearningTaskDefinition = {
  ...COMMON,
  taskId: "SYNTH-OPEN-UXUI-01",
  format: "open_solution",
  componentId: "learning-open-solution",
  responseVersion: RESPONSE_VERSIONS.open_solution,
  context: UXUI_CONTEXT,
  conditionPublic:
    "Опиши структуру экрана проверки доступности формы: какие состояния и переходы нужны, чтобы человек нашёл ошибку фокуса и вернулся к форме. Ответ проверит эксперт по рубрике.",
  materials: ["Учебная форма регистрации; рубрика эксперта видна ниже."],
  hints: [
    "Назови состояние до проверки, во время проверки и после правки.",
    "Опиши, как человек возвращается к форме.",
    "Покажи, где виден результат проверки.",
    "Обоснуй порядок состояний задачей человека.",
  ],
  feedback: "Сверь ответ с рубрикой: состояния, переходы и обоснование.",
  criteria: [
    {
      code: "C0",
      statement: "Ответ соответствует заданному объёму",
      checkModes: ["auto", "expert"],
      autoCheck: "response_within_limits",
    },
    {
      code: "C1",
      statement: "Названы состояния экрана и достижимые переходы",
      checkModes: ["expert"],
    },
    {
      code: "C2",
      statement: "Структура и обоснование понятны эксперту",
      checkModes: ["expert"],
    },
  ],
  params: {
    paramsVersion: PARAMS_VERSIONS.open_solution,
    prompt: "Опиши структуру экрана и переходы между состояниями.",
    responseKind: "long",
    minLength: 40,
    maxLength: 2000,
    rubric: [
      { code: "R1", statement: "Названы ключевые состояния экрана", guidance: "Проверь наличие состояния до проверки, результата и возврата." },
      { code: "R2", statement: "Показаны переходы между состояниями", guidance: "Проверь достижимость перехода из каждого названного состояния." },
      { code: "R3", statement: "Обоснован выбор структуры", guidance: "Проверь связь структуры с задачей человека." },
    ],
  },
  answerKey: {
    answerKeyVersion: "ds09.5-open-solution-answer/1",
    referenceSolution:
      "Экран проверки содержит три состояния: исходная форма, протокол наблюдений и результат правки. Из формы человек переходит к протоколу, из протокола возвращается к форме или к результату правки; из результата доступен возврат к протоколу.",
    confidenceBoundaries:
      "Один и тот же результат можно описать разными структурами; эксперт оценивает достижимость переходов и ясность обоснования, а не совпадение с формулировкой.",
    expertInstructions:
      "Сверь ответ с рубрикой R1–R3. Спорную трактовку структуры передай человеку, а не отклоняй автоматически.",
  },
};

const openGraphic: LearningTaskDefinition = {
  ...COMMON,
  taskId: "SYNTH-OPEN-GRAPHIC-01",
  format: "open_solution",
  componentId: "learning-open-solution",
  responseVersion: RESPONSE_VERSIONS.open_solution,
  context: GRAPHIC_CONTEXT,
  conditionPublic:
    "Предложи структуру страницы кейса в портфолио и обоснуй порядок блоков для быстрого чтения. Ответ проверит эксперт по рубрике.",
  materials: ["Страница кейса: обложка, задача, результат, подписи к изображениям."],
  hints: [
    "Начни с первого блока, который видит читатель.",
    "Покажи, где заканчивается чтение и что дальше.",
    "Объясни порядок через задачу читателя.",
    "Проверь, что каждый блок поддерживает историю кейса.",
  ],
  feedback: "Сверь ответ с рубрикой: порядок блоков, читаемость и обоснование.",
  criteria: [
    {
      code: "C0",
      statement: "Ответ соответствует заданному объёму",
      checkModes: ["auto", "expert"],
      autoCheck: "response_within_limits",
    },
    {
      code: "C1",
      statement: "Порядок блоков выстроен для быстрого чтения",
      checkModes: ["expert"],
    },
    {
      code: "C2",
      statement: "Обоснование порядка понятно эксперту",
      checkModes: ["expert"],
    },
  ],
  params: {
    paramsVersion: PARAMS_VERSIONS.open_solution,
    prompt: "Опиши структуру страницы кейса и порядок блоков.",
    responseKind: "long",
    minLength: 40,
    maxLength: 2000,
    rubric: [
      { code: "R1", statement: "Порядок блоков поддерживает чтение кейса", guidance: "Проверь переход от задачи к результату и выводу." },
      { code: "R2", statement: "Подписи и акценты помогают читателю", guidance: "Проверь, что подписи объясняют изображения и результат." },
      { code: "R3", statement: "Обоснование связано с задачей читателя", guidance: "Проверь, объяснён ли выбор порядка." },
    ],
  },
  answerKey: {
    answerKeyVersion: "ds09.5-open-solution-answer/1",
    referenceSolution:
      "Страница начинается с обложки и одной строки о задаче, затем идёт результат с подписью, после него — разбор решения и ограничений. Переходы между блоками подписаны, в конце есть возврат к списку кейсов.",
    confidenceBoundaries:
      "Порядок блоков зависит от типа кейса; эксперт оценивает читаемость и обоснование, а не единственную схему.",
    expertInstructions:
      "Сверь ответ с рубрикой R1–R3. Спорную трактовку порядка передай человеку, а не отклоняй автоматически.",
  },
};

export const SYNTHETIC_COMPONENT_TASKS: LearningTaskDefinition[] = [
  quizUxui,
  quizGraphic,
  comparisonUxui,
  comparisonGraphic,
  errorFindingUxui,
  errorFindingGraphic,
  sequenceUxui,
  sequenceGraphic,
  openUxui,
  openGraphic,
];

export const SYNTHETIC_PROFESSION_IDS = ["it.uxui", "it.graphic"] as const;

export function syntheticTaskById(taskId: string): LearningTaskDefinition | null {
  return SYNTHETIC_COMPONENT_TASKS.find((task) => task.taskId === taskId) ?? null;
}

export function syntheticTaskFor(
  format: LearningComponentFormat,
  professionId: "it.uxui" | "it.graphic",
): LearningTaskDefinition {
  const task = SYNTHETIC_COMPONENT_TASKS.find(
    (item) => item.format === format && item.context.professionId === professionId,
  );
  if (!task) throw new Error(`Нет синтетической задачи ${format}/${professionId}`);
  return task;
}

export function syntheticTasksForFormat(format: LearningComponentFormat): LearningTaskDefinition[] {
  return SYNTHETIC_COMPONENT_TASKS.filter((task) => task.format === format);
}

export function syntheticResponseEnvelope(
  task: LearningTaskDefinition,
  response: unknown,
  hintsUsed = 0,
) {
  return {
    taskId: task.taskId,
    taskVersion: task.taskVersion,
    componentId: task.componentId,
    componentVersion: task.componentVersion,
    paramsVersion: task.params.paramsVersion,
    responseVersion: task.responseVersion,
    format: task.format,
    hintsUsed,
    response,
  };
}

export function syntheticCorrectResponse(task: LearningTaskDefinition): unknown {
  if (task.format === "quiz") return { selectedOptionIds: task.answerKey.correctOptionIds };
  if (task.format === "comparison") return { selectedOptionId: task.answerKey.preferredOptionId };
  if (task.format === "error_finding") {
    return {
      errorItemIds: task.answerKey.correctErrorItemIds,
      fixId: task.answerKey.correctFixId,
    };
  }
  if (task.format === "sequence") return { orderedIds: task.answerKey.correctOrder };
  return { text: task.answerKey.referenceSolution };
}

export function syntheticAlternativeResponse(task: LearningTaskDefinition): unknown | null {
  if (task.format === "comparison") {
    const alternative = task.answerKey.acceptedOptionIds.find(
      (id) => id !== task.answerKey.preferredOptionId,
    );
    return alternative ? { selectedOptionId: alternative } : null;
  }
  if (task.format === "sequence") {
    const alternative = task.answerKey.acceptedOrders?.[0];
    return alternative ? { orderedIds: alternative } : null;
  }
  return null;
}

export function syntheticWrongResponse(task: LearningTaskDefinition): unknown {
  if (task.format === "quiz") {
    const wrong = task.params.options.find(
      (option) => !task.answerKey.correctOptionIds.includes(option.id),
    );
    return { selectedOptionIds: [wrong?.id ?? task.params.options[0]!.id] };
  }
  if (task.format === "comparison") {
    const wrong = task.params.options.find(
      (option) => !task.answerKey.acceptedOptionIds.includes(option.id),
    );
    return { selectedOptionId: wrong?.id ?? task.params.options[0]!.id };
  }
  if (task.format === "error_finding") {
    const wrongItem = task.params.items.find(
      (item) => !task.answerKey.correctErrorItemIds.includes(item.id),
    );
    const wrongFix = task.params.fixes.find((fix) => fix.id !== task.answerKey.correctFixId);
    return {
      errorItemIds: [wrongItem?.id ?? task.params.items[0]!.id],
      fixId: wrongFix?.id ?? task.params.fixes[0]!.id,
    };
  }
  if (task.format === "sequence") {
    return { orderedIds: [...task.params.items.map((item) => item.id)] };
  }
  return { text: "Короткий ответ." };
}

export function syntheticInvalidResponse(task: LearningTaskDefinition): unknown {
  if (task.format === "quiz") return { selectedOptionIds: [] };
  if (task.format === "comparison") return { selectedOptionId: "unknown-option" };
  if (task.format === "error_finding") return { errorItemIds: [], fixId: "unknown-fix" };
  if (task.format === "sequence") return { orderedIds: [task.params.items[0]!.id] };
  return { text: "коротко" };
}

export function syntheticCorrectEnvelope(task: LearningTaskDefinition, hintsUsed = 0) {
  return syntheticResponseEnvelope(task, syntheticCorrectResponse(task), hintsUsed);
}

export function syntheticWrongEnvelope(task: LearningTaskDefinition, hintsUsed = 0) {
  return syntheticResponseEnvelope(task, syntheticWrongResponse(task), hintsUsed);
}

export function syntheticAlternativeEnvelope(task: LearningTaskDefinition, hintsUsed = 0) {
  const response = syntheticAlternativeResponse(task);
  return response ? syntheticResponseEnvelope(task, response, hintsUsed) : null;
}

export function syntheticInvalidEnvelope(task: LearningTaskDefinition, hintsUsed = 0) {
  return syntheticResponseEnvelope(task, syntheticInvalidResponse(task), hintsUsed);
}

export function syntheticComponentManifest() {
  return {
    registryVersion: COMPONENT_REGISTRY_VERSION,
    componentIds: [...LEARNING_COMPONENT_IDS],
    tasks: SYNTHETIC_COMPONENT_TASKS.map((task) => ({
      taskId: task.taskId,
      format: task.format,
      componentId: task.componentId,
      professionId: task.context.professionId,
    })),
    formats: SYNTHETIC_COMPONENT_TASKS.map((task) => getComponentEntryForFormat(task.format).format),
  };
}
