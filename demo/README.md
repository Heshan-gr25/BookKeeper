# Book-Keeper Demo Mode (Isolated Docker Setup)

This folder provides a **100% isolated, opt-in demo environment** pre-loaded with realistic Sri Lankan accounting firms, staff users, LKR subscription plans, Sri Lankan bank transfer payments, renewal alerts, and live audit logs.

It uses its own Docker database volume (`demo_postgres_data`) and never modifies or conflicts with developers' local databases or source code.

---

## Quick Start (1 Command)

Make sure **Docker Desktop** is running, then from the repository root (`Book-Keeper-Workspace/`):

### macOS / Linux
```bash
docker compose -f docker-compose.yml -f demo/docker-compose.demo.yml --profile full up --build
```

### Windows (PowerShell)
```powershell
docker compose -f docker-compose.yml -f demo/docker-compose.demo.yml --profile full up --build
```

> **Windows port tip:** If PostgreSQL is already installed locally on port `5432`, run:
> ```powershell
> $env:POSTGRES_PORT="15432"
> docker compose -f docker-compose.yml -f demo/docker-compose.demo.yml --profile full up --build
> ```

---

## URLs

| Portal | URL |
|---|---|
| **Product Owner Backoffice (Admin)** | `http://localhost:3000/admin` |
| **Customer Firm Workspace** | `http://localhost:3000` |
| **Go API Health** | `http://localhost:8080/health` |

---

## Demo Credentials

### 1. Product Owner Backoffice (`/admin`)
- **Email:** `owner@bookkeeper.lk`
- **Password:** `OwnerPass123!`

### 2. Seeded Sri Lankan Firms (`/`)

| Firm Name | Firm Domain | Email | Password | Role | Plan / State |
|---|---|---|---|---|---|
| **Ceylon Spice Exports (Pvt) Ltd** | `ceylonspice` | `kasun@ceylonspice.lk` | `Ceylon@2026` | Firm Admin | Business (LKR 35,000/mo) · Active |
| Ceylon Spice Exports (Pvt) Ltd | `ceylonspice` | `nadeesha@ceylonspice.lk` | `Ceylon@2026` | Accountant | Active |
| Ceylon Spice Exports (Pvt) Ltd | `ceylonspice` | `tharindu@ceylonspice.lk` | `Ceylon@2026` | Cashier | Active |
| **Serendib Tea & Plantations PLC** | `serendibtea` | `dilshan@serendibtea.lk` | `Serendib@2026` | Firm Admin | Enterprise (LKR 75,000/mo) · Active |
| Serendib Tea & Plantations PLC | `serendibtea` | `malini@serendibtea.lk` | `Serendib@2026` | Accountant | Active |
| Serendib Tea & Plantations PLC | `serendibtea` | `nuwan@serendibtea.lk` | `Serendib@2026` | Salesperson | Active |
| **Lanka Hardware & Timber (Pvt) Ltd** | `lankahardware` | `nimal@lankahardware.lk` | `Lanka@2026` | Firm Admin | Professional · **Expiring in 10d** |
| **Kandy Gems & Jewellery (Pvt) Ltd** | `kandygems` | `chamari@kandygems.lk` | `Kandy@2026` | Firm Admin | Starter (LKR 5,000/mo) · Active |
| Kandy Gems & Jewellery (Pvt) Ltd | `kandygems` | `ruwan@kandygems.lk` | `Kandy@2026` | Viewer | Active |
| **Galle Coastal Logistics (Pvt) Ltd** | `gallelogistics` | `roshan@gallelogistics.lk` | `Galle@2026` | Firm Admin | Professional · **Suspended** |

---

## Stop or Reset Demo Data

```bash
# Stop containers (keeps demo data)
docker compose -f docker-compose.yml -f demo/docker-compose.demo.yml --profile full down

# Stop and wipe demo database cleanly (re-seeds on next start)
docker compose -f docker-compose.yml -f demo/docker-compose.demo.yml --profile full down -v
```
