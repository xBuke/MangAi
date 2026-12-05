#!/usr/bin/env bash
# Testovi MangAI Officea na privremenoj lokalnoj bazi (PostgreSQL 15+). Ne dira Supabase ni vanjske servise.
#   PGHOST / PGPORT  postojeći lokalni poslužitelj (zadano /tmp/pgtest:54329); korisnik mora smjeti stvarati baze i uloge
set -euo pipefail
cd "$(dirname "$0")/../.."
export PGHOST="${PGHOST:-/tmp/pgtest}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}"
DB="${OFFICE_TEST_DB:-office_test}"
psql -qAtX -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
psql -qAtX -d "$DB" -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if; end \$\$"
psql -qX -v ON_ERROR_STOP=1 -d "$DB" -f scripts/sql/office.sql >/dev/null 2>&1
# dopuna za leadove iz savjetnika (stupci koje čita stanje ureda); na produkciji je primijenjena 5. 12. 2026.
psql -qX -v ON_ERROR_STOP=1 -d "$DB" -f scripts/sql/web_leadovi.sql >/dev/null 2>&1
OFFICE_TEST_DB="$DB" node --test --test-concurrency=1 scripts/office-test/test.js
