"""Builds backend/app/fixtures/universities.json from the federal college directory.

Run it by hand, about once a year, never from the app:

    python -m venv /tmp/tz && /tmp/tz/bin/pip install timezonefinder
    /tmp/tz/bin/python scripts/build_universities.py HD2024.zip

HD2024.zip is "Institutional Characteristics, Directory information" from
https://nces.ed.gov/ipeds/datacenter/data/HD2024.zip (U.S. Department of Education, public domain).
"""

import csv
import io
import json
import re
import sys
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

from timezonefinder import TimezoneFinder  # type: ignore[import-not-found]

OUT = Path(__file__).resolve().parents[1] / "backend" / "app" / "fixtures" / "universities.json"

# Already in campuses.json, with coordinates checked by hand.
CHECKED_BY_HAND = {"193900", "167358", "118888", "129020", "436836", "463056"}

# What students call them, where the directory doesn't say.
NICKNAMES = {
    "214777": ["Penn State", "PSU"],
    "139755": ["Georgia Tech", "GT"],
    "233921": ["Virginia Tech", "VT"],
    "228723": ["Texas A&M", "TAMU"],
    "228778": ["UT Austin"],
    "170976": ["UMich", "U of M"],
    "166629": ["UMass Amherst"],
    "199120": ["UNC", "UNC Chapel Hill"],
    "110422": ["Cal Poly", "Cal Poly SLO"],
    "164988": ["BU"],
    "164924": ["BC"],
    "145637": ["UIUC", "U of I"],
    "236948": ["UW", "UDub"],
    "110635": ["UC Berkeley", "Cal"],
    "110404": ["Caltech"],
    "215062": ["UPenn", "Penn"],
    "104151": ["ASU"],
    "204796": ["OSU", "Ohio State"],
    "163286": ["UMD"],
    "234076": ["UVA"],
    "186380": ["Rutgers"],
    "126614": ["CU Boulder"],
    "196088": ["UB"],
    "144050": ["UChicago"],
    "134130": ["UF"],
    "110662": ["UCLA"],
    "218663": ["USC"],
    "190150": ["Columbia", "Columbia University"],
}


def aliases(name: str, raw: str, unit: str) -> list[str]:
    found = [a.strip(" .") for a in re.split(r"[|,;/]|\s{2,}", raw)]
    # Some rows run several names together: "UCSD UC San Diego".
    initials = "".join(w[0] for w in re.findall(r"[A-Za-z]+", name) if w[0].isupper())
    found += [a for a in re.findall(r"\b[A-Z]{3,6}\b", raw) if a == initials]
    found += NICKNAMES.get(unit, [])
    return list(dict.fromkeys(a for a in found if 2 <= len(a) <= 60))


def radius(locale: str) -> int:
    """Miles worth searching: little in a big city, where nearby homes are plenty, more in the country."""
    if locale == "11":
        return 2
    if locale in ("12", "13", "21"):
        return 3
    return 10 if locale[0] in "34" else 5


def domain(url: str) -> str | None:
    host = urlsplit(url if "//" in url else f"https://{url}").hostname or ""
    host = host.removeprefix("www.")
    return host if re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", host) else None


def main(archive: str) -> None:
    with zipfile.ZipFile(archive) as z:
        text = z.read(next(n for n in z.namelist() if n.lower().endswith(".csv")))
    zones = TimezoneFinder()
    rows, places = [], {}
    listed = [
        r
        for r in csv.DictReader(io.StringIO(text.decode("utf-8-sig")))
        # Degree-granting and open. Sectors 0 and 99 are offices, not schools.
        if r["DEGGRANT"] == "1" and r["CYACTIVE"] == "1" and r["SECTOR"] not in ("0", "99")
        and not re.search(r"(?:\b[Oo]nline|Digital Immersion|Worldwide)$", r["INSTNM"].strip())
        and r["LATITUDE"].strip() and r["LONGITUD"].strip()
    ]
    for r in sorted(listed, key=lambda r: len(r["INSTNM"])):
        name = re.sub(r"\s+", " ", r["INSTNM"]).strip()
        lat, lon = round(float(r["LATITUDE"]), 6), round(float(r["LONGITUD"]), 6)
        # Online and evening divisions share the main campus's point. Listing both only confuses.
        base = name.split("-")[0]
        same = places.setdefault((lat, lon), [])
        if any(n.split("-")[0] in base or base in n for n in same):
            continue
        same.append(name)
        if r["UNITID"] in CHECKED_BY_HAND:
            continue
        rows.append(
            {
                "unitid": r["UNITID"],
                "name": name,
                "address": re.sub(r"\s+", " ", r["ADDR"]).strip() or None,
                "city": r["CITY"].strip(),
                "state": r["STABBR"],
                "lat": lat,
                "lon": lon,
                "timezone": zones.timezone_at(lat=lat, lng=lon),
                "website": domain(r["WEBADDR"].strip().lower()),
                "radius": radius(r["LOCALE"]),
                "size": max(0, int(r["INSTSIZE"])),
                "aliases": aliases(name, r["IALIAS"], r["UNITID"]),
            }
        )
    rows.sort(key=lambda x: (x["name"], x["unitid"]))
    lines = ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in rows)
    OUT.write_text(f"[\n{lines}\n]\n")
    print(f"{len(rows)} schools, {OUT.stat().st_size // 1024} kB")


if __name__ == "__main__":
    main(sys.argv[1])
