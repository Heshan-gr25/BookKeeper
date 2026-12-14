#!/bin/sh
# Idempotent demo seeder for Book-Keeper (Sri Lankan sample companies).
# Runs against the live Go API so passwords are bcrypt-hashed and real audit logs are recorded.
set -eu

API_BASE="${API_BASE:-http://backend:8080/api/v1}"
OWNER_EMAIL="${PLATFORM_OWNER_EMAIL:-owner@bookkeeper.lk}"
OWNER_PASSWORD="${PLATFORM_OWNER_PASSWORD:-OwnerPass123!}"

echo "[demo-seeder] Waiting for Book-Keeper API at ${API_BASE}/health ..."
i=0
until curl -sf "${API_BASE}/health" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 40 ]; then
    echo "[demo-seeder] ERROR: API did not become healthy in time." >&2
    exit 1
  fi
  sleep 2
done

echo "[demo-seeder] Signing in as Product Owner (${OWNER_EMAIL}) ..."
LOGIN_RESP="$(curl -sf -X POST "${API_BASE}/auth/login" \
  -H "Content-Type: application/json" \
  -d "{\"tenant_domain\":\"platform\",\"email\":\"${OWNER_EMAIL}\",\"password\":\"${OWNER_PASSWORD}\"}")"

PO_TOKEN="$(printf '%s' "$LOGIN_RESP" | jq -r '.access_token // empty')"
if [ -z "$PO_TOKEN" ]; then
  echo "[demo-seeder] ERROR: Product Owner login failed." >&2
  exit 1
fi

EXISTING_FIRMS="$(curl -sf "${API_BASE}/admin/firms" -H "Authorization: Bearer ${PO_TOKEN}")"

seed_firm() {
  FIRM_NAME="$1"
  FIRM_DOMAIN="$2"
  ADMIN_EMAIL="$3"
  ADMIN_PASS="$4"
  PLAN="$5"
  PRICE_LKR="$6"
  PERIOD_DAYS="$7"
  BANK_REF="$8"
  PAY_AMOUNT="$9"
  PAY_MONTHS="${10}"
  SUSPEND="${11}"

  EXISTING_ID="$(printf '%s' "$EXISTING_FIRMS" | jq -r --arg d "$FIRM_DOMAIN" '.firms[]? | select(.domain == $d) | .id' | head -n 1)"
  if [ -n "$EXISTING_ID" ]; then
    echo "[demo-seeder] Skipping existing firm: ${FIRM_NAME} (${FIRM_DOMAIN})"
    return 0
  fi

  CREATE_RESP="$(curl -sf -X POST "${API_BASE}/admin/firms" \
    -H "Authorization: Bearer ${PO_TOKEN}" \
    -H "Content-Type: application/json" \
    -d "$(jq -n --arg n "$FIRM_NAME" --arg d "$FIRM_DOMAIN" --arg e "$ADMIN_EMAIL" --arg p "$ADMIN_PASS" \
      '{company_name:$n,domain:$d,email:$e,password:$p}')")"

  TID="$(printf '%s' "$CREATE_RESP" | jq -r '.tenant.id')"
  echo "[demo-seeder] Onboarded firm: ${FIRM_NAME} (${FIRM_DOMAIN}) -> ${TID}"

  curl -sf -X PUT "${API_BASE}/subscriptions" \
    -H "Authorization: Bearer ${PO_TOKEN}" \
    -H "Content-Type: application/json" \
    -d "$(jq -n --arg tid "$TID" --arg plan "$PLAN" --arg price "$PRICE_LKR" --argjson days "$PERIOD_DAYS" \
      '{tenant_id:$tid,plan:$plan,status:"active",monthly_price_lkr:$price,period_days:$days}')" >/dev/null

  if [ -n "$BANK_REF" ]; then
    curl -sf -X POST "${API_BASE}/subscriptions/payments" \
      -H "Authorization: Bearer ${PO_TOKEN}" \
      -H "Content-Type: application/json" \
      -d "$(jq -n --arg tid "$TID" --arg amt "$PAY_AMOUNT" --arg ref "$BANK_REF" --argjson months "$PAY_MONTHS" \
        '{tenant_id:$tid,amount_lkr:$amt,payment_method:"bank_transfer",reference_number:$ref,period_months:$months}')" >/dev/null
  fi

  if [ "$SUSPEND" = "true" ]; then
    curl -sf -X PATCH "${API_BASE}/tenants/${TID}/status" \
      -H "Authorization: Bearer ${PO_TOKEN}" \
      -H "Content-Type: application/json" \
      -d '{"status":"suspended"}' >/dev/null
    curl -sf -X PATCH "${API_BASE}/subscriptions/status" \
      -H "Authorization: Bearer ${PO_TOKEN}" \
      -H "Content-Type: application/json" \
      -d "$(jq -n --arg tid "$TID" '{tenant_id:$tid,status:"suspended"}')" >/dev/null
  fi
}

seed_staff() {
  FIRM_DOMAIN="$1"
  ADMIN_EMAIL="$2"
  ADMIN_PASS="$3"
  STAFF_EMAIL="$4"
  STAFF_PASS="$5"
  STAFF_ROLE="$6"

  FIRM_LOGIN="$(curl -sf -X POST "${API_BASE}/auth/login" \
    -H "Content-Type: application/json" \
    -d "$(jq -n --arg d "$FIRM_DOMAIN" --arg e "$ADMIN_EMAIL" --arg p "$ADMIN_PASS" \
      '{tenant_domain:$d,email:$e,password:$p}')")"
  FIRM_TOKEN="$(printf '%s' "$FIRM_LOGIN" | jq -r '.access_token // empty')"
  [ -z "$FIRM_TOKEN" ] && return 0

  # Ignore conflict (409) if staff member already exists
  curl -s -o /dev/null -X POST "${API_BASE}/users" \
    -H "Authorization: Bearer ${FIRM_TOKEN}" \
    -H "Content-Type: application/json" \
    -d "$(jq -n --arg e "$STAFF_EMAIL" --arg p "$STAFF_PASS" --arg r "$STAFF_ROLE" \
      '{email:$e,password:$p,role:$r}')" || true
}

# 5 Sri Lankan sample firms covering active, expiring-soon, and suspended states
seed_firm "Ceylon Spice Exports (Pvt) Ltd"    "ceylonspice"    "kasun@ceylonspice.lk"    "Ceylon@2026"   "business"     "35000" 30 "COMB-2026-88412" "105000" 3 "false"
seed_firm "Serendib Tea & Plantations PLC"    "serendibtea"    "dilshan@serendibtea.lk"  "Serendib@2026" "enterprise"   "75000" 30 "SAMP-2026-44109" "225000" 3 "false"
seed_firm "Lanka Hardware & Timber (Pvt) Ltd" "lankahardware"  "nimal@lankahardware.lk"  "Lanka@2026"    "professional" "15000" 10 ""                "0"      0 "false"
seed_firm "Kandy Gems & Jewellery (Pvt) Ltd"  "kandygems"      "chamari@kandygems.lk"    "Kandy@2026"    "starter"      "5000"  30 "BOC-2026-77215"  "15000"  3 "false"
seed_firm "Galle Coastal Logistics (Pvt) Ltd" "gallelogistics" "roshan@gallelogistics.lk" "Galle@2026"   "professional" "15000" 15 "HNB-2026-31904"  "15000"  1 "true"

# Staff accounts across sample firms
seed_staff "ceylonspice" "kasun@ceylonspice.lk"   "Ceylon@2026"   "nadeesha@ceylonspice.lk" "Ceylon@2026"   "accountant"
seed_staff "ceylonspice" "kasun@ceylonspice.lk"   "Ceylon@2026"   "tharindu@ceylonspice.lk" "Ceylon@2026"   "cashier"
seed_staff "serendibtea" "dilshan@serendibtea.lk" "Serendib@2026" "malini@serendibtea.lk"   "Serendib@2026" "accountant"
seed_staff "serendibtea" "dilshan@serendibtea.lk" "Serendib@2026" "nuwan@serendibtea.lk"    "Serendib@2026" "salesperson"
seed_staff "kandygems"   "chamari@kandygems.lk"   "Kandy@2026"    "ruwan@kandygems.lk"      "Kandy@2026"    "viewer"

echo "[demo-seeder] Sri Lankan demo dataset ready."
