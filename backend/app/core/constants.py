"""Canonical domain vocabularies and normalization lookup maps for Asset Desk."""

CANONICAL_STATUSES: tuple[str, ...] = (
    "In Use",
    "In Stock",
    "In Repair",
    "Retired",
)

CANONICAL_COUNTRIES: tuple[str, ...] = (
    "Australia",
    "Canada",
    "France",
    "Germany",
    "India",
    "Netherlands",
    "Singapore",
    "Spain",
    "United Kingdom",
    "United States",
)

CANONICAL_DEVICE_TYPES: tuple[str, ...] = (
    "laptop",
    "phone",
    "monitor",
    "tablet",
)

CANONICAL_MANUFACTURERS: tuple[str, ...] = (
    "Apple",
    "Dell",
    "HP",
    "Lenovo",
    "Samsung",
)

STATUS_ALIASES: dict[str, str] = {
    "in use": "In Use",
    "in-use": "In Use",
    "assigned": "In Use",
    "in stock": "In Stock",
    "instock": "In Stock",
    "spare": "In Stock",
    "available": "In Stock",
    "in repair": "In Repair",
    "under repair": "In Repair",
    "repair": "In Repair",
    "retired": "Retired",
    "decommissioned": "Retired",
}


def status_bucket_members(canonical_status: str) -> list[str]:
    """All lowercase raw spellings (including the canonical form) that belong to a status bucket."""
    members = [canonical_status.lower()]
    members.extend(alias for alias, bucket in STATUS_ALIASES.items() if bucket == canonical_status)
    return members


STATUS_BUCKETS: dict[str, list[str]] = {status: status_bucket_members(status) for status in CANONICAL_STATUSES}

COUNTRY_ALIASES: dict[str, str] = {
    "de": "Germany",
    "deutschland": "Germany",
    "germany": "Germany",
    "us": "United States",
    "u.s.": "United States",
    "usa": "United States",
    "united states": "United States",
    "united states of america": "United States",
    "uk": "United Kingdom",
    "u.k.": "United Kingdom",
    "gb": "United Kingdom",
    "great britain": "United Kingdom",
    "united kingdom": "United Kingdom",
    "in": "India",
    "india": "India",
    "sg": "Singapore",
    "singapore": "Singapore",
    "fr": "France",
    "france": "France",
    "espana": "Spain",
    "españa": "Spain",
    "es": "Spain",
    "spain": "Spain",
    "ca": "Canada",
    "canada": "Canada",
    "nl": "Netherlands",
    "netherlands": "Netherlands",
    "au": "Australia",
    "australia": "Australia",
}


def _alias_members(alias_map: dict[str, str]) -> dict[str, list[str]]:
    members: dict[str, list[str]] = {}
    for alias, bucket in alias_map.items():
        members.setdefault(bucket, []).append(alias)
    return members


COUNTRY_BUCKETS: dict[str, list[str]] = _alias_members(COUNTRY_ALIASES)

MANUFACTURER_ALIASES: dict[str, str] = {
    "hp": "HP",
    "hp inc": "HP",
    "hp inc.": "HP",
    "hewlett-packard": "HP",
    "dell": "Dell",
    "dell inc": "Dell",
    "dell inc.": "Dell",
    "lenovo": "Lenovo",
    "lenovo group": "Lenovo",
    "apple": "Apple",
    "apple inc": "Apple",
    "samsung": "Samsung",
    "samsung electronics": "Samsung",
}

ALLOWED_AI_FIELDS: frozenset[str] = frozenset(
    {
        "country",
        "status",
        "manufacturer",
        "purchase_date",
        "warranty_end",
        "assigned_to",
        "cost",
        "serial_number",
    }
)
