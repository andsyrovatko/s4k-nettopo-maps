# NetTopo Maps

<div align="center">

![NetTopo Maps Platform](https://img.shields.io/badge/NetTopo%20Maps-v1.0.0--rc.1-3b82f6?style=for-the-badge&logo=diagram-next&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20+-22c55e?style=for-the-badge&logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?style=for-the-badge&logo=react&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-Ready-2496ed?style=for-the-badge&logo=docker&logoColor=white)
![License](https://img.shields.io/badge/License-Apache--2.0-blue?style=for-the-badge)

**Next-generation network topology, visual mapping, and device infrastructure management platform.**

[English](./README.md) • [Українська](./README_UK.md) • [Container Commands](./_commands.md)

</div>

![NetTopo Maps Interface](./docs/images/screenshot-main.png)

---

# 🌐 English Documentation

> [!IMPORTANT]
> **Release Candidate (`v1.0.0-rc.1`):** NetTopo Maps is actively used in production environments and is now in **Release Candidate** testing ahead of `v1.0.0`. Configuration keys, database schema details, and experimental UI translations (`PL`, `ES`, `DE`) may still receive final refinements before `v1.0.0`. Always back up `data/` before upgrading.

## 🌟 Overview

**NetTopo Maps** is a high-performance network topology visualization and device monitoring platform designed for system administrators, NOC engineers, and network operators. It combines an interactive vector/canvas network diagram editor with real-time ICMP/SNMP telemetry, Zabbix integration, per-category role-based access control (RBAC), passive GPON/FTTH modeling, and automated MikroTik The Dude map import powered by Computer Vision and OCR.

## 🚀 Live Demo

Try **NetTopo Maps** directly in your browser without installation:

- **Demo URL:** [https://maps.syr4ok.top](https://maps.syr4ok.top)
- **Credentials:** `superadmin` / `superadmin` *(or `operator` / `operator` for read-only mode)*
- **Note:** Runs in sandboxed `DEMO_MODE=true` with simulated network topology, GPON splitters, and live telemetry events.

### Key Capabilities
- 🗺️ **Interactive Canvas & Vector Maps:** Hierarchical categories and submaps, dynamic link status, port/medium badges, multi-tile floorplan background repeater, and custom zones/annotations.
- 🔌 **GPON / Passive Optic & UPS Modeling:** Dedicated passive optical elements (`Splitters 1:2–1:64`, `PON-BOX`, `FOB`) with directional `IN`/`OUT` port anchors, unmanaged switches, and UPS autonomy calculations.
- 🤖 **Automated "The Dude" Import:** Native vector SVG parsing and intelligent raster OCR recognition (EasyOCR + OpenCV) with automatic switch database catalog matching.
- ⚡ **Real-Time Telemetry:** Background ping daemon, link state tracking, port state inspection, and Zabbix API integration.
- 👥 **Per-Category Access Control (RBAC):** Hierarchical user groups and map categories (`SUPER_ADMIN`, `ADMIN`, `MAPS_ADMIN`, `MAPS_OPERATOR`, `GROUP_MANAGER`, `GROUP_VIEWER`) with strict per-category `RW` / `RO` resolution and per-user canvas preferences (`Edit: Locked/Allowed`, per-map `Auto/Light/Dark` node theme).
- 🔔 **Alerting & Notifications:** Configurable email (SMTP / Sendmail) and Telegram bot alerts (system logs and Email/Telegram alert notifications are standardized in English regardless of the UI language).
- 💾 **Reliable SQLite Storage (`WAL` mode) & Automated Backups:** Embedded transactional SQLite database (`data/nettopo.db` via `better-sqlite3`) with automatic one-time JSON migration, scheduled WAL-safe backups in `data/backups/`, one-click Backup & Download, validated GUI restore with automatic `pre_restore_*.db` snapshots, and `DEMO_MODE` in-memory isolation.

---

## 🛠 System Architecture & Requirements

### Technology Stack
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons, Canvas & SVG Renderers.
- **Backend & Storage:** Node.js (v20+), Express, SQLite (`better-sqlite3` in WAL mode), TypeScript (`tsx` / `esbuild`).
- **Vision & OCR Service:** Python 3.11+, EasyOCR, OpenCV, PyTorch.
- **Containerization:** Docker & Docker Compose (persistent `./data` and `./logs` volumes).

### Minimum System Requirements (PVE VM)
| Resource | Minimum | Recommended |
| :--- | :--- | :--- |
| **OS** | Debian 12 / Ubuntu 22.04+ | Debian 12 (Proxmox VE VM) |
| **vCPU** | 2 Cores | 4 Cores |
| **RAM** | 2 GB | 4 GB |
| **Storage** | 10 GB SSD | 25 GB NVMe |
| **Software** | Docker Engine & Docker Compose | Docker CE v24+, Compose v2.20+ |

---

## 📦 Installation Guide (Docker Compose)

### ⚡ Quick Start (Pre-built GHCR Image — No Git Clone Required)

If you want to deploy NetTopo Maps immediately using the pre-built image from GitHub Container Registry (`ghcr.io/andsyrovatko/s4k-nettopo-maps:latest`) without cloning the repository:

```bash
mkdir -p ~/containers/nettopo-maps/data ~/containers/nettopo-maps/logs
cd ~/containers/nettopo-maps
curl -fsSL https://raw.githubusercontent.com/andsyrovatko/s4k-nettopo-maps/main/compose.yaml -o compose.yaml
curl -fsSL https://raw.githubusercontent.com/andsyrovatko/s4k-nettopo-maps/main/.env.example -o .env
# Edit .env as needed (TZ, credentials, branding), then start:
docker compose up -d
```

To update to the latest pre-built release later:
```bash
docker compose pull && docker compose up -d
```

---

## 🛠️ Full Setup & Building from Source (Proxmox VE VM / Docker Compose)

Follow these steps if you want a full repository checkout, custom `.env` / `.def` templates, reverse proxy overrides, or local source builds.

### Step 1: Install Docker & Docker Compose
Ensure Docker Engine and the Compose plugin are installed on your host VM:
```bash
# Update repositories and install prerequisites
sudo apt-get update && sudo apt-get install -y ca-certificates curl gnupg git

# Install Docker Engine (if not already installed)
curl -fsSL https://get.docker.com | sudo sh

# Verify installation
docker --version
docker compose version
```

---

### Step 2: Clone the Repository
Clone NetTopo Maps into your chosen deployment directory (e.g., `~/containers/nettopo-maps` or `/opt/nettopo-maps`). If you only want to run the pre-built GHCR image without the source tree, you can alternatively download just `compose.yaml` and `.env.example` into your deployment directory:
```bash
git clone https://github.com/andsyrovatko/s4k-nettopo-maps.git ~/containers/nettopo-maps
cd ~/containers/nettopo-maps
```

> [!NOTE]
> The repository includes tracked `.gitkeep` files inside `data/` and `logs/`. This ensures the directory structure exists upon checkout without committing sensitive production databases, IP whitelists, or user passwords.

---

### Step 3: Configure Environment Variables
Create your local environment file from the provided template:
```bash
cp .env.example .env
```
Open `.env` in your preferred editor (e.g., `nano .env`) and adjust settings as required:
```ini
# Timezone
TZ="Europe/Kyiv"

# Outgoing Email Alerts (SMTP)
EMAIL_SENDER="maps@yourdomain.com"
EMAIL_TRANSPORT="smtp"
SMTP_HOST="smtp.yourdomain.com"
SMTP_PORT="587"
SMTP_USER="smtp-user"
SMTP_PASS="smtp-secure-password"
SMTP_SECURE="false"

# Zabbix Integration (Optional)
ZABBIX_URL="https://zabbix.yourdomain.com"
ZABBIX_TOKEN="your_read_only_zabbix_api_token"

# White-Label Branding
APP_NAME="NetTopo Maps"
APP_SHORT_NAME="NM"
APP_SUBTITLE="Network Topology & Monitoring Platform"
ALERT_PREFIX="NetMap"

# Public Repository Link (Optional)
SHOW_GITHUB_LINK="true"
GITHUB_URL="https://github.com/andsyrovatko/s4k-nettopo-maps"

# UI Localization
ENABLED_LANGUAGES="EN,UA,RU,PL,ES,DE"
DEFAULT_LANGUAGE="EN" # Initial fallback before a user saves their personal language preference

# Automated SQLite Backups (GUI overrides in Settings take precedence)
BACKUP_ENABLED="true"
BACKUP_INTERVAL_HOURS="24"
BACKUP_RETENTION_COUNT="7"
```

> **Localization Note:** `UA`, `EN`, and `RU` are primary UI languages. Polish (`PL`), Spanish (`ES`), and German (`DE`) are experimental (beta/community-ready) UI translations that can be enabled or disabled at any time via `ENABLED_LANGUAGES` in `.env` (for example, `ENABLED_LANGUAGES="UA,EN"`).

---

### Step 4: Initialize Configuration & Database Templates (`.def` files)

For a fresh installation, sensitive production files (`data/nettopo.db*`, `data/hosts`) are git-ignored. Official `.def` template files are provided to bootstrap the environment:

1. **Application Database (`data/nettopo.db`):**
   On first startup, the server automatically initializes `data/nettopo.db` from `data/nettopo_maps.json.def` (no manual copy needed). If you are upgrading from an older flat-JSON version (`data/nettopo_maps.json` + `data/maps/*.json`), all data—including the port/network telemetry cache (`network_index.json`, `ports_status.json` from `build_index.py`)—is migrated atomically into `data/nettopo.db` on boot and legacy JSON files are preserved as `*.migrated.bak`.
2. **Local Host Resolution File (`data/hosts.def` — Optional):**
   ```bash
   cp data/hosts.def data/hosts
   ```
   *Note: `data/hosts` is optional when deploying via the pre-built GHCR image without cloning the repository—the container starts and resolves DNS normally without it. If you want local hostname overrides, you can copy `data/hosts.def` or mount `/etc/hosts:/app/data/hosts:ro` in `compose.override.yaml`.*
3. **Equipment Sync Format (`data/equipment.txt` / Telnet / NC):**
   Both the local sync file (`data/equipment.txt`) and remote Telnet/NC equipment sync output must follow the standard `/etc/hosts` format (`<IP> <hostname>`):
   ```text
   192.168.1.1 ubiquity-unifi-ap2
   10.90.90.94 dlink-dgs1100-10-sw1
   172.20.21.21 mikrotik-hap-h1
   ```

#### 🔑 Default SuperAdministrator Credentials
The seed database contains a pre-configured SuperUser:
- **Username:** `superadmin`
- **Default Password:** `superadmin`
- **Role:** `SUPER_ADMIN` (Full administrative privileges)

> [!IMPORTANT]
> **Security Warning:** Change the default password immediately after your first login via **Settings -> Access & User Management**!

---

### Step 5: Network Setup (Standalone Port or Reverse Proxy)

By default, `compose.yaml` exposes standalone port `3000:3000` out of the box on the internal bridge network (`br-ntm`), so NetTopo Maps is immediately accessible at `http://<VM_IP>:3000`.

To run behind a reverse proxy (e.g., **Nginx Proxy Manager**) without exposing port `3000` directly on the host:
1. Ensure the external proxy network exists:
   ```bash
   docker network create br-npm
   ```
2. Create a `compose.override.yaml` file next to `compose.yaml` to reset `ports` and attach `br-npm`:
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

### Step 6: Launch the Stack

#### Option 1 (Recommended — Pre-built Docker Image)
By default, `compose.yaml` pulls the pre-built image from GitHub Container Registry (`ghcr.io/andsyrovatko/s4k-nettopo-maps:latest`). After cloning the repository (or downloading `compose.yaml` and `.env.example`) and copying `.env.example` to `.env`, start NetTopo Maps in detached mode:
```bash
docker compose up -d
```

To update to the latest pre-built image later:
```bash
docker compose pull && docker compose up -d
```

#### Option 2 (Build from Source)
If you prefer to build the image locally (for example, to customize the source code), uncomment the `build:` block (`context: .`, `dockerfile: Dockerfile`) in `compose.yaml`—or configure `build:` in `compose.override.yaml`—and run:
```bash
docker compose up -d --build
```

Docker will:
1. Pull (or build) the production image with Node.js 20, Python OCR dependencies, and the compiled frontend/backend bundle (`node_modules` isolated inside `/app/node_modules`).
2. Mount `./data` and `./logs` as persistent volumes (optional dev bind-mounts such as `./src`, `./server.ts`, or `/etc/hosts` can be added via `compose.override.yaml`).
3. Start the application service on internal port `3000`.

---

### Step 7: Verify Installation & Logs

Check container status and startup logs:
```bash
docker compose ps
docker compose logs -f --tail=100 nettopo-maps
```

> [!NOTE]
> `docker compose logs` only shows the startup banner and critical runtime errors. Operational logs are written to `./logs/` (`action.log`, `sync.log`, `audit.log`, `ping.log`, `auth.log`) and can also be viewed in the web UI.

> 📖 **Day-to-Day Container Operations:** See **[`_commands.md`](./_commands.md)** for fast frontend rebuilds (`npm run build` without rebuilding the Docker image), backend reloads, and diagnostics.

---

## 🛡️ Backup & Maintenance

### Automated SQLite Backups & GUI Restore (`SUPER_ADMIN`)
All configuration, users, groups, devices, maps, sessions, IP lists, logs, and the port/network telemetry cache (`network_index.json`, `ports_status.json` from `build_index.py`, auto-migrated to `*.migrated.bak`) reside in `data/nettopo.db`, while uploaded background images reside in `data/uploads/`:

- **Automated WAL-Safe Backups (`./data/backups/`):** Configured via `.env` defaults (`BACKUP_ENABLED=true`, `BACKUP_INTERVAL_HOURS=24`, `BACKUP_RETENTION_COUNT=7`) and overridable anytime in **Settings -> Database Backups & Restore** (`SUPER_ADMIN` only). Uses `better-sqlite3` online `db.backup()` (`.tmp` + atomic rename) and rotates regular `nettopo_*.db` files only after a new backup succeeds. Each `nettopo_YYYY-MM-DD_HH-mm-ss.db` file is a single, self-contained SQLite snapshot (`db.backup()` automatically merges `nettopo.db` and active `-wal` changes into one `.db` file, so no separate `-wal` or `-shm` files are needed to restore).
- **One-Click Backup & Download:** Create an immediate server-side backup (`Backup Now`) or create and immediately download the `.db` file (`Backup & Download`), plus download or delete existing backups from the GUI.
- **Safe Database Restore:** Restore from any existing backup in `data/backups/` or by uploading a single `.db` file in **Settings -> Database Backups & Restore**. Before touching the live database, the server validates the SQLite header, runs `PRAGMA integrity_check`, and checks core tables (`maps`, `devices`, `users`), then creates an automatic `pre_restore_*.db` safety snapshot and performs an atomic WAL-safe swap (returning HTTP `503` to write requests during the swap).

> [!NOTE]
> **What is excluded from `.db` backups:**
> - Uploaded map background images (`data/uploads/`)
> - Environment configuration (`.env`)
> - Local hosts file (`data/hosts`, if used)
> - Plaintext log files (`./logs/`)
>
> Restoring the database alone only requires a single `.db` file via the GUI, whereas a **full server migration or disaster recovery** requires backing up `data/uploads/` and `.env` (plus `data/hosts` if used) alongside the latest `.db` snapshot.

### Full Archive Backup (SQLite + Uploaded Backgrounds)
> [!WARNING]
> Avoid running `tar` or `cp` directly on a live SQLite database in `WAL` mode (`data/nettopo.db*`): active writes and uncommitted `-wal`/`-shm` pages can produce an inconsistent or corrupted archive.

Use either a WAL-safe snapshot from `data/backups/` or a cold backup with the container stopped:
```bash
# Option 1 (Recommended, zero downtime): Archive the latest WAL-safe backup + uploaded images
LATEST_DB=$(ls -t data/backups/nettopo_*.db | head -n 1)
tar -czf nettopo_maps_backup_$(date +%Y%m%d_%H%M%S).tar.gz "$LATEST_DB" data/uploads

# Option 2 (Cold backup): Stop the container first, archive, then start again
docker compose stop nettopo-maps
tar -czf nettopo_maps_backup_$(date +%Y%m%d_%H%M%S).tar.gz data/nettopo.db* data/uploads
docker compose start nettopo-maps
```

### Resetting to Factory Defaults
```bash
docker compose down
rm -f data/nettopo.db data/nettopo.db-wal data/nettopo.db-shm
docker compose up -d
```

---

## 💻 Local Development (without Docker)

```bash
# 1. Install dependencies
npm install

# 2. Copy hosts template if not present (data/nettopo.db bootstraps automatically from .def)
cp data/hosts.def data/hosts

# 3. Start development server with hot-reload
npm run dev
```

---

## 📄 License

This project is licensed under the **Apache License 2.0** — see the [LICENSE](./LICENSE) file for details.

Copyright 2026 Andrii Syrovatko
