"""Regenerate src/modules/risk_site/risk-sites.snapshot.json from the client's risk-map.html.

Usage: python3 -I scripts/risk-sites/extract-snapshot.py ../../../ecolink-client/public/risk-map.html
"""
import json
import re
import sys

html = open(sys.argv[1], encoding="utf-8").read()
top = json.loads(re.search(r"const TOP = (\[.*?\]);", html, re.S).group(1))
sites = [{"rank": s["rank"], "ward": s["ward"], "lat": s["lat"], "lng": s["lon"]} for s in top]
out = "src/modules/risk_site/risk-sites.snapshot.json"
with open(out, "w", encoding="utf-8") as f:
    json.dump(sites, f, ensure_ascii=False, indent=1)
print(f"{len(sites)} sites -> {out}")
