#!/usr/bin/env python3
import json
import os
import re
import sqlite3
import sys
import requests

# --- PATHS ---
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
IGNORE_FILE = os.path.join(BASE_DIR, "ignore_rules.json")
ENV_FILE = os.path.join(BASE_DIR, ".env")


def resolve_sqlite_db_path():
    """Resolves the SQLite database path."""
    env_sqlite = (os.environ.get("SQLITE_DB_FILE") or "").strip()
    if env_sqlite:
        return env_sqlite if os.path.isabs(env_sqlite) else os.path.abspath(os.path.join(BASE_DIR, env_sqlite))
    return os.path.join(DATA_DIR, "nettopo.db")


def resolve_db_file_path():
    """Resolves the legacy JSON database path (fallback if SQLite DB does not exist)."""
    env_db_file = (os.environ.get("DB_FILE") or "").strip()
    if env_db_file:
        return env_db_file if os.path.isabs(env_db_file) else os.path.abspath(os.path.join(BASE_DIR, env_db_file))
    env_db_filename = (os.environ.get("DB_FILENAME") or "").strip()
    if env_db_filename:
        return os.path.join(DATA_DIR, env_db_filename)
    return os.path.join(DATA_DIR, "nettopo_maps.json")


SQLITE_DB_FILE = resolve_sqlite_db_path()
DB_FILE = resolve_db_file_path()

os.makedirs(DATA_DIR, exist_ok=True)


def load_env():
    """Reads environment variables from .env file or system environment."""
    env = {}
    if os.path.exists(ENV_FILE):
        try:
            with open(ENV_FILE, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#"):
                        continue
                    if "=" in line:
                        k, v = line.split("=", 1)
                        k = k.strip()
                        v = v.strip().strip('"').strip("'")
                        env[k] = v
        except Exception as e:
            print(f"[!] Warning reading .env: {e}")

    zabbix_url = (env.get("ZABBIX_URL") or os.environ.get("ZABBIX_URL", "")).strip()
    zabbix_token = (env.get("ZABBIX_TOKEN") or os.environ.get("ZABBIX_TOKEN", "")).strip()
    return zabbix_url.rstrip("/"), zabbix_token


def load_ignore_rules():
    """Reads ignore prefixes, interface rules, and dynamically disabled devices."""
    host_prefixes = []
    ignore_ifaces = []
    dynamic_ignore_devices = set()

    if os.path.exists(IGNORE_FILE):
        try:
            with open(IGNORE_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                host_prefixes = data.get("ignore_host_prefixes", [])
                ignore_ifaces = data.get("ignore_interfaces", [])
        except Exception as e:
            print(f"[!] Error reading {IGNORE_FILE}: {e}")

    # Read dynamically disabled devices from SQLite (or JSON fallback)
    if os.path.exists(SQLITE_DB_FILE):
        try:
            conn = sqlite3.connect(f"file:{SQLITE_DB_FILE}?mode=ro", uri=True, timeout=5.0)
            try:
                cur = conn.execute("SELECT name, ip FROM devices WHERE disable_port_monitoring = 1")
                for name, ip in cur.fetchall():
                    if name:
                        dynamic_ignore_devices.add(str(name).lower().strip())
                    if ip:
                        dynamic_ignore_devices.add(str(ip).strip())
            finally:
                conn.close()
        except Exception as e:
            print(f"[!] Warning reading {SQLITE_DB_FILE}: {e}")
    elif os.path.exists(DB_FILE):
        try:
            with open(DB_FILE, "r", encoding="utf-8") as f:
                db = json.load(f)
                for dev in db.get("devices", []):
                    if dev.get("disablePortMonitoring") is True:
                        if dev.get("name"):
                            dynamic_ignore_devices.add(dev["name"].lower().strip())
                        if dev.get("ip"):
                            dynamic_ignore_devices.add(dev["ip"].strip())
        except Exception as e:
            print(f"[!] Warning reading {DB_FILE}: {e}")

    return host_prefixes, ignore_ifaces, dynamic_ignore_devices


def format_speed(bps):
    """Format speed in bps to human readable string (bps, kbps, Mbps, Gbps)."""
    try:
        val = float(bps)
    except (ValueError, TypeError):
        return "0 bps", 0
    if val <= 0:
        return "0 bps", 0
    if val >= 1_000_000_000:
        return f"{val / 1_000_000_000:.1f} Gbps", val
    if val >= 1_000_000:
        return f"{val / 1_000_000:.1f} Mbps", val
    if val >= 1_000:
        return f"{val / 1_000:.0f} kbps", val
    return f"{int(val)} bps", val


def natural_sort_key(s):
    """Sort strings containing numbers naturally: port 2 comes before port 10."""
    return [int(text) if text.isdigit() else text.lower() for text in re.split(r"(\d+)", s)]


def extract_switch_identifiers(raw_name):
    """
    Given 'ES sw-core-01 (192.0.2.10)', extracts:
    - clean_name: 'sw-core-01'
    - ip: '192.0.2.10'
    """
    ip = None
    s = raw_name.strip()
    m = re.search(r'\(([\d]{1,3}(?:\.[\d]{1,3}){3})\)', s)
    if m:
        ip = m.group(1)
        s = s[:m.start()].strip()
    
    tokens = s.split()
    clean_name = tokens[-1] if tokens else s
    return clean_name, ip


import threading
import concurrent.futures

class ZabbixClient:
    def __init__(self, url, token):
        self.url = f"{url}/api_jsonrpc.php" if not url.endswith("api_jsonrpc.php") else url
        self.token = token
        self.session = requests.Session()
        adapter = requests.adapters.HTTPAdapter(pool_connections=35, pool_maxsize=35, max_retries=2)
        self.session.mount("https://", adapter)
        self.session.mount("http://", adapter)
        self.session.headers.update({
            "Content-Type": "application/json-rpc",
            "User-Agent": "TopologyMapsPortCollector/1.0"
        })
        self.req_id = 1
        self.lock = threading.Lock()

    def call(self, method, params=None):
        with self.lock:
            req_id = self.req_id
            self.req_id += 1

        payload = {
            "jsonrpc": "2.0",
            "method": method,
            "params": params or {},
            "id": req_id
        }
        # Zabbix requires that apiinfo.version is called WITHOUT the "auth" parameter
        if method not in ("apiinfo.version", "user.login", "user.checkAuthentication") and self.token:
            payload["auth"] = self.token

        resp = self.session.post(self.url, json=payload, timeout=60)
        resp.raise_for_status()
        data = resp.json()
        if "error" in data:
            raise RuntimeError(f"Zabbix API Error: {data['error'].get('data') or data['error'].get('message')}")
        return data.get("result", [])


def main():
    zabbix_url, zabbix_token = load_env()
    if not zabbix_url or not zabbix_token:
        print("[*] Zabbix integration is disabled (ZABBIX_URL or ZABBIX_TOKEN not configured). Exiting.")
        sys.exit(0)

    host_prefixes, ignore_ifaces, dynamic_ignore_devices = load_ignore_rules()
    print(f"[*] Connecting to Zabbix API: {zabbix_url}")
    print(f"[*] Loaded {len(host_prefixes)} ignore prefixes, {len(ignore_ifaces)} ignore interfaces, {len(dynamic_ignore_devices)} dynamically ignored devices.")

    client = ZabbixClient(zabbix_url, zabbix_token)
    try:
        version = client.call("apiinfo.version")
        print(f"[+] Connected to Zabbix API v{version}")
    except Exception as e:
        print(f"[-] Authorization/connection failed: {e}")
        sys.exit(1)

    # 1. Search for 'Switches' host group to drastically speed up collection (2-4x speedup)
    print("[*] Looking up 'Switches' host group in Zabbix...")
    group_ids = []
    try:
        switch_groups = client.call("hostgroup.get", {
            "output": ["groupid", "name"],
            "search": {"name": "Switches"},
            "searchWildcardsEnabled": True
        })
        if switch_groups:
            group_ids = [g["groupid"] for g in switch_groups]
            print(f"[+] Found {len(group_ids)} host group(s) matching 'Switches': {[g['name'] for g in switch_groups]}")
        else:
            print("[*] 'Switches' group not found by search, will collect all monitored hosts.")
    except Exception as e:
        print(f"    [!] Note checking hostgroup: {e}")

    host_params = {
        "output": ["hostid", "host", "name"],
        "monitored": True
    }
    if group_ids:
        host_params["groupids"] = group_ids

    print("[*] Fetching switches list from Zabbix...")
    try:
        raw_hosts = client.call("host.get", host_params)
        if not raw_hosts and group_ids:
            print("[!] 'Switches' group returned 0 hosts, falling back to all monitored hosts...")
            host_params.pop("groupids", None)
            raw_hosts = client.call("host.get", host_params)
    except Exception as e:
        print(f"[-] host.get failed: {e}")
        sys.exit(1)

    # Filter out ignored hosts before querying items (massive performance boost)
    active_hosts = []
    host_map = {}
    for h in raw_hosts:
        vname = h.get("name") or h.get("host") or ""
        tname = h.get("host") or ""
        if any(vname.startswith(p) or tname.startswith(p) for p in host_prefixes):
            continue
        if vname.lower().strip() in dynamic_ignore_devices or tname.lower().strip() in dynamic_ignore_devices:
            continue
        active_hosts.append(h)
        host_map[h["hostid"]] = h

    print(f"[+] Discovered {len(raw_hosts)} hosts. After ignore rules: {len(active_hosts)} active switches to collect.")

    # Chunk into batches of 25 hosts to use database indexes and avoid table-scan timeouts
    batch_size = 25
    batches = [active_hosts[i:i + batch_size] for i in range(0, len(active_hosts), batch_size)]
    print(f"[*] Collecting network interfaces in parallel across {len(batches)} batches (14 workers)...")

    items = []

    def fetch_batch(b_hosts):
        hids = [h["hostid"] for h in b_hosts]
        try:
            return client.call("item.get", {
                "output": ["itemid", "hostid", "name", "key_", "lastvalue", "prevvalue", "units", "value_type"],
                "hostids": hids,
                "search": {"name": "Interface"},
                "monitored": True
            })
        except Exception as err:
            print(f"    [!] Batch warning ({err}). Retrying hosts individually...")
            fallback_items = []
            for hid in hids:
                try:
                    fallback_items.extend(client.call("item.get", {
                        "output": ["itemid", "hostid", "name", "key_", "lastvalue", "prevvalue", "units", "value_type"],
                        "hostids": [hid],
                        "search": {"name": "Interface"},
                        "monitored": True
                    }))
                except Exception:
                    pass
            return fallback_items

    completed_batches = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=14) as executor:
        future_to_batch = {executor.submit(fetch_batch, b): b for b in batches}
        for future in concurrent.futures.as_completed(future_to_batch):
            batch_res = future.result()
            items.extend(batch_res)
            completed_batches += 1
            if completed_batches % 5 == 0 or completed_batches == len(batches):
                print(f"  [>] Progress: {completed_batches}/{len(batches)} batches complete ({len(items)} items collected)...")

    print(f"[+] Total {len(items)} interface items collected. Parsing metrics...")

    # Group items by (host, iface_key/port)
    # hosts_ports[host_name][port_identifier] = { ...metrics... }
    hosts_ports = {}
    network_index = [{
        "desc": "Type descr here...",
        "host": "NONE",
        "port": "NONE"
    }]

    skipped_count = 0

    for item in items:
        host_info = host_map.get(item.get("hostid"))
        if not host_info:
            continue
        visible_host = host_info.get("name") or host_info.get("host")
        host_technical = host_info.get("host", "")

        # Filter 1: Check host prefix
        if any(visible_host.startswith(p) for p in host_prefixes) or any(host_technical.startswith(p) for p in host_prefixes):
            skipped_count += 1
            continue

        # Filter 2: Check dynamically ignored devices from Topology Maps
        if visible_host.lower().strip() in dynamic_ignore_devices or host_technical.lower().strip() in dynamic_ignore_devices:
            skipped_count += 1
            continue

        item_name = item.get("name", "")
        if not item_name.startswith("Interface "):
            continue

        # Parse interface raw name
        try:
            raw_iface = item_name.replace("Interface ", "").split(":")[0].strip()
        except Exception:
            continue

        # Filter 3: Check system/ignored interfaces
        if any(raw_iface.lower().startswith(i.lower()) for i in ignore_ifaces):
            skipped_count += 1
            continue

        # Parse port number and description
        if "(" in raw_iface and ")" in raw_iface:
            port_num = raw_iface.split("(")[0].strip()
            desc = raw_iface.split("(")[1].split(")")[0].strip()
        else:
            port_num = raw_iface
            desc = ""

        if visible_host not in hosts_ports:
            hosts_ports[visible_host] = {}

        if raw_iface not in hosts_ports[visible_host]:
            hosts_ports[visible_host][raw_iface] = {
                "num": port_num,
                "rawIface": raw_iface,
                "description": desc or "-",
                "status": "DOWN",
                "adminStatus": "UP",
                "speedDuplex": "-",
                "speedBps": 0,
                "duplex": "-",
                "inSpeed": "0 bps",
                "inSpeedBps": 0,
                "outSpeed": "0 bps",
                "outSpeedBps": 0,
                "crcErrors": 0,
                "crcGrowth": False
            }

        entry = hosts_ports[visible_host][raw_iface]
        sub_name = item_name.split(":", 1)[1].strip() if ":" in item_name else ""
        last_val = str(item.get("lastvalue", "")).strip()

        # Operational status (1 = UP, 2 = DOWN)
        if "Operational status" in sub_name:
            if last_val == "1" or "up" in last_val.lower():
                if entry["status"] != "ADM.DOWN":
                    entry["status"] = "UP"
            elif last_val == "2" or "down" in last_val.lower():
                if entry["status"] != "ADM.DOWN":
                    entry["status"] = "DOWN"

        # Administrative status (2 = DOWN -> ADM.DOWN)
        elif "Administrative status" in sub_name:
            if last_val == "2" or "down" in last_val.lower():
                entry["adminStatus"] = "DOWN"
                entry["status"] = "ADM.DOWN"
            elif last_val == "1" or "up" in last_val.lower():
                entry["adminStatus"] = "UP"

        # Speed
        elif "Speed" in sub_name or "speed" in sub_name.lower():
            try:
                spd_val = float(last_val)
                entry["speedBps"] = spd_val
                if spd_val >= 10_000_000_000:
                    spd_text = "10 Gbps"
                elif spd_val >= 1_000_000_000:
                    spd_text = "1 Gbps"
                elif spd_val >= 100_000_000:
                    spd_text = "100 Mbps"
                elif spd_val >= 10_000_000:
                    spd_text = "10 Mbps"
                elif spd_val > 0:
                    spd_text = f"{int(spd_val / 1_000_000)} Mbps"
                else:
                    spd_text = "-"
                entry["speedText"] = spd_text
            except (ValueError, TypeError):
                pass

        # Duplex
        elif "Duplex" in sub_name or "duplex" in sub_name.lower():
            if last_val == "2" or "full" in last_val.lower():
                entry["duplex"] = "Full"
            elif last_val == "1" or "half" in last_val.lower():
                entry["duplex"] = "Half"

        # Bits received (IN)
        elif "Bits received" in sub_name:
            formatted, bps = format_speed(last_val)
            entry["inSpeed"] = formatted
            entry["inSpeedBps"] = bps
            # If high traffic observed and status was down/unknown, mark as UP
            if bps > 1000 and entry["status"] != "ADM.DOWN":
                entry["status"] = "UP"

        # Bits sent (OUT)
        elif "Bits sent" in sub_name:
            formatted, bps = format_speed(last_val)
            entry["outSpeed"] = formatted
            entry["outSpeedBps"] = bps
            if bps > 1000 and entry["status"] != "ADM.DOWN":
                entry["status"] = "UP"

        # CRC / Packet errors
        elif "errors" in sub_name.lower() or "crc" in sub_name.lower():
            try:
                err_val = int(float(last_val))
                prev_val = int(float(item.get("prevvalue", 0) or 0))
                entry["crcErrors"] = err_val
                entry["crcGrowth"] = (err_val > prev_val) and (prev_val > 0)
            except (ValueError, TypeError):
                pass

    # Assemble and format final ports list per host
    final_hosts_data = {}
    aliases_map = {}

    for host, p_map in hosts_ports.items():
        port_list = list(p_map.values())
        # Sort ports naturally by port number
        port_list.sort(key=lambda p: natural_sort_key(p["num"]))

        for p in port_list:
            spd = p.get("speedText", "-")
            dpx = p.get("duplex", "")
            if spd != "-" and dpx and dpx != "-":
                p["speedDuplex"] = f"{spd} {dpx}"
            elif spd != "-":
                p["speedDuplex"] = spd
            else:
                p["speedDuplex"] = "-"

            # Also feed network_index
            display_text = f"{p['description']} [{host} -> {p['num']}]" if p['description'] != "-" else f"No Desc [{host} -> {p['num']}]"
            network_index.append({
                "desc": display_text,
                "host": host,
                "port": p["rawIface"]
            })

        # Save under exact raw Zabbix host name
        final_hosts_data[host] = port_list

        # ALSO index directly under cleaned switch name and extracted IP (for instant match in Topology Maps)
        clean_name, ip = extract_switch_identifiers(host)
        if clean_name and clean_name != host:
            aliases_map[clean_name.lower()] = host
            if clean_name not in final_hosts_data:
                final_hosts_data[clean_name] = port_list
        if ip:
            aliases_map[ip] = host
            if ip not in final_hosts_data:
                final_hosts_data[ip] = port_list

    from datetime import datetime, timezone
    updated_at = datetime.now(timezone.utc).isoformat()
    output_payload = {
        "updatedAt": updated_at,
        "hostsCount": len(hosts_ports),
        "aliases": aliases_map,
        "hosts": final_hosts_data
    }

    save_telemetry_to_sqlite(output_payload, network_index, updated_at)
    print(f"[✔] Successfully saved ports data for {len(final_hosts_data)} hosts and {len(network_index)} network index entries to {SQLITE_DB_FILE}")


def save_telemetry_to_sqlite(ports_status_payload, network_index_payload, updated_at):
    """Persists ports_status and network_index payloads into SQLite telemetry_cache in a single transaction."""
    os.makedirs(os.path.dirname(os.path.abspath(SQLITE_DB_FILE)), exist_ok=True)
    conn = sqlite3.connect(SQLITE_DB_FILE, timeout=15.0)
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA busy_timeout=15000;")
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS telemetry_cache (
                    key TEXT PRIMARY KEY,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                "INSERT OR REPLACE INTO telemetry_cache (key, payload, updated_at) VALUES (?, ?, ?)",
                ("ports_status", json.dumps(ports_status_payload, ensure_ascii=False), updated_at),
            )
            conn.execute(
                "INSERT OR REPLACE INTO telemetry_cache (key, payload, updated_at) VALUES (?, ?, ?)",
                ("network_index", json.dumps(network_index_payload, ensure_ascii=False), updated_at),
            )
    finally:
        conn.close()


if __name__ == "__main__":
    main()
