"""Canonical department/program codes and normalization helpers for TCET reports."""

from __future__ import annotations
import re
from typing import Optional, Tuple

# Ordered list of official TCET departments / programs for report generation
CANONICAL_DEPARTMENTS = [
    {"code": "MCA", "name": "MCA (Master of Computer Applications)"},
    {"code": "COMP", "name": "COMP (Computer Engineering)"},
    {"code": "IT", "name": "IT (Information Technology)"},
    {"code": "AI&DS", "name": "AI&DS (Artificial Intelligence & Data Science)"},
    {"code": "AI&ML", "name": "AI&ML (Artificial Intelligence & Machine Learning)"},
    {"code": "CS&E", "name": "CS&E (Computer Science & Engineering)"},
    {"code": "E&CS", "name": "E&CS (Electronics & Computer Science)"},
    {"code": "E&TC", "name": "E&TC (Electronics & Telecommunication)"},
    {"code": "IoT", "name": "IoT (Internet of Things)"},
    {"code": "MECH", "name": "MECH (Mechanical Engineering)"},
    {"code": "CIVIL", "name": "CIVIL (Civil Engineering)"},
    {"code": "MME", "name": "MME (Mechanical & Mechatronics)"},
    {"code": "ALL", "name": "ALL (Consolidated — All Departments)"},
]

# Aliases mapping various spreadsheet/DB spellings to canonical department codes
_DEPT_ALIASES = {
    "MCA": "MCA",
    "MASTEROFCOMPUTERAPPLICATIONS": "MCA",
    "COMP": "COMP",
    "CMPN": "COMP",
    "CS": "COMP",
    "COMPUTER": "COMP",
    "COMPUTERENGINEERING": "COMP",
    "COMPS": "COMP",
    "IT": "IT",
    "INFORMATIONTECHNOLOGY": "IT",
    "INFT": "IT",
    "AI&DS": "AI&DS",
    "AIDS": "AI&DS",
    "AIANDDS": "AI&DS",
    "ARTIFICIALINTELLIGENCEANDDATASCIENCE": "AI&DS",
    "AI&ML": "AI&ML",
    "AIML": "AI&ML",
    "AL&ML": "AI&ML",
    "AIANDML": "AI&ML",
    "ARTIFICIALINTELLIGENCEANDMACHINELEARNING": "AI&ML",
    "CS&E": "CS&E",
    "CSE": "CS&E",
    "E&CS": "E&CS",
    "ECS": "E&CS",
    "ELEX": "E&CS",
    "ETRX": "E&CS",
    "ELECTRONICSANDCOMPUTERSCIENCE": "E&CS",
    "E&TC": "E&TC",
    "EXTC": "E&TC",
    "ENTC": "E&TC",
    "ETC": "E&TC",
    "ELECTRONICSANDTELECOMMUNICATION": "E&TC",
    "IOT": "IoT",
    "INTERNETOFTHINGS": "IoT",
    "MECH": "MECH",
    "MECHANICAL": "MECH",
    "MECHANICALENGINEERING": "MECH",
    "CIVIL": "CIVIL",
    "CIVILENGINEERING": "CIVIL",
    "MME": "MME",
    "M&ME": "MME",
}

# Raw department strings in the Student table that correspond to each canonical code
DB_DEPARTMENT_VARIANTS = {
    "COMP": ["COMP", "CMPN", "CS"],
    "E&TC": ["E&TC", "EXTC", "ENTC"],
    "E&CS": ["E&CS", "ECS", "ELEX"],
    "CS&E": ["CS&E", "CSE"],
    "AI&DS": ["AI&DS", "AIDS"],
    "AI&ML": ["AI&ML", "AIML", "AL&ML"],
    "IoT": ["IoT", "IOT"],
    "MME": ["MME", "M&ME"],
    "IT": ["IT"],
    "MECH": ["MECH"],
    "CIVIL": ["CIVIL"],
    "MCA": ["MCA"],
}

_BRANCH_DIV_RE = re.compile(r"^(?P<dept>.+?)[/\-\s]+(?P<div>[A-Za-z0-9]{1,2})$")
_TRAILING_DIV_RE = re.compile(r"^(?P<dept>MCA|COMP|CMPN|IT|EXTC|MECH|CIVIL|AI&DS|AI&ML|E&TC|E&CS|CS&E|IOT)(?P<div>[A-C])$", re.IGNORECASE)


_NON_DEPARTMENT_TOKENS = {
    "REGULAR",
    "PLI",
    "OJT",
    "AEDP",
    "HACKWITHINFY",
    "OFFCAMPUS",
    "ONCAMPUS",
    "OFF",
    "ON",
    "DUAL",
    "DUALOFFER",
    "YES",
    "NO",
    "SELECTED",
    "PLACED",
    "INPROCESS",
    "NA",
    "NONE",
    "NULL",
    "SHEET1",
    "REPORT",
    "PHASEWISE",
    "LISTOFCOMPANY",
    "PLACEMENTREGISTER",
    "PLACEMENTRGISTER",
    "MASTER",
    "DATABASE",
    "DATA",
    "STUDENTS",
    "ALL",
}


def normalize_department_and_division(raw_branch: object, raw_division: object = None) -> Tuple[str, str]:
    """Extract canonical department code and optional division from free-text branch strings.

    Examples:
      'MCA-A' / 'MCA/A' -> ('MCA', 'A')
      'CMPN-B' / 'COMP B' -> ('COMP', 'B')
      'EXTC-A' -> ('E&TC', 'A')
      'AI&DS-A' -> ('AI&DS', 'A')
    """
    text = re.sub(r"\s+", " ", str(raw_branch or "")).strip()
    div_explicit = re.sub(r"\s+", "", str(raw_division or "")).strip().upper()

    if not text or text.lower() in ("nan", "none", "nat"):
        return "", div_explicit

    raw_flat = re.sub(r"[^A-Z0-9]", "", text.upper())
    if raw_flat in _NON_DEPARTMENT_TOKENS:
        return "", div_explicit

    div = div_explicit
    stem = text

    # Split explicit separator such as MCA/A, MCA-A, AI&DS-B, IT-A
    m = _BRANCH_DIV_RE.match(text)
    if m:
        candidate_stem = m.group("dept").strip()
        candidate_div = m.group("div").strip().upper()
        # Only split if candidate_div isn't part of known dept name and looks like div (e.g. A, B, C, D)
        if len(candidate_div) == 1 and candidate_div.isalpha():
            stem = candidate_stem
            if not div:
                div = candidate_div

    # Also check squashed division like MCAA or CMPA
    m2 = _TRAILING_DIV_RE.match(stem.replace(" ", ""))
    if m2:
        stem = m2.group("dept")
        if not div:
            div = m2.group("div").upper()

    key = re.sub(r"[\s\-_/]+", "", stem).upper()
    canonical = _DEPT_ALIASES.get(key)
    if not canonical:
        canonical = stem.strip().upper() if len(stem.strip()) <= 6 else stem.strip()

    return canonical, div


def format_branch_display(dept: str, division: str = "") -> str:
    """Return canonical Branch-Div display such as 'MCA-A' or 'COMP-B'."""
    if division:
        return f"{dept}-{division}"
    return dept or ""


def get_db_department_variants(program: str) -> list[str]:
    """Return DB department match stems for Student.department queries."""
    canon, _ = normalize_department_and_division(program)
    if not canon:
        return [program]
    variants = list(DB_DEPARTMENT_VARIANTS.get(canon, [canon]))
    if program.strip() and program.strip() not in variants:
        variants.append(program.strip())
    return variants
