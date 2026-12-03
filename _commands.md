# 🐳 `nettopo-maps` Container Operations Cheat Sheet

> [!NOTE]
> **Standalone vs. Bind-Mount Mode:**
> - **Default `compose.yaml` (standalone):** Only `./data` and `./logs` are mounted as persistent volumes. Any source code changes require rebuilding the image via `docker compose up -d --build nettopo-maps`.
> - **Development mode (`compose.override.yaml`):** When source files (`./src`, `./server.ts`, `./services`, `./index.html`, `./vite.config.ts`, `./tsconfig.json`) are bind-mounted via `compose.override.yaml`, you can use fast in-container rebuilds (`docker compose exec nettopo-maps npm run build`) and `--force-recreate` restarts without rebuilding the Docker image.

All commands are executed from the project root directory (`~/containers/nettopo-maps`).

---

## ⚡ Quick Command Reference

| 🎨 Change Type | 📋 Modified Files | 💻 Command to Run | ⚙️ What Happens Under the Hood |
| :--- | :--- | :--- | :--- |
| **Pre-built GHCR Image (`compose.yaml` default)** | Pulling the latest public release without building locally | `docker compose pull && docker compose up -d` | Pulls the latest image from `ghcr.io/andsyrovatko/s4k-nettopo-maps:latest` and recreates the container while preserving `./data` and `./logs`. |
| **Default standalone `compose.yaml` (source build)** | Any code, config, or dependency change without source bind-mounts (with `build:` uncommented) | `docker compose up -d --build nettopo-maps` | Rebuilds the production Docker image (`npm run build`) and recreates the container cleanly. |
| **Frontend only** *(bind-mounted)* | `src/...`, `index.html`, translations `src/locales/*`, styles, components | `docker compose exec nettopo-maps npm run build` | Vite rebuilds `dist/` inside the running container (~15s), and `server.ts` serves the new bundle immediately without restarting. |
| **Backend / Python** *(bind-mounted)* | `server.ts`, `services/...`, `build_index.py` | `docker compose up -d --force-recreate nettopo-maps` | Recreates the container in ~1–2s (without rebuilding the image), restarts Node/Python processes, and picks up the new `inode` of mounted files. |
| **Frontend + Backend** *(bind-mounted)* | Simultaneous edits in `src/...` and `server.ts` / API | `docker compose exec nettopo-maps npm run build && docker compose up -d --force-recreate nettopo-maps` | Rebuilds the frontend bundle first, then restarts the server with the updated API. |
| **Dependencies / Docker** | `package.json`, `package-lock.json`, `requirements.txt`, `Dockerfile`, `compose.yaml` | `docker compose up -d --build nettopo-maps` | Full image rebuild (required when adding npm/pip packages or changing container configuration). |

---

## 🛠️ Useful Diagnostic Commands

### Type Checking & Diagnostics

* **Run TypeScript type check (no emit):**

```bash
docker compose exec nettopo-maps npm run lint
```

* **Follow live container logs:**

```bash
docker compose logs -f --tail=100 nettopo-maps
```

* **Check container status & resource usage:**

```bash
docker stats nettopo-maps --no-stream
```

---

## 🤖 Verification Template for AI Agents (Antigravity IDE)

When using AI coding assistants for local bind-mounted testing, append this snippet to prompts to apply changes without unnecessary full image rebuilds:

```text
- Run `docker compose exec nettopo-maps npm run build` (and `docker compose up -d --force-recreate nettopo-maps` if `server.ts` or Python scripts were modified) and verify exit code `0`.
```
