#!/usr/bin/env bash
# Builds a SQL migration with the boundaries of the 168 wards, communes and special zone of Ho Chi Minh City
# from the local OSM extract (specs/028 research R1). Run from anywhere:
#   bash scripts/areas/build-migration.sh                      # reads .osm/vietnam-latest.osm.pbf
#   OSM_PBF=./other.osm.pbf bash scripts/areas/build-migration.sh
# Needs osmium-tool and the local database (read only, for ST_AsTWKB).
# The migration updates and adds areas; an area that is gone from OSM must be removed by hand.
set -euo pipefail
PBF="${OSM_PBF:+$(cd "$(dirname "$OSM_PBF")" && pwd)/$(basename "$OSM_PBF")}"
cd "$(dirname "$0")/../.."
PBF="${PBF:-$PWD/.osm/vietnam-latest.osm.pbf}"

CITY=r1973756   # Thành phố Hồ Chí Minh, admin_level=4

command -v osmium >/dev/null 2>&1 || { echo "[areas] osmium not found. Install: brew install osmium-tool" >&2; exit 1; }
[ -s "$PBF" ] || { echo "[areas] $PBF is missing or empty" >&2; exit 1; }
DATA_AT=$(osmium fileinfo -g header.option.osmosis_replication_timestamp "$PBF")
[ -n "$DATA_AT" ] || { echo "[areas] $PBF has no extract date" >&2; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

osmium getid "$PBF" "$CITY" -f opl | grep -oE 'r[0-9]+@subarea' | cut -d@ -f1 | sort -u > "$tmp/ids.txt"
osmium getid -r -i "$tmp/ids.txt" "$PBF" -f opl -o "$tmp/raw.opl"
# Xã Hưng Long is tagged type=site, which osmium export skips.
sed -E '/^r/s/type=site/type=boundary/' "$tmp/raw.opl" > "$tmp/areas.opl"
osmium export "$tmp/areas.opl" --geometry-types=polygon --attributes=type,id \
  -f geojsonseq -x print_record_separator=false -o "$tmp/areas.geojsonseq"
npx ts-node scripts/areas/to-sql.ts "$tmp/ids.txt" "$tmp/areas.geojsonseq" "$DATA_AT" "$tmp/migration.sql"

# Must sort after every existing migration, whose numbers can lie in the future.
last=$(ls prisma/migrations | grep -oE '^[0-9]{14}' | sort | tail -1)
stamp=$(date -u +%Y%m%d%H%M%S)
[ "$stamp" -gt "$last" ] || stamp=$((last + 1))
dir="prisma/migrations/${stamp}_area_boundaries"
mkdir "$dir"
cp "$tmp/migration.sql" "$dir/migration.sql"
echo "[areas] wrote $dir/migration.sql"
