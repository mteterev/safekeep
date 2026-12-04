# Safekeep

Safekeep копирует базы и бакеты по расписанию, хранит архивы локально и в S3 и показывает историю в одной панели. Панель рассчитана на одного оператора и несколько администраторов с полным доступом.

Образ [safekeep-panel](https://github.com/mteterev/safekeep/pkgs/container/safekeep-panel) содержит интерфейс и API. Образ [safekeep-node](https://github.com/mteterev/safekeep/pkgs/container/safekeep-node) ставится только на сервер, где панель не видит источник напрямую. Нода принимает команды по WebSocket и хранит архивы у себя. Инвентаризация Docker запускается из того же образа отдельным процессом без сети.

```sh
docker pull ghcr.io/mteterev/safekeep-panel:latest
docker pull ghcr.io/mteterev/safekeep-node:latest
```

## Возможности

- Источники: PostgreSQL 16, MySQL 8.4, MariaDB 11.4, MongoDB 7.0, Qdrant 1.17, Chroma 1.5.4 и S3-совместимый бакет.
- Подключение напрямую с панели, через SSH-туннель или через ноду. Для базы без штатного дампа нода выполняет команду Docker Exec внутри контейнера с меткой `safekeep.custom-exec=true` и сохраняет её стандартный вывод.
- Несколько S3-назначений у одного задания, отдельный срок для локальной копии и для каждого назначения. Ноль означает бессрочное хранение.
- Расписание с IANA-таймзоной, ручной запуск и повтор выгрузки только в назначения с ошибкой.
- Скачивание локального архива и короткоживущая ссылка на объект в S3. SHA-256 архива записан в `manifest.json`. Архив Chroma — это gzip JSONL: первая строка `{format: safekeep-chroma-v1, name, count, metadata, configuration}`, дальше страницы `{ids, embeddings, documents, metadatas, uris}` до 128 записей.
- Копия архива ноды на самой панели.
- Telegram: привязка личного чата, уведомления, запуск задания и ссылки на облачные архивы.
- Пороги свободного места на ноде и на диске панели, и порог объёма архивов в S3.
- Реквизиты в SQLite шифруются AES-256-GCM. Пароли администраторов хранятся как хеши scrypt. Сами дампы Safekeep не шифрует.

## Панель

На сервере панели сохраните Compose ниже как `docker-compose.yaml` и выполните `docker compose up -d`. Панель слушает `127.0.0.1:8787`.

```yaml
name: safekeep-panel
services:
  panel:
    image: ghcr.io/mteterev/safekeep-panel:latest
    init: true
    restart: unless-stopped
    volumes:
      - state:/state
      - keys:/keys
    healthcheck:
      test: [CMD, node, -e, "fetch('http://127.0.0.1:8789/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
      interval: 5s
      timeout: 3s
      start_period: 10s
      retries: 12
    security_opt: [no-new-privileges:true]
    cap_drop: [ALL]
    ports:
      - "127.0.0.1:8787:8789"
volumes:
  state:
  keys:
```

Откройте панель через localhost и создайте первого администратора. Пароль от 12 символов. Если перед панелью стоит HTTPS-прокси, он должен передавать `X-Forwarded-Proto: https`: тогда cookie сессии получит флаг Secure.

Тома `state` и `keys` храните вместе. В состоянии лежит SQLite и каталог `backups` с прямыми архивами. В томе ключа панель создаёт файл `panel.key` из 32 байт, которым расшифровываются реквизиты. Снимок самой панели скачивается в разделе «Управление → Копия панели». Для переноса остановите панель, положите снимок в каталог состояния как `panel.sqlite` и подключите прежний том ключа.

## Нода

Нода нужна, когда источник доступен только с другого сервера. В панели нажмите «Добавить ноду»: мастер выдаст Compose с образом `ghcr.io/mteterev/safekeep-node:latest` и секретом в `SAFEKEEP_NODE_SECRET`. Репозиторий на сервер ноды не копируется. Для HTTPS настройте обратный прокси и WebSocket Upgrade на `/v1/commands`.

Служба инвентаризации того же образа монтирует Docker socket и не имеет сети. Через неё нода видит контейнеры и запускает указанную команду Docker Exec. Ставьте ноду только на доверенный сервер. Архивы лежат в каталоге `./backups` рядом с Compose.

## Переменные окружения

Адрес панели и ноды снаружи задаётся пробросом порта. Данные и ключ панели задаются томами, как в Compose выше. Флаг `Secure` у cookie сессии включается заголовком прокси `X-Forwarded-Proto: https`.

Секрет ноды задаётся при запуске. Мастер панели вписывает его в Compose. Файл `node/docker-compose.yaml` в репозитории берёт то же значение из окружения хоста.

| Переменная | Когда читается | Значение | Назначение |
| --- | --- | --- | --- |
| `SAFEKEEP_NODE_SECRET` | старт ноды | секрет из мастера, 24–256 печатных ASCII-символов без пробелов | Им нода проверяет `Authorization: Bearer` от панели |

Остальные переменные действуют только при сборке интерфейса из исходников. Их уже проставляют `frontend/Dockerfile`, `backend/Dockerfile` и dev-цель. Подставлять их в Compose опубликованного образа поздно: Next вшивает значения в сборку.

| Переменная | Когда читается | Значение в репозитории | Назначение |
| --- | --- | --- | --- |
| `PANEL_API_ORIGIN` | `next build` и `next dev` | `http://127.0.0.1:8787` в образе панели, `http://panel:8787` в dev | Куда Next отправляет `/api`, `/healthz` и серверное скачивание архива |
| `NEXT_STANDALONE` | `next build` | `1` в образе панели | Собирает автономный сервер Next. В dev не задаётся, там работает `next dev` |
| `NEXT_TELEMETRY_DISABLED` | сборка и dev-интерфейс | `1` | Отключает телеметрию Next |

Процесс панели сам задаёт `HOSTNAME=0.0.0.0` и `PORT=8789` веб-серверу внутри образа. Снаружи это тот порт, который проброшен на `8789`. Миграции при старте запускаются с `RUST_LOG=info` и `CHECKPOINT_DISABLE=1`. Утилиты дампа наследуют `PATH` и `HOME` контейнера. Эти имена не предназначены для Compose.

## Сборка

Из корня репозитория:

```sh
make dev
make images
```

`make dev` поднимает API панели, интерфейс и тестовую ноду через Docker Compose Watch. Интерфейс доступен на `http://127.0.0.1:8789`, API на порту `8787`, нода на `8788`. Секрет тестовой ноды — `safekeep-local-dev-node-secret`. В панели укажите хост `node` и порт `8788`.

`make images` собирает локальные теги `safekeep-panel:local` и `safekeep-node:local`. Опубликованные теги — `ghcr.io/mteterev/safekeep-panel:latest` и `ghcr.io/mteterev/safekeep-node:latest`. Каталог `packages/engine` общий для обоих образов. `backend` и `frontend` входят в образ панели, `node` собирается отдельно.
