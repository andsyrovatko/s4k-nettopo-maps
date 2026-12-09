# NetTopo Maps

<div align="center">

![NetTopo Maps Platform](https://img.shields.io/badge/NetTopo%20Maps-v1.0.0--rc.1-3b82f6?style=for-the-badge&logo=diagram-next&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20+-22c55e?style=for-the-badge&logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?style=for-the-badge&logo=react&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-Ready-2496ed?style=for-the-badge&logo=docker&logoColor=white)
![License](https://img.shields.io/badge/License-Apache--2.0-blue?style=for-the-badge)

**Платформа нового покоління для візуалізації мережевої топології, інтерактивного мапінгу та моніторингу інфраструктури.**

[English](./README.md) • [Українська](./README_UK.md) • [Команди контейнера](./_commands_uk.md)

</div>

![NetTopo Maps Interface](./docs/images/screenshot-main.png)

---

# 🇺🇦 Документація українською.

> [!IMPORTANT]
> **Кандидат на реліз (`v1.0.0-rc.1`):** NetTopo Maps активно використовується у робочому середовищі та перейшов до етапу **Release Candidate** перед фінальним виходом `v1.0.0`. Назви змінних конфігурації, структура даних та експериментальні переклади (`PL`, `ES`, `DE`) можуть отримати фінальні уточнення до виходу `v1.0.0`. Завжди робіть резервну копію `data/` перед оновленням.

## 🌟 Огляд

**NetTopo Maps** — це високопродуктивна платформа для візуалізації топології комп'ютерних мереж та моніторингу мережевої інфраструктури, розроблена для системних адміністраторів, мережевих інженерів та чергових змін NOC. Система поєднує інтерактивний редактор векторних та растрових карт із фоновою телеметрією (ICMP/SNMP), інтеграцією із Zabbix, розмежуванням доступу по категоріях (RBAC), моделюванням пасивної оптики GPON/FTTH та автоматичним імпортом карт MikroTik The Dude на базі комп'ютерного зору (OCR).

## 🚀 Жива демо (Live Demo)

Спробуйте **NetTopo Maps** прямо у браузері без встановлення:

- **Адреса демо:** [https://maps.syr4ok.top](https://maps.syr4ok.top)
- **Логін / Пароль:** `superadmin` / `superadmin` *(або `operator` / `operator` для режиму перегляду)*
- **Примітка:** Працює в ізольованому режимі `DEMO_MODE=true` із симульованою топологією мережі, GPON-дільниками та подіями телеметрії.

### Ключові можливості
- 🗺️ **Інтерактивні карти Canvas & Вектор:** Ієрархічні категорії та вкладені підкарти, динамічні статуси лінків, інформативні бейджі портів/середовища, дублювання підкладок поверхів (Floor Repeater) та рамки-зони.
- 🔌 **GPON / Пасивна оптика та ДБЖ (UPS):** Окрема категорія пасивних елементів (`дільники 1:2–1:64`, `PON-BOX`, `FOB`) із рознесенням точок `IN`/`OUT` по сторонах, облік некерованих світчів та розрахунок автономності ДБЖ.
- 🤖 **Автоматичний імпорт карт "The Dude":** Прямий парсинг векторних SVG та оптичне розпізнавання растрових схем (EasyOCR + OpenCV) із зіставленням до каталогу комутаторів.
- ⚡ **Телеметрія реального часу:** Фоновий демон пінгів, відстеження обривів ліній та стану портів комутаторів через Zabbix API.
- 👥 **Гранулярний доступ (RBAC):** Ієрархічні групи користувачів і категорії карт (`SUPER_ADMIN`, `ADMIN`, `MAPS_ADMIN`, `MAPS_OPERATOR`, `GROUP_MANAGER`, `GROUP_VIEWER`) із суворим розрахунком прав `RW` / `RO` для кожної категорії та персональними налаштуваннями полотна (`Редагування: Заблоковано/Дозволено`, стиль вузлів `Auto/Light/Dark` для кожної карти).
- 🔔 **Сповіщення:** Підтримка сповіщень на Email (SMTP / Sendmail) та в Telegram (системні логи та Email/Telegram-сповіщення стандартизовані англійською мовою незалежно від обраної мови інтерфейсу).
- 💾 **Надійне SQLite-сховище (режим `WAL`) та автобекапи:** Вбудована транзакційна база даних SQLite (`data/nettopo.db` на базі `better-sqlite3`) з автоматичною одноразовою міграцією з JSON, планувальником WAL-безпечних бекапів у `data/backups/`, створенням та завантаженням копії в один клік, валідованим відновленням через GUI зі знімками `pre_restore_*.db` та ізоляцією `:memory:` у `DEMO_MODE`.

---

## 🛠 Архітектура та системні вимоги

### Стек технологій
- **Клієнт (Frontend):** React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons, Canvas / SVG рендеринг.
- **Сервер і БД (Backend):** Node.js (v20+), Express, SQLite (`better-sqlite3` у режимі WAL), TypeScript (`tsx` / `esbuild`).
- **Модуль комп'ютерного зору:** Python 3.11+, EasyOCR, OpenCV, PyTorch.
- **Контейнеризація:** Docker та Docker Compose (із постійними томами `./data` та `./logs`).

### Мінімальні системні вимоги (ВМ на Proxmox VE)
| Ресурс | Мінімум | Рекомендовано |
| :--- | :--- | :--- |
| **ОС** | Debian 12 / Ubuntu 22.04+ | Debian 12 (VM Proxmox VE) |
| **vCPU** | 2 ядра | 4 ядра |
| **ОЗП (RAM)** | 2 ГБ | 4 ГБ |
| **Диск** | 10 ГБ SSD | 25 ГБ NVMe |
| **ПЗ** | Docker Engine & Docker Compose | Docker CE v24+, Compose v2.20+ |

---

## 📦 Встановлення (Docker Compose)

### ⚡ Швидкий старт (готовий образ із GHCR — без `git clone`)

Якщо ви хочете розгорнути NetTopo Maps одразу з готового образу в GitHub Container Registry (`ghcr.io/andsyrovatko/s4k-nettopo-maps:latest`) без клонування репозиторію:

```bash
mkdir -p ~/containers/nettopo-maps/data ~/containers/nettopo-maps/logs
cd ~/containers/nettopo-maps
curl -fsSL https://raw.githubusercontent.com/andsyrovatko/s4k-nettopo-maps/main/compose.yaml -o compose.yaml
curl -fsSL https://raw.githubusercontent.com/andsyrovatko/s4k-nettopo-maps/main/.env.example -o .env
# Відредагуйте .env за потреби (TZ, облікові дані, брендування), потім запустіть:
docker compose up -d
```

Щоб оновити контейнер до останнього релізу пізніше:
```bash
docker compose pull && docker compose up -d
```

---

## 🛠️ Повне налаштування та збірка з вихідного коду (Proxmox VE VM / Docker Compose)

Дотримуйтеся цих кроків, якщо вам потрібне повне клонування репозиторію, детальне налаштування `.env` / `.def` шаблонів, робота за зворотним проксі або локальна збірка з вихідного коду.

### Крок 1: Встановлення Docker та Docker Compose
```bash
# Оновлення списків пакетів та встановлення необхідних утиліт
sudo apt-get update && sudo apt-get install -y ca-certificates curl gnupg git

# Встановлення офіційного Docker Engine
curl -fsSL https://get.docker.com | sudo sh

# Перевірка версій
docker --version
docker compose version
```

---

### Крок 2: Клонування репозиторію
Клонуйте NetTopo Maps у вибраний каталог розгортання (наприклад, `~/containers/nettopo-maps`). Якщо ви плануєте використовувати лише готовий образ із GHCR без вихідного коду, достатньо завантажити файли `compose.yaml` та `.env.example`:
```bash
git clone https://github.com/andsyrovatko/s4k-nettopo-maps.git ~/containers/nettopo-maps
cd ~/containers/nettopo-maps
```

> [!NOTE]
> Каталоги `data/` та `logs/` містять службові файли `.gitkeep`. Це гарантує створення структури папок при клонуванні без потрапляння бойових баз даних та паролів у Git.

---

### Крок 3: Налаштування змінних оточення
```bash
cp .env.example .env
nano .env
```
Приклад конфігурації `.env`:
```ini
# Часовий пояс
TZ="Europe/Kyiv"

# Сповіщення на Email (SMTP)
EMAIL_SENDER="maps@yourdomain.com"
EMAIL_TRANSPORT="smtp"
SMTP_HOST="smtp.yourdomain.com"
SMTP_PORT="587"
SMTP_USER="smtp-user"
SMTP_PASS="smtp-secure-password"
SMTP_SECURE="false"

# Інтеграція із Zabbix (опціонально)
ZABBIX_URL="https://zabbix.yourdomain.com"
ZABBIX_TOKEN="ваш_токен_zabbix_api"

# Брендування (White-Label)
APP_NAME="NetTopo Maps"
APP_SHORT_NAME="NM"
APP_SUBTITLE="Network Topology & Monitoring Platform"
ALERT_PREFIX="NetMap"

# Посилання на публічний репозиторій (опціонально)
SHOW_GITHUB_LINK="true"
GITHUB_URL="https://github.com/andsyrovatko/s4k-nettopo-maps"

# Локалізація інтерфейсу
ENABLED_LANGUAGES="EN,UA,RU,PL,ES,DE"
DEFAULT_LANGUAGE="EN" # Початковий fallback, доки користувач не збереже мову у своєму профілі

# Автоматичні резервні копії SQLite (перевизначаються через GUI у Налаштуваннях)
BACKUP_ENABLED="true"
BACKUP_INTERVAL_HOURS="24"
BACKUP_RETENTION_COUNT="7"
```

> **Примітка щодо локалізації:** `UA`, `EN` та `RU` є основними мовами інтерфейсу. Польська (`PL`), іспанська (`ES`) та німецька (`DE`) є експериментальними (beta / community-ready) перекладами інтерфейсу, які можна будь-коли увімкнути або вимкнути через `ENABLED_LANGUAGES` у `.env` (наприклад, `ENABLED_LANGUAGES="UA,EN"`).

---

### Крок 4: Ініціалізація бази даних та хостів (`.def` файли)

1. **База даних застосунку (`data/nettopo.db`):**
   Під час першого запуску сервер автоматично ініціалізує `data/nettopo.db` із шаблону `data/nettopo_maps.json.def` (ручне копіювання не потрібне). Якщо ви оновлюєтеся зі старої JSON-версії (`data/nettopo_maps.json` + `data/maps/*.json`), усі дані — включно з кешем телеметрії портів і мережі (`network_index.json`, `ports_status.json` із `build_index.py`) — атомарно мігрують у `data/nettopo.db` при старті, а вихідні JSON-файли зберігаються як `*.migrated.bak`.
2. **Файл локальної резольвації хостів (`data/hosts.def` — опціонально):**
   ```bash
   cp data/hosts.def data/hosts
   ```
   *Примітка: файл `data/hosts` не є обов'язковим при розгортанні з готового образу GHCR без клонування репозиторію — контейнер запускається та резолвить DNS штатно і без нього. За потреби локального перевизначення імен обладнання скопіюйте `data/hosts.def` або змонтуйте системний `/etc/hosts:/app/data/hosts:ro` через `compose.override.yaml`.*
3. **Формат синхронізації обладнання (`data/equipment.txt` / Telnet / NC):**
   Локальний файл (`data/equipment.txt`) і віддалений вивід Telnet/NC повинні відповідати стандартному формату `/etc/hosts` (`<IP> <hostname>`):
   ```text
   192.168.1.1 ubiquity-unifi-ap2
   10.90.90.94 dlink-dgs1100-10-sw1
   172.20.21.21 mikrotik-hap-h1
   ```

#### 🔑 Облікові дані СуперКористувача за замовчуванням
- **Логін:** `superadmin`
- **Пароль за замовчуванням:** `superadmin`
- **Роль:** `SUPER_ADMIN`

> [!IMPORTANT]
> **Безпека:** Одразу після першого входу змініть стандартний пароль у розділі **«Керування доступом та користувачами»**!

---

### Крок 5: Налаштування мережі Docker (прямий порт або Nginx Proxy Manager)

За замовчуванням у `compose.yaml` одразу ввімкнено прокидання порту `3000:3000` у внутрішній мережі `br-ntm`, тож NetTopo Maps доступний за адресою `http://<IP_ВМ>:3000` одразу після запуску.

Щоб працювати за зворотним проксі (наприклад, **Nginx Proxy Manager**) без публікації порту `3000` на хост:
1. Переконайтеся, що зовнішня мережа створена:
   ```bash
   docker network create br-npm
   ```
2. Створіть файл `compose.override.yaml` поруч із `compose.yaml`, щоб скинути `ports` і підключити мережу `br-npm`:
   ```yaml
   services:
     nettopo-maps:
       ports: !reset []
       networks:
         - br-npm

   networks:
     br-npm:
       external: true
   ```

---

### Крок 6: Запуск контейнера

#### Варіант 1 (Рекомендовано — готовий Docker-образ)
За замовчуванням `compose.yaml` використовує готовий образ із GitHub Container Registry (`ghcr.io/andsyrovatko/s4k-nettopo-maps:latest`). Після клонування репозиторію (або завантаження `compose.yaml` та `.env.example`) і копіювання `.env.example` у `.env` запустіть NetTopo Maps у фоновому режимі:
```bash
docker compose up -d
```

Щоб оновити контейнер до останньої версії образу:
```bash
docker compose pull && docker compose up -d
```

#### Варіант 2 (Збірка з вихідного коду)
Якщо ви хочете збирати образ локально (наприклад, для внесення власних змін у код), розкоментуйте секцію `build:` (`context: .`, `dockerfile: Dockerfile`) у `compose.yaml` — або задайте `build:` у `compose.override.yaml` — та виконайте:
```bash
docker compose up -d --build
```

Під час запуску Docker:
1. Завантажить (або збере) продакшн-образ із Node.js 20, Python-залежностями та зібраним фронтендом/бекендом (ізолювавши `/app/node_modules`).
2. Змонтує `./data` та `./logs` як постійні томи (за потреби dev-монтування `./src`, `./server.ts` або `/etc/hosts` можна додати через `compose.override.yaml`).
3. Запустить веб-сервер на внутрішньому порту `3000`.

---

### Крок 7: Перевірка роботи та керування контейнером

```bash
docker compose ps
docker compose logs -f --tail=100 nettopo-maps
```

> [!NOTE]
> `docker compose logs` відображає лише банер запуску та критичні помилки виконання. Операційні журнали записуються в каталог `./logs/` (`action.log`, `sync.log`, `audit.log`, `ping.log`, `auth.log`), а також доступні для перегляду у веб-інтерфейсі.

> 📖 **Команди для щоденної роботи та оновлення коду:** дивіться у файлі **[`_commands_uk.md`](./_commands_uk.md)** — там описано керування контейнером та швидке застосування змін.

---

## 🛡️ Резервне копіювання та обслуговування

### Автоматичні бекапи SQLite та відновлення через GUI (`SUPER_ADMIN`)
Уся конфігурація, користувачі, групи, пристрої, карти, сесії, IP-списки, журнали та кеш телеметрії портів і мережі (`network_index.json`, `ports_status.json` із `build_index.py`, автоматично мігруються у `*.migrated.bak`) зберігаються в SQLite базі `data/nettopo.db`, а завантажені фонові зображення — у `data/uploads/`:

- **Автоматичні WAL-безпечні копії (`./data/backups/`):** Налаштовуються через `.env` (`BACKUP_ENABLED=true`, `BACKUP_INTERVAL_HOURS=24`, `BACKUP_RETENTION_COUNT=7`) і можуть бути змінені у будь-який момент у **Налаштування -> Резервне копіювання та відновлення БД** (лише `SUPER_ADMIN`). Використовується онлайн-бекап `better-sqlite3` (`db.backup()` у `.tmp` з атомарним перейменуванням) і ротація регулярних файлів `nettopo_*.db` лише після успішного створення нової копії. Кожен файл `nettopo_YYYY-MM-DD_HH-mm-ss.db` є єдиним самодостатнім знімком SQLite (`db.backup()` автоматично об'єднує `nettopo.db` та активні зміни з `-wal` в один `.db` файл, тож окремі `-wal` або `-shm` файли для відновлення не потрібні).
- **Створення та завантаження в один клік:** Кнопки **Створити копію** та **Створити та завантажити** для миттєвого збереження та завантаження `.db` файлу, а також завантаження або видалення існуючих копій зі списку.
- **Безпечне відновлення БД:** Відновлення з наявної копії у `data/backups/` або через завантаження одного `.db` файлу в **Налаштування -> Резервне копіювання та відновлення БД**. Перед підміною робочої бази сервер перевіряє сигнатуру SQLite, виконує `PRAGMA integrity_check` і перевіряє наявність основних таблиць (`maps`, `devices`, `users`), після чого автоматично створює страховий знімок `pre_restore_*.db` і виконує атомарну WAL-безпечну заміну (повертаючи HTTP `503` для запитів на запис під час операції).

> [!NOTE]
> **Що НЕ входить до `.db` бекапів:**
> - Завантажені фонові зображення карт (`data/uploads/`)
> - Конфігурація оточення (`.env`)
> - Локальний файл хостів (`data/hosts`, якщо використовується)
> - Текстові файли журналів (`./logs/`)
>
> Для відновлення самої бази даних через GUI потрібен лише один `.db` файл, тоді як для **повної міграції сервера або аварійного відновлення (disaster recovery)** разом з останнім `.db` знімком необхідно зберегти `data/uploads/` та `.env` (а також `data/hosts`, якщо використовується).

### Повне архівне резервування (SQLite + фонові зображення)
> [!WARNING]
> Уникайте виконання `tar` або `cp` напряму для активної бази SQLite у режимі `WAL` (`data/nettopo.db*`): під час запису частина змін може перебувати в незакомічених сторінках `-wal`/`-shm`, що призведе до неузгодженого або пошкодженого архіву.

Використовуйте або WAL-безпечний знімок із `data/backups/`, або холодну копію після зупинки контейнера:
```bash
# Варіант 1 (рекомендовано, без простою): архівування останнього WAL-безпечного бекапу + зображень
LATEST_DB=$(ls -t data/backups/nettopo_*.db | head -n 1)
tar -czf nettopo_maps_backup_$(date +%Y%m%d_%H%M%S).tar.gz "$LATEST_DB" data/uploads

# Варіант 2 (холодне резервування): спершу зупинити контейнер, заархівувати, потім запустити
docker compose stop nettopo-maps
tar -czf nettopo_maps_backup_$(date +%Y%m%d_%H%M%S).tar.gz data/nettopo.db* data/uploads
docker compose start nettopo-maps
```

### Скидання до заводських налаштувань
```bash
docker compose down
rm -f data/nettopo.db data/nettopo.db-wal data/nettopo.db-shm
docker compose up -d
```

---

## 💻 Локальна розробка (без Docker)

```bash
# 1. Встановлення NPM-пакетів
npm install

# 2. Створення файлу хостів із шаблону (data/nettopo.db ініціалізується автоматично з .def)
cp data/hosts.def data/hosts

# 3. Запуск сервера розробки
npm run dev
```

---

## 📄 Ліцензія

Цей проєкт розповсюджується за ліцензією **Apache License 2.0** — докладніше дивіться у файлі [LICENSE](./LICENSE).

Copyright 2026 Andrii Syrovatko
