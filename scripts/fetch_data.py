"""Download the fixed QalaKlima study period from Open-Meteo's ERA5 archive."""

import csv
import hashlib
import json
import math
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlencode
from urllib.request import Request, urlopen


RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
START = date(2015, 1, 1)
END = date(2026, 12, 5)
API = "https://archive-api.open-meteo.com/v1/archive"
CITIES = {
    "almaty": (43.2389, 76.8897),
    "astana": (51.1694, 71.4491),
    "shymkent": (42.3417, 69.5901),
}
FIELDS = {
    "tmean": "temperature_2m_mean",
    "tmin": "temperature_2m_min",
    "tmax": "temperature_2m_max",
}


def fetch_city(city, lat, lon):
    params = {
        "latitude": lat,
        "longitude": lon,
        "start_date": START.isoformat(),
        "end_date": END.isoformat(),
        "daily": ",".join(FIELDS.values()),
        "timezone": "Asia/Almaty",
        "models": "era5",
    }
    url = f"{API}?{urlencode(params)}"
    request = Request(url, headers={"User-Agent": "QalaKlima/1.0 (educational project)"})
    with urlopen(request, timeout=90) as response:
        raw = response.read()
    data = json.loads(raw)
    days = data["daily"]
    expected_dates = [
        (START + timedelta(days=n)).isoformat() for n in range((END - START).days + 1)
    ]
    if days["time"] != expected_dates:
        raise ValueError(f"Unexpected time axis for {city}")
    for key in FIELDS.values():
        if data["daily_units"][key] != "°C" or len(days[key]) != len(expected_dates):
            raise ValueError(f"Unexpected unit or number of values for {city}/{key}")
    rows = []
    for index, day in enumerate(expected_dates):
        values = {field: days[key][index] for field, key in FIELDS.items()}
        if any(value is not None and not math.isfinite(value) for value in values.values()):
            raise ValueError(f"Non-finite numeric value for {city}/{day}")
        rows.append({"city": city, "date": day, **values})
    meta = {
        "city": city,
        "api_url": url,
        "requested_latitude": lat,
        "requested_longitude": lon,
        "grid_latitude": data["latitude"],
        "grid_longitude": data["longitude"],
        "api_elevation_m": data["elevation"],
        "api_timezone": data["timezone"],
        "response_utc_offset_seconds": data["utc_offset_seconds"],
        "rows": len(rows),
        "missing_values": {k: sum(row[k] is None for row in rows) for k in FIELDS},
    }
    return rows, meta


def main():
    records = []
    cities = []
    for city, (lat, lon) in CITIES.items():
        rows, meta = fetch_city(city, lat, lon)
        records.extend(rows)
        cities.append(meta)
        print(f"{city}: {len(rows)} days")
    RAW.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=RAW) as tmp:
        csv_path = Path(tmp) / "temperatures.csv"
        with csv_path.open("w", encoding="utf-8", newline="") as file:
            writer = csv.DictWriter(file, fieldnames=["city", "date", *FIELDS], lineterminator="\n")
            writer.writeheader()
            writer.writerows(records)
        provenance = {
            "provider": "Open-Meteo Historical Weather API",
            "model": "ECMWF / Copernicus Climate Change Service (C3S), ERA5",
            "docs": "https://open-meteo.com/en/docs/historical-weather-api",
            "era5_doi": "https://doi.org/10.24381/cds.adbb2d47",
            "licence": "https://creativecommons.org/licenses/by/4.0/",
            "attribution": "Contains modified Copernicus Climate Change Service information, processed and distributed by Open-Meteo.",
            "changes": "Selected three daily air-temperature fields and city locations, renamed fields and reshaped API JSON into CSV. Temperatures remain in degrees Celsius.",
            "missing_representation": "An empty numeric CSV cell represents a null from the API.",
            "retrieved_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "start": START.isoformat(),
            "end": END.isoformat(),
            "csv_sha256": hashlib.sha256(csv_path.read_bytes()).hexdigest(),
            "daily_fields": FIELDS,
            "cities": cities,
        }
        json_path = Path(tmp) / "sources.json"
        json_path.write_text(json.dumps(provenance, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        csv_path.replace(RAW / csv_path.name)
        json_path.replace(RAW / json_path.name)


if __name__ == "__main__":
    main()
