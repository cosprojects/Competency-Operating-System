# Обновление учебных источников beta-1 — цикл 2026-12-26

- Дата цикла: **2026-12-26**
- Релиз: `beta-1`
- Реестр: `src/methodology/v1/learning-sources/registry.json`
- Машиночитаемые результаты: `data/learning-sources/source-refresh-2026-12-26.json`
- Способ: HTTP GET по публичным URL (разовый Node-скрипт вне репозитория, Node fetch, без платных API), сверка доступности и релевантности; код, правила сборки, вакансии и другие файлы не менялись; коммитов и push нет.

## Итог

| Показатель | Значение |
|---|---:|
| Проверено просроченных источников beta-1 | 171 |
| Продлено (`lastChecked` → 2026-12-26) | 168 |
| Не продлено | 3 (2 — капча/антибот, 1 — сезонная промо-страница) |
| HTTP-ответ 200 получен | 171 (1 — со второго запроса; у 3 содержимое не подтверждено) |
| URL редиректов у продлённых | 9 |
| `registry.updatedAt` | 2026-11-22 → 2026-12-26 |

## Что и как проверяли

- **Инструменты.** Состав публикационного набора и его проверка — `evaluateRelease`/`release:validate`; схема реестра — `learning:validate`. Штатный `learning:audit` проверяет только HTTP-доступность активных источников и не пишет в реестр (`COS-RES-028`, R8), поэтому доступность и релевантность в этом цикле собраны разовым скриптом вне репозитория, а реестр обновлён только по подтверждённым записям.
- **Состав.** Уникальные активные источники, входящие в публикационные строки `beta-1` (без агрегаторов, `discoveryOnly` и заблокированных): 171 из 273 активных записей реестра. Остальные 139 записей реестра (102 активных вне релиза и 37 неактивных) в цикл не входили и не изменялись.
- **Просрочка.** `lastChecked` старше 30 дней на 2026-12-26 — порог свежести из `COS-RES-028`, R8, действовавший на старте цикла (тогда же был в quality bar beta-1). Фактический диапазон дат у проверенных — 2026-10-26…2026-11-22; просрочены все 171.
- **Доступность.** HTTP GET с переходом по редиректам, таймаут 20 с, честный User-Agent. Успех — код 2xx и сохранение хоста (допустимы `www`, `https`, локаль и смена пути на том же сайте). При 429 — один повтор. Paywall и логин не обходились: проверялась публичная страница.
- **Релевантность.** Сверка `title`/`h1`/`meta`/видимого текста страницы с `title`/`summary`/`topics` записи: бренд, курс или тема должны совпадать. Корневые страницы школ и каталогов подтверждаются, если совпадают бренд и предмет; страницы курсов должны сохранять идентичность курса.
- **Не продлеваются.** HTTP-ошибки, капча/антибот, soft-404/parked, редирект на другой домен, несоответствие содержимого. У таких записей не меняются ни `lastChecked`, ни `status`, ни другие поля.

## Не продлены (3)

| Источник | URL | HTTP | Причина | Проверено | `lastChecked` |
|---|---|---:|---|---|---|
| `aistudio-yandex-ru-ru-ai-academy-courses-prompting` — Yandex AI Studio / AI Academy — курс по промптингу | https://aistudio.yandex.ru/ru/ai-academy/courses/prompting | 200 | HTTP 200, но страница — капча «Вы не робот?» (редирект на showcaptcha); содержимое курса не видно, доступ и релевантность не подтверждены. Рекомендация: перепроверить вручную/в браузере или заменить URL. | 2026-12-26 | 2026-11-03 (без изменений) |
| `privet-marketing-5d9ac1` — Привет, маркетинг! – учебные курсы по маркетингу и исследованиям – онлайн-школа Надежды Шеиной | https://privet.marketing/ | 200 | HTTP 200, но страница — «Проверка браузера…» с капчей; содержимое сайта не видно, доступ и релевантность не подтверждены. Рекомендация: перепроверить вручную/в браузере или заменить URL. | 2026-12-26 | 2026-11-03 (без изменений) |
| `smirnov-school-course-3d-portrait` — BLACKFRIDAY26 - Smirnov.School | https://smirnov.school/ | 200 | URL ведёт на сезонную промо-страницу: было «BLACKFRIDAY26 - Smirnov.School» (/promo/blackfriday26/), стало «NEWYEAR27 - Smirnov.School» (/promo/newyear27/). Запись устарела и не подтверждает тему «Скульптинг и органика»; оставлена без продления. Рекомендация: пересмотреть запись и указать стабильную страницу школы/курса. | 2026-12-26 | 2026-11-03 (без изменений) |

## Продлены с изменением URL (9)

| Источник | URL в реестре | Фактический URL после редиректа |
|---|---|---|
| `framer-learn` | https://www.framer.com/learn/ | https://www.framer.com/academy/ |
| `hse-ru-edu-courses-470898711` | https://hse.ru/ | https://www.hse.ru/ |
| `learn-microsoft-com-2c1fcb` | https://learn.microsoft.com/ | https://learn.microsoft.com/ru-ru/ |
| `profileschool-ru-438fa2` | https://profileschool.ru/ | https://www.profileschool.ru/ |
| `skillbox-ru-course-ai-audio-video` | https://skillbox.ru/course/ai-audio-video/ | https://skillbox.ru/course/video_audio_neural/ |
| `sunstrikestudios-com-ru-blog-timing-in-animation` | https://sunstrikestudios.com/ | https://sunstrikestudios.com/en/ |
| `tilda-education-courses-web-design-designthinking` | https://tilda.education/ | https://tilda.education/en/ |
| `uplab-ru-blog-customer-journey-map` | https://uplab.ru/ | https://www.uplab.ru/ |
| `xbox-a11y` | https://learn.microsoft.com/en-us/gaming/accessibility/guidelines | https://learn.microsoft.com/en-us/xbox/accessibility/guidelines |

Это те же страницы (или их канонические разделы) на том же хосте: `finalUrl` обновлён на фактический адрес, `lastChecked` продлён.

## Продлены с изменившимся содержимым (3)

| Источник | Что изменилось | Решение |
|---|---|---|
| `extyl-top-ai-tools-design` | Статья обновлена под 2027 год (в записи — 2026), список инструментов и тема сохранены | Продлён, `lastChecked` 2026-12-26 |
| `autoppt-presentation-slide-design` | Страница переименована в подборку «Best Places to Learn Presentation Design Online…», разделы про slide design сохранены | Продлён, `lastChecked` 2026-12-26 |
| `machinations` | Продукт перепозиционирован в «AI Economic Harness», разделы Games/Education и моделирование экономик сохранены | Продлён, `lastChecked` 2026-12-26 |

`title`/`summary` этих записей не переписывались: цикл продлевает проверку, а не меняет описание источника; расхождение зафиксировано для отдельного контент-ревью.

Отдельно: `godot-docs` при первом запросе получил 429 (Cloudflare, «Just a moment…»), повторный запрос вернул 200 и документацию Godot 4.8; источник продлён.

## Все результаты (171)

| Источник (`id`) | URL | HTTP | Решение | Причина | Дата проверки |
|---|---|---:|---|---|---|
| `3d-itmo-ru-courses-plain-online-hard-surface-modeling-maya` | https://3d.itmo.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `ai-softuni-bg-courses-ai-assisted-development` | https://ai.softuni.bg/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `aicodinglab-ru-infographics-lesson-6` | https://aicodinglab.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `aistudio-yandex-ru-ru-ai-academy-courses-prompting` | https://aistudio.yandex.ru/ru/ai-academy/courses/prompting | 200 | не продлён | капча/антибот: содержимое не проверено | 2026-12-26 |
| `alison-3d-modeling-tag` | https://alison.com/tag/3d-modeling | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `alison-ai-fundamentals` | https://alison.com/course/diploma-in-fundamentals-of-artificial-intelligence | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `alison-graphic-design` | https://alison.com/course/graphic-design | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `alison-interior-design-practical` | https://alison.com/course/practical-guide-to-interior-design | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `alison-web-design-html` | https://alison.com/course/web-design-with-html | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `alna-free-interior-courses` | https://alna-design.com/free-interior-design-courses/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `anima-ai-design-ru` | https://animaapp.com/blog/ru/ai-design-ru/ai-design-ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `animationschool-ru-courses-categories-3d-animacija` | https://animationschool.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `autoppt-presentation-slide-design` | https://autoppt.com/blog/master-presentation-slide-design/ | 200 | продлён | 200; контент обновлён, тема сохранена | 2026-12-26 |
| `bangbangeducation-ru-course-motion` | https://bangbangeducation.ru/course/ai-video | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `britishdesign-ru-courses-art-direktor-v-brendinge` | https://britishdesign.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `bureau-ru-courses-typography` | https://bureau.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `cambridge-ai-design-process` | https://www.cambridge.org/core/journals/proceedings-of-the-design-society/article/artificial-intelligence-ai-in-the-design-process-a-review-and-analysis-on-generative-ai-perspectives/36E8736EEB55F0B38C2C9AB47EF381FE | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `cbsd-ru-courses-elektronnye-kursy-onlayn-kurs-argumentatsiya` | https://cbsd.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `cloud-itstep-org-ru-course-motion-design` | https://cloud.itstep.org/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `codecademy-intro-uiux` | https://www.codecademy.com/learn/intro-to-ui-ux | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `contented-ru-courses-prototipirovanie` | https://contented.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-3d-cad-fundamental` | https://www.coursera.org/learn/3d-cad-fundamental | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-3d-modeling-intro` | https://www.coursera.org/learn/introduction-to-3d-modeling | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-blueprint-interior-design` | https://www.coursera.org/learn/blueprint-to-brilliance-through-interior-design | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-design-fundamentals-ai` | https://www.coursera.org/learn/design-fundamentals-ai | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-graphic-fundamentals` | https://www.coursera.org/learn/fundamentals-of-graphic-design | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-microsoft-product-design` | https://www.coursera.org/learn/microsoft-product-design-and-ux-ui-fundamentals | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-presentation-design-canva` | https://www.coursera.org/learn/presentation-design-mastery-in-canva | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-ux-research-courses` | https://www.coursera.org/courses?query=ux%20research | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-uxui-fundamentals` | https://www.coursera.org/learn/uxui-design-fundamentals-usability-and-visual-principles | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-web-design-free` | https://www.coursera.org/courses?query=free&skills=Web%20Design | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `coursera-will-ai-replace-designers` | https://www.coursera.org/articles/will-ai-replace-graphic-designers | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `designschool-ru-d46474` | https://designschool.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `dev-epicgames-com-8792b9` | https://dev.epicgames.com/documentation/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `developer-mozilla-org-ru-docs-web` | https://developer.mozilla.org/ru/docs/Web | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `elements-of-ai` | https://www.elementsofai.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `extracredits` | https://www.youtube.com/@ExtraCredits | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `extyl-top-ai-tools-design` | https://ai.extyl-pro.ru/media/top-10-nejrosetej-dlya-dizajnera-2026 | 200 | продлён | 200; контент обновлён, тема сохранена | 2026-12-26 |
| `figma-blog-design-systems-ai` | https://www.figma.com/blog/5-shifts-redefining-design-systems-in-the-ai-era/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `figma-design-basics` | https://www.figma.com/resource-library/design-basics/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `fountaininstitute-free-ux-research` | https://www.thefountaininstitute.com/free-ux-research-short-course | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `framer-learn` | https://www.framer.com/learn/ | 200 | продлён | 200 после редиректа; контент соответствует | 2026-12-26 |
| `freeuniversity-education-ea1ef2` | https://freeuniversity.education/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `gameaccessibilityguidelines` | https://gameaccessibilityguidelines.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `gameanalytics-docs` | https://docs.gameanalytics.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `gamedeveloper` | https://www.gamedeveloper.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `gameuxsummit` | https://gameuxsummit.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `gdcvault` | https://gdcvault.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `gmtk-site` | https://gamemakerstoolkit.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `godot-docs` | https://docs.godotengine.org/en/stable/ | 200 | продлён | 200 после повтора (первый — 429); контент соответствует | 2026-12-26 |
| `greatlearning-blender-3d` | https://www.mygreatlearning.com/academy/learn-for-free/courses/blender-3d-design | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `greatlearning-design-app` | https://www.mygreatlearning.com/academy/learn-for-free/courses/design-app | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `greatlearning-interior-design-space-planning` | https://www.mygreatlearning.com/academy/learn-for-free/courses/interior-design-and-space-planning | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `greatlearning-photoshop-graphic` | https://www.mygreatlearning.com/academy/learn-for-free/courses/intro-to-graphic-design-with-photoshop | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `greatlearning-powerpoint-free` | https://www.mygreatlearning.com/powerpoint/free-courses | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `greatlearning-uiux` | https://www.mygreatlearning.com/academy/learn-for-free/courses/ui-ux | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `greatlearning-web-design-free` | https://www.mygreatlearning.com/web-design/free-courses | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `habr-ai-design-1065754` | https://habr.com/ru/articles/1065754/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `habr-ai-design-1096288` | https://habr.com/ru/articles/1096288/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `hse-ru-edu-courses-470898711` | https://hse.ru/ | 200 | продлён | 200 после редиректа; контент соответствует | 2026-12-26 |
| `hudozhnik-online-colorsciense` | https://hudozhnik.online/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `ideou-ai-design-resources` | https://www.ideou.com/blogs/inspiration/best-ai-x-design-thinking-resources-books-articles-courses-more | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `igda` | https://igda.org/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `ink-github` | https://github.com/inkle/ink | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `instructables-3d-modeling-guide` | https://www.instructables.com/From-Beginner-to-Advanced-3D-Modeling-for-Free/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `intuit-ru-studies-courses-611-467-info` | https://intuit.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `itproger-com-course-responsible` | https://itproger.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau` | https://jvetrau.com/skillknowledge | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-copywriting` | https://jvetrau.com/skillknowledge/copywriting | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-creativethinking` | https://jvetrau.com/skillknowledge/creativethinking | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-frontend` | https://jvetrau.com/skillknowledge/frontend | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-hiring` | https://jvetrau.com/skillknowledge/hiring | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-ia` | https://jvetrau.com/skillknowledge/ia | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-motivation` | https://jvetrau.com/skillknowledge/motivation | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-planning` | https://jvetrau.com/skillknowledge/planning | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-productthinking` | https://jvetrau.com/skillknowledge/productthinking | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-profdevelopment` | https://jvetrau.com/skillknowledge/profdevelopment | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-strategy` | https://jvetrau.com/skillknowledge/strategy | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-systemsthinking` | https://jvetrau.com/skillknowledge/systemsthinking | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-uncertainty` | https://jvetrau.com/skillknowledge/uncertainty | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-uxresearch` | https://jvetrau.com/skillknowledge/uxresearch | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `jvetrau-visualdesign` | https://jvetrau.com/skillknowledge/visualdesign | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `kimvoronin-ai-design-guide` | https://kimvoronin.com/neyroseti-dlya-dizayna-v-2026-gayd-po-vyboru-i-vnedreniyu-ii-kim-voronin | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `learn-microsoft-com-2c1fcb` | https://learn.microsoft.com/ | 200 | продлён | 200 после редиректа; контент соответствует | 2026-12-26 |
| `learn-rarus-ru-courses-15216` | https://learn.rarus.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `learnfree-powerpoint-foundations` | https://www.learnfree.org/series/powerpoint-foundations | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `learntube-ai-graphic-design` | https://learntube.ai/learn/course/ai-for-graphic-design | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `learntube-art-direction` | https://learntube.ai/learn/course/art-direction | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `leveldesignbook` | https://book.leveldesignbook.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `machinations` | https://machinations.io/ | 200 | продлён | 200; контент обновлён, тема сохранена | 2026-12-26 |
| `motiondesign-school-courses` | https://motiondesign.school/courses/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `motiondesign-school-vimeo` | https://vimeo.com/motiondesignschool | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `motiondesign-school-youtube` | https://www.youtube.com/@motiondesignschool | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `netology-ru-courses-osnovy-prototipirovanniya` | https://netology.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `nngroup-ethics` | https://www.nngroup.com/topic/ethics/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `obrazum-com-96c2ff` | https://obrazum.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `online-spbu-ru-16ff04` | https://online.spbu.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `online-vfx-ru-course-and-masters` | https://online-vfx.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `openedu-ru-course-hse-qualsoc` | https://openedu.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `oxfordhomestudy-ai-graphics-designer` | https://www.oxfordhomestudy.com/courses/ai-courses-online/ai-graphics-designer | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `oxfordhomestudy-interior-design` | https://www.oxfordhomestudy.com/free-online-interior-design-courses | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `petrick-mds-case` | https://www.petrick.co/projects/mds-what-is-motion-design-school | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `practicum-3ddesigner` | https://practicum.yandex.ru/3d-generalist/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `practicum-ai-for-design` | https://practicum.yandex.ru/ai-for-design/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `practicum-ai-tools-for-designers` | https://practicum.yandex.ru/ai-tools-for-designers/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `practicum-appdesign` | https://practicum.yandex.ru/mobile-app-design/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `practicum-artdir` | https://practicum.yandex.ru/art-dir/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `practicum-design-catalog` | https://practicum.yandex.ru/catalog/design/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `practicum-interior` | https://practicum.yandex.ru/interior-designer/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `practicum-presentation` | https://practicum.yandex.ru/ai-for-presentations/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `practicum-uxresearch` | https://practicum.yandex.ru/ux-research-for-designers/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `practicum-webdesigner` | https://practicum.yandex.ru/web-designer/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `privet-marketing-5d9ac1` | https://privet.marketing/ | 200 | не продлён | капча/антибот: содержимое не проверено | 2026-12-26 |
| `prjctr-com-ru-course-editorial-design` | https://prjctr.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `productdo-it-ai-prototyping` | https://productdo.it/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `productlab-ru-strategy` | https://productlab.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `profileschool-ru-438fa2` | https://profileschool.ru/ | 200 | продлён | 200 после редиректа; контент соответствует | 2026-12-26 |
| `reforge-blog` | https://www.reforge.com/blog | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `scan-interfax-ru-34c993` | https://scan-interfax.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `school-of-motion` | https://schoolofmotion.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `school-of-motion-free` | https://schoolofmotion.com/free | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `scrimba-ui-design-fundamentals` | https://scrimba.com/intro-to-ui-design-fundamentals-c0q | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `sendsay-ru-blog-metod-person-kak-sozdat-portret-klienta` | https://sendsay.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `setters-education-courses-pitch-ideas` | https://setters.education/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `sidorinlab-ru-4d5286` | https://sidorinlab.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `simplilearn-ai-graphic-design` | https://www.simplilearn.com/ai-in-graphic-design-article | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `simplilearn-genai-design` | https://www.simplilearn.com/free-generative-ai-design-course-skillup | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `simplilearn-web-designing-free` | https://www.simplilearn.com/free-web-designing-course-skillup | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `skillbox-ru-course-ai-audio-video` | https://skillbox.ru/course/ai-audio-video/ | 200 | продлён | 200 после редиректа; контент соответствует | 2026-12-26 |
| `smirnov-school-course-3d-portrait` | https://smirnov.school/ | 200 | не продлён | сезонная промо-страница: запись устарела, тема не подтверждена | 2026-12-26 |
| `spb-hse-ru-ius-civillaw-courses-944974338-html` | https://spb.hse.ru/ius/civillaw/courses/944974338.html | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `state-of-ai-design` | https://stateofaidesign.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `steamworks` | https://partner.steamgames.com/doc/home | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `stepik-org-course-1128-promo` | https://stepik.org/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `sunstrikestudios-com-ru-blog-timing-in-animation` | https://sunstrikestudios.com/ | 200 | продлён | 200 после редиректа; контент соответствует | 2026-12-26 |
| `synergy-ru-a0f976` | https://synergy.ru/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `tgu-dpo-ai-tools-design` | https://www.tgu-dpo.ru/news/2026/06/07/top-11-ii-instrumentov-dlya-dizayna/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `tilda-education-courses-web-design-designthinking` | https://tilda.education/ | 200 | продлён | 200 после редиректа; контент соответствует | 2026-12-26 |
| `tinkercad-learn-designs` | https://www.tinkercad.com/learn/designs | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `twine-cookbook` | https://twinery.org/cookbook/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `udacity-product-design` | https://www.udacity.com/course/product-design--ud509 | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `unity-analytics` | https://docs.unity.com/en-us/analytics | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `unity-learn` | https://learn.unity.com/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `uplab-ru-blog-customer-journey-map` | https://uplab.ru/ | 200 | продлён | 200 после редиректа; контент соответствует | 2026-12-26 |
| `uxdesigninstitute-free-ux-course` | https://www.uxdesigninstitute.com/courses/free-ux-design-course | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `uxrinstitute-free-ux-research` | https://www.uxrinstitute.com/free-ux-research-courses | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `webflow-university-courses` | https://university.webflow.com/courses | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-60-30-10` | https://wybex.ru/pravilo-60-30-10-prostoj-sposob-sozdat-effektnyj-polzovatelskij-interfejs/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-auto-layout` | https://wybex.ru/auto-layout-figma-poshagovaya-instrukciya/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-color-codes` | https://wybex.ru/formaty-kodovogo-oboznacheniya-czveta-v-dizajne-interfejsov/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-color-in-uxui` | https://wybex.ru/czvet-v-ux-ui-kak-on-vliyaet-na-vospriyatie-povedenie-polzovatelya-i-konversiyu/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-color-psychology` | https://wybex.ru/psihologiya-czveta-v-ui-ux-dizajne/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-color-theory` | https://wybex.ru/lessons/intro-to-color-theory/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-composition` | https://wybex.ru/teorii-dizajna-kompozicziya-i-eyo-princzipy/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-contrast` | https://wybex.ru/kak-proverit-kontrast-teksta-interfejsa/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-empty-states` | https://wybex.ru/pustye-sostoyaniya-interfejsa/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-figma-components` | https://wybex.ru/komponenty-varianty-figma-biblioteka-knopok/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-figma-handoff` | https://wybex.ru/figma-peredacha-maketa-razrabotchiku/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-figma-make-ai` | https://wybex.ru/kak-sozdavat-interfejsy-s-pomoshhyu-ii-figma-make-primery-i-5-gotovyh-promptov/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-forms` | https://wybex.ru/luchshie-praktiki-dizajna-form-v-ux-ui-kak-sozdavat-udobnye-i-effektivnye-formy/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-grids` | https://wybex.ru/osnovy-setok-v-ui-ux-dizajne-kak-rabotaet-grid-i-zachem-on-nuzhen/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-keyboard-accessibility` | https://wybex.ru/proverka-interfejsa-s-klaviatury/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-responsive-design` | https://wybex.ru/chto-takoe-adaptivnyj-dizajn-i-pochemu-on-vazhen/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-type-hierarchy` | https://wybex.ru/polnoe-rukovodstvo-po-ierarhii-v-tipografike/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-typography-basics` | https://wybex.ru/osnovy-tipografiki/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-uppercase` | https://wybex.ru/kak-pravilno-ispolzovat-zaglavnye-bukvy-v-ui-dizajne/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-user-flow` | https://wybex.ru/chto-takoe-user-flow-polzovatelskij-potok-v-ux-dizajne-rukovodstvo-dlya-nachinayushhih/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-ux-basics` | https://wybex.ru/courses/ux-basics/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-ux-guide` | https://wybex.ru/polnoe-rukovodstvo-po-ux-dizajnu-dlya-nachinayushhih/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `wybex-ux-ui-course` | https://wybex.ru/online-courses/ux-ui-and-web-design-from-scratch/ | 200 | продлён | 200; контент соответствует | 2026-12-26 |
| `xbox-a11y` | https://learn.microsoft.com/en-us/gaming/accessibility/guidelines | 200 | продлён | 200 после редиректа; контент соответствует | 2026-12-26 |

## Изменения в файлах

- `src/methodology/v1/learning-sources/registry.json` — обновлены 168 подтверждённых записей (`lastChecked` = 2026-12-26, `httpStatus`, `finalUrl`) и `updatedAt` = 2026-12-26. Остальные 142 записи не изменялись.
- `data/learning-sources/source-refresh-2026-12-26.json` — машиночитаемые результаты цикла (создан).
- `docs/12-release/reports/source-refresh-2026-12-26.md` — этот отчёт (создан).
- Код, правила сборки, вакансии, реестр вакансий и прочие файлы не менялись. Коммиты и push не выполнялись. Платные API не использовались.

## Проверка после обновления

- `npm run learning:validate` — 310 источников, 273 активных, ошибок 0.
- `npm run release:validate -- --release beta-1 --allow-draft` — `release:beta-1 ready`; links 514/616, published 514, unique 157/157, gaps 0/0, gate PASS.

