"""Pure parsers and normalizers for Notice Data Management synchronization."""

import hashlib
import re
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Dict, List, Optional, Tuple

from django.utils.text import slugify

# Canonical department alias mapping (maps variants/typos -> canonical TCET code)
DEPARTMENT_ALIASES: Dict[str, str] = {
    "COMP": "COMP",
    "CMPN": "COMP",
    "CS": "COMP",
    "CSE": "CSE",
    "COMPUTER": "COMP",
    "IT": "IT",
    "INFORMATION TECHNOLOGY": "IT",
    "AI&DS": "AI&DS",
    "AIDS": "AI&DS",
    "AI-DS": "AI&DS",
    "AI & DS": "AI&DS",
    "AI&ML": "AI&ML",
    "AIML": "AI&ML",
    "AI-ML": "AI&ML",
    "AI & ML": "AI&ML",
    "E&TC": "E&TC",
    "EXTC": "E&TC",
    "ENTC": "E&TC",
    "E&CS": "E&CS",
    "ECS": "E&CS",
    "IOT": "IOT",
    "CIVIL": "CIVIL",
    "MECH": "MECH",
    "MECHANICAL": "MECH",
    "MME": "MME",
    "MCA": "MCA",
    "BCA": "BCA",
}

# Order longer tokens first to avoid partial match collisions (e.g. "AI&DS" before "IT")
_DEPT_REGEX_ITEMS = sorted(DEPARTMENT_ALIASES.keys(), key=len, reverse=True)
_DEPT_PATTERN = re.compile(
    r"(?<![A-Za-z0-9])(" + "|".join(re.escape(k) for k in _DEPT_REGEX_ITEMS) + r")(?![A-Za-z0-9])",
    re.IGNORECASE,
)

# Canonical skill alias normalization for analytics
SKILL_ALIASES: Dict[str, str] = {
    "py": "Python",
    "python": "Python",
    "python3": "Python",
    "js": "JavaScript",
    "javascript": "JavaScript",
    "ecmascript": "JavaScript",
    "ts": "TypeScript",
    "typescript": "TypeScript",
    "react": "React",
    "reactjs": "React",
    "react.js": "React",
    "node": "Node.js",
    "nodejs": "Node.js",
    "node.js": "Node.js",
    "express": "Express.js",
    "expressjs": "Express.js",
    "next": "Next.js",
    "nextjs": "Next.js",
    "next.js": "Next.js",
    "django": "Django",
    "drf": "Django REST Framework",
    "flask": "Flask",
    "fastapi": "FastAPI",
    "java": "Java",
    "spring": "Spring Boot",
    "springboot": "Spring Boot",
    "spring boot": "Spring Boot",
    "sql": "SQL",
    "mysql": "MySQL",
    "postgres": "PostgreSQL",
    "postgresql": "PostgreSQL",
    "mongo": "MongoDB",
    "mongodb": "MongoDB",
    "aws": "AWS",
    "amazon web services": "AWS",
    "gcp": "Google Cloud",
    "azure": "Azure",
    "docker": "Docker",
    "k8s": "Kubernetes",
    "kubernetes": "Kubernetes",
    "git": "Git",
    "github": "Git",
    "ml": "Machine Learning",
    "machine learning": "Machine Learning",
    "ai": "Artificial Intelligence",
    "dl": "Deep Learning",
    "deep learning": "Deep Learning",
    "dsa": "Data Structures & Algorithms",
    "data structures": "Data Structures & Algorithms",
    "data analytics": "Data Analytics",
    "powerbi": "Power BI",
    "power bi": "Power BI",
    "c++": "C++",
    "cpp": "C++",
    "c#": "C#",
    "csharp": "C#",
    "html": "HTML",
    "css": "CSS",
    "rest api": "REST API",
    "rest apis": "REST API",
}

NON_VALUE_TOKENS = {
    "", "na", "n/a", "n.a.", "n / a", "none", "null", "-", "—",
    "tbd", "not specified", "not applicable", "as per company norms",
    "as per norms", "competitive",
}


def make_row_key(*parts: object) -> str:
    """Deterministic SHA-256 prefix for stable child row upserts."""
    joined = "|".join(str(p or "").strip().lower() for p in parts)
    return hashlib.sha256(joined.encode("utf-8")).hexdigest()[:32]


def derive_academic_session(notice_date: Optional[date] = None, batch_labels: Optional[List[str]] = None) -> str:
    """Return institutional academic session string like '2026-27'."""
    if notice_date:
        year = notice_date.year
        # TCET academic year runs roughly July → June
        if notice_date.month >= 7:
            return f"{year}-{str(year + 1)[-2:]}"
        return f"{year - 1}-{str(year)[-2:]}"
    if batch_labels:
        years = sorted(int(b) for b in batch_labels if re.fullmatch(r"20\d{2}", str(b)))
        if years:
            y = years[0]
            return f"{y - 1}-{str(y)[-2:]}"
    today = date.today()
    return f"{today.year}-{str(today.year + 1)[-2:]}" if today.month >= 7 else f"{today.year - 1}-{str(today.year)[-2:]}"


def extract_batches(*texts: Optional[str]) -> List[str]:
    """Extract sorted unique 4-digit graduation batch years (20xx) from text fields."""
    found = set()
    for text in texts:
        if not text:
            continue
        for year in re.findall(r"\b(20\d{2})\b", str(text)):
            found.add(year)
    return sorted(found)


def extract_departments(*texts: Optional[str]) -> List[str]:
    """Extract canonical TCET department codes from free text."""
    found = []
    seen = set()
    for text in texts:
        if not text:
            continue
        raw = str(text)
        if re.search(r"\ball\s+(?:branch|branches|dept|departments)\b", raw, re.IGNORECASE):
            if "ALL" not in seen:
                seen.add("ALL")
                found.append("ALL")
        for match in _DEPT_PATTERN.finditer(raw):
            token = match.group(1).upper()
            canonical = DEPARTMENT_ALIASES.get(token, token)
            if canonical not in seen:
                seen.add(canonical)
                found.append(canonical)
    return found


def normalize_skill_name(raw_skill: str) -> Optional[Tuple[str, str]]:
    """Normalize a raw skill string into (slug, display_name)."""
    clean = re.sub(r"\s+", " ", str(raw_skill or "").strip())
    if not clean or clean.lower() in NON_VALUE_TOKENS:
        return None
    key = clean.lower()
    display = SKILL_ALIASES.get(key, clean)
    slug = slugify(display.replace("+", "plus").replace("#", "sharp"))[:100]
    if not slug:
        slug = hashlib.sha1(display.encode("utf-8")).hexdigest()[:16]
    return slug, display[:100]


def parse_skills(raw_skills: Optional[str], extra_list: Optional[list] = None) -> List[Tuple[str, str]]:
    """Parse CSV/newline skill strings and lists into deduplicated normalized (slug, name) tuples."""
    tokens: List[str] = []
    if raw_skills:
        tokens.extend(re.split(r"[,;\n|•]+", str(raw_skills)))
    if isinstance(extra_list, list):
        for item in extra_list:
            if item:
                tokens.append(str(item))
    result: List[Tuple[str, str]] = []
    seen_slugs = set()
    for tok in tokens:
        norm = normalize_skill_name(tok)
        if norm and norm[0] not in seen_slugs:
            seen_slugs.add(norm[0])
            result.append(norm)
    return result


def _to_decimal(val: float) -> Optional[Decimal]:
    try:
        return Decimal(str(round(val, 2)))
    except (InvalidOperation, ValueError, TypeError):
        return None


def parse_ctc_range_lpa(raw_ctc: Optional[str]) -> Tuple[Optional[Decimal], Optional[Decimal], Optional[Decimal]]:
    """Parse placement CTC into (min_lpa, max_lpa, avg_lpa).

    CRITICAL: Missing/non-numeric CTC values MUST return (None, None, None) — never 0.
    Handles:
      - '6 LPA' -> (6.00, 6.00, 6.00)
      - '₹7.5 - 10 LPA' -> (7.50, 10.00, 8.75)
      - '600000' -> (6.00, 6.00, 6.00)
      - '600000 - 850000' -> (6.00, 8.50, 7.25)
      - 'As per company norms' -> (None, None, None)
    """
    if not raw_ctc:
        return None, None, None
    s = str(raw_ctc).strip()
    if s.lower() in NON_VALUE_TOKENS:
        return None, None, None
    # Skip clearly monthly stipends mistakenly placed in CTC text
    if re.search(r"(?:/month|/m\b|\bpm\b|per\s+month|stipend)", s, re.IGNORECASE):
        return None, None, None

    cleaned = (
        s.replace(",", "")
        .replace("₹", "")
        .replace("Rs.", "")
        .replace("Rs", "")
        .replace("INR", "")
        .replace("–", "-")
        .replace("—", "-")
        .strip()
    )

    is_lakh_explicit = bool(re.search(r"\b(?:lpa|lakhs?|lac|lacs|l)\b", cleaned, re.IGNORECASE))
    nums = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", cleaned)]
    if not nums:
        return None, None, None

    # Take first 2 numbers if range is given ("7.5 - 10 LPA" or "6 to 8 LPA")
    if len(nums) >= 2 and re.search(r"(?:-|to)", cleaned, re.IGNORECASE):
        candidates = nums[:2]
    else:
        candidates = nums[:1]

    lpa_vals = []
    for n in candidates:
        if n <= 0:
            continue
        if is_lakh_explicit:
            lpa_vals.append(n)
        elif n >= 100000:
            lpa_vals.append(n / 100000.0)
        elif n <= 200:
            lpa_vals.append(n)
        else:
            # Ambiguous numeric value (likely monthly or un-united) — do not guess as LPA
            return None, None, None

    if not lpa_vals:
        return None, None, None

    lo = min(lpa_vals)
    hi = max(lpa_vals)
    avg = (lo + hi) / 2.0
    return _to_decimal(lo), _to_decimal(hi), _to_decimal(avg)


def parse_stipend(raw_stipend: Optional[str]) -> Tuple[Optional[Decimal], Optional[bool]]:
    """Parse internship stipend into (stipend_amount, is_paid).

    Keeps stipends strictly separate from full-time Placement CTC.
    - '20000' / '₹20,000/month' -> (Decimal('20000.00'), True)
    - '0' / 'Unpaid' / 'Nil' -> (Decimal('0.00'), False)
    - '' / 'Not specified' -> (None, None)
    """
    if raw_stipend is None:
        return None, None
    s = str(raw_stipend).strip()
    if not s or s.lower() in NON_VALUE_TOKENS:
        return None, None
    if re.search(r"\b(unpaid|nil|no\s+stipend|volunteer)\b", s, re.IGNORECASE):
        return Decimal("0.00"), False
    cleaned = s.replace(",", "").replace("₹", "").replace("Rs.", "").replace("INR", "").strip()
    match = re.search(r"\d+(?:\.\d{1,2})?", cleaned)
    if not match:
        return None, None
    try:
        amount = Decimal(match.group(0)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        return None, None
    if amount == Decimal("0.00"):
        return amount, False
    return amount, True


def parse_eligibility(raw_eligibility: Optional[str]) -> Tuple[Optional[Decimal], Optional[bool]]:
    """Extract (min_cgpa, backlogs_allowed) best-effort from free-text eligibility criteria."""
    if not raw_eligibility:
        return None, None
    text = str(raw_eligibility)
    min_cgpa = None
    cgpa_match = re.search(r"cgpa[^0-9]{0,12}(\d(?:\.\d{1,2})?)", text, re.IGNORECASE)
    if cgpa_match:
        try:
            val = Decimal(cgpa_match.group(1))
            if Decimal("0") < val <= Decimal("10"):
                min_cgpa = val
        except InvalidOperation:
            pass

    backlogs_allowed = None
    if re.search(r"\b(no\s+(?:active|live|current)?\s*(?:backlog|backlogs|kt|kts)|0\s*(?:backlog|kt))\b", text, re.IGNORECASE):
        backlogs_allowed = False
    elif re.search(r"\b(backlog(?:s)?\s+(?:allowed|accepted)|kt\s+(?:allowed|accepted))\b", text, re.IGNORECASE):
        backlogs_allowed = True

    return min_cgpa, backlogs_allowed


def extract_company_name_from_notice(subject: str, custom_data: dict, company_obj=None) -> str:
    """Resolve company name from FK, custom_data, or standard subject template."""
    if company_obj and getattr(company_obj, "name", ""):
        return company_obj.name.strip()
    if isinstance(custom_data, dict) and custom_data.get("company_name"):
        return str(custom_data["company_name"]).strip()
    subj = str(subject or "").strip()
    m = re.search(
        r"(?:Recruitment|Placement|Internship)\s+Drive\s*[-–:]\s*(.+?)(?:\s+for\s+20\d{2}|\s*$)",
        subj,
        re.IGNORECASE,
    )
    if m:
        return m.group(1).strip()
    return subj[:255] or "Unspecified Company"
