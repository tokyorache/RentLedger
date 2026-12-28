# Как вносить изменения в RentLedger

## Модель: GitHub Flow

- До слияния обязательно проверить Settings → Pages → Source → GitHub Actions. Публикация из корня ветки раскрывает служебные файлы.
- После согласования релиза workflow Publish reviewed Graphite package запускается вручную на main. Сверьте коммит и SHA-256 проверенного ZIP. Обычный push запускает только проверки.
- Любая работа начинается с короткой ветки от `main`.
- В `main` изменения попадают только через PR после зелёного CI.
- Merge — **squash**. После merge ветка удаляется.
- Никаких постоянных `develop`, `release/*`, `hotfix/*` и веток `fix2`/`temp`: для статического PWA это лишняя церемония.

### Имена веток

`<type>/<короткая-тема>`, где `type` — тот же набор, что в Conventional Commits:

- `feat/sessions-by-month`
- `fix/clear-all-confirm`
- `docs/contributing-guide`
- `chore/repository-hygiene`
- `refactor/store-loading`
- `test/month-grouping`
- `perf/session-render`

Название — латиницей, через дефисы, без дат и личных имён.

## Коммиты и названия PR

Используем [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>): <краткое описание>
```

Типы: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
Scope необязателен. Описание можно писать по-русски.

Примеры:

```text
feat(sessions): группировка по месяцам
fix(ui): кнопка «Отменить» снова кликабельна
chore(repo): шаблоны PR и CODEOWNERS
```

Так как PR вливается через squash, **заголовок PR становится сообщением коммита в `main`** — он должен следовать этому же формату. CI проверяет заголовок PR отдельным job'ом `pr-title`.

Один PR — одна логическая задача. Если по ходу нашлась отдельная проблема, лучше отдельный PR.

## Перед созданием PR

- Нужен Node.js 20+ (версия закреплена в `.nvmrc`); внешние пакеты не требуются.

```bash
npm test
# или напрямую
node --test tests/*.test.js
```

- Для изменений интерфейса проверьте десктоп и мобильную ширину (390 / 680 / 1440 px), горизонтальный overflow и ошибки в консоли.
- Приложите скриншот до/после, если меняется видимая часть интерфейса.
- Не коммитьте `.env`, ключи, пароли, приватные сертификаты. Подробнее — в разделе «Секреты и .env» README.
- Сообщение коммита/PR — в формате Conventional Commits; заголовок PR проверяется в CI.

## Merge

- Только **Squash and merge**; merge-коммиты и rebase-merge не используем.
- Требуется зелёный CI. Для `main` также нужна защита ветки (настраивается владельцем в GitHub Settings → Rules).
- После merge ветка удаляется. При необходимости — `git push origin --delete <branch>`.
- Если PR долго живёт, перед мерджем обновите ветку от `main` и перезапустите проверки.

## Релизы

Версия приложения — SemVer в `package.json` и `version.js` (совпадение проверяет `tests/version.test.js`). После merge релизного PR: тег `vX.Y.Z` и GitHub Release. Версия бэкапа (`version: 1`) и `CACHE_NAME` Service Worker от неё не зависят.

## Настройки GitHub для защиты `main`

Эти настройки включаются вручную в Settings → Rules / Branches (у PAT могут не быть прав администратора):

- Require a pull request before merging; direct push запрещён.
- Require status checks to pass: `core-tests` и `pr-title` (после появления PR).
- Require branches to be up to date before merging.
- Require linear history.
- Block force pushes и deletions.
- Allow squash merging only; Automatically delete head branches.
- Secret scanning + Push protection — уже включены.

Пока в репозитории один администратор, «Require approvals = 1» заблокирует его собственные PR. Включайте обязательное ревью и CODEOWNERS review после добавления второго мейнтейнера.

## Контроль целостности Graphite

После проверки изменений модулей выполните `npm ci --ignore-scripts`, `npm run build:bundle` и `python3 scripts/update-integrity.py`. В Git хранится детерминированный ES-бандл; `npm run check:bundle` пересобирает его в памяти и требует побайтного совпадения. Публичный пакет включает бандл вместо отдельных модулей. Для изменений только встроенных скриптов или стилей достаточно обновить хеши. Проверьте изменения хешей на главной и странице 404. При смене поколения синхронизируйте SW, диагностику и URL изменённых ресурсов. Запустите тесты на чистой сборке и проверьте установку и автономный запуск. Не добавляйте разрешение произвольных скриптов при ошибках CSP.
