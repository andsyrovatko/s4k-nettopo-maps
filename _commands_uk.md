# 🐳 Шпаргалка по керуванню контейнером `nettopo-maps`

> [!NOTE]
> **Автономний режим vs. Bind-Mount:**
> - **Стандартний `compose.yaml` (автономний режим):** монтуються лише постійні томи `./data` та `./logs`. Для застосування будь-яких змін у коді потрібно перезібрати образ командою `docker compose up -d --build nettopo-maps`.
> - **Режим розробки (`compose.override.yaml`):** якщо вихідні файли (`./src`, `./server.ts`, `./services`, `./index.html`, `./vite.config.ts`, `./tsconfig.json`) примонтовані через `compose.override.yaml`, можна використовувати швидку перезбірку всередині контейнера (`docker compose exec nettopo-maps npm run build`) та перезапуск `--force-recreate` без перезбірки Docker-образу.

Усі команди виконуються з кореневої директорії проєкту (`~/containers/nettopo-maps`).

---

## ⚡ Швидка таблиця команд

| 🎨 Тип змін | 📋 Що саме змінювалося | 💻 Команда для виконання | ⚙️ Що відбувається під капотом |
| :--- | :--- | :--- | :--- |
| **Готовий образ GHCR (`compose.yaml` за замовчуванням)** | Оновлення до останнього публічного релізу без локальної збірки | `docker compose pull && docker compose up -d` | Завантажує найновіший образ із `ghcr.io/andsyrovatko/s4k-nettopo-maps:latest` та перестворює контейнер зі збереженням `./data` і `./logs`. |
| **Стандартний `compose.yaml` (збірка з коду)** | Будь-які зміни коду, конфігурації або залежностей без bind-mount коду (із розкоментованим `build:`) | `docker compose up -d --build nettopo-maps` | Перезбирає продакшн-образ Docker (`npm run build`) та чисто перестворює контейнер. |
| **Тільки фронтенд** *(bind-mount)* | `src/...`, `index.html`, переклади `src/locales/*`, кнопки, стилі, компоненти | `docker compose exec nettopo-maps npm run build` | Vite перезбирає папку `dist/` усередині запущеного контейнера (~15 сек), а `server.ts` одразу віддає новий бандл без перезапуску. |
| **Бекенд / Python** *(bind-mount)* | `server.ts`, `services/...`, `build_index.py` | `docker compose up -d --force-recreate nettopo-maps` | Перестворює контейнер за ~1–2 сек (без перезбірки образу), перезапускає Node/Python-процеси та гарантовано підхоплює новий `inode` змонтованих файлів. |
| **Фронтенд + Бекенд** *(bind-mount)* | Зміни одночасно в `src/...` та `server.ts` / API | `docker compose exec nettopo-maps npm run build && docker compose up -d --force-recreate nettopo-maps` | Спочатку збирає новий фронтенд-бандл, а потім перезапускає сервер із оновленим API. |
| **Залежності / Docker** | `package.json`, `package-lock.json`, `requirements.txt`, `Dockerfile`, `compose.yaml` | `docker compose up -d --build nettopo-maps` | Повна перезбірка образу (потрібна при додаванні нових npm/pip пакетів або зміні конфігурації контейнера). |

---

## 🛠️ Корисні додаткові команди

### Перевірка коду та діагностика

* **Перевірка типів TypeScript (без збірки):**

```bash
docker compose exec nettopo-maps npm run lint
```

* **Перегляд логів контейнера в реальному часі:**

```bash
docker compose logs -f --tail=100 nettopo-maps
```

* **Статус та споживання ресурсів контейнера:**

```bash
docker stats nettopo-maps --no-stream
```

---

## 🤖 Шаблон верифікації для AI-агентів (Antigravity IDE)

Якщо тестуєте зміни локально з bind-mount через `compose.override.yaml`, додавайте цей блок у кінець промптів для автоматичного застосування змін без зайвої перезбірки образу:

```text
- Run `docker compose exec nettopo-maps npm run build` (and `docker compose up -d --force-recreate nettopo-maps` if `server.ts` or Python scripts were modified) and verify exit code `0`.
```
