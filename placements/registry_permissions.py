"""Role-based access helpers for Notice Data Management APIs and WebSockets.

Single source of truth shared by:
- `placements.consumers.NoticeDataConsumer` (WebSocket channel subscriptions)
- Sprint 3 & 4 REST endpoints (`/api/notice-data/*`)

Follows `base/permissions.py` strictly: reads `user.role` and `user.is_superuser`,
never `user.is_staff`.
"""

from typing import List, Set

ALL_CATEGORIES = (
    "Placement",
    "Internship",
    "Training",
    "Infrastructure",
    "Duty Chart",
)

CATEGORY_TO_SLUG = {
    "Placement": "placement",
    "Internship": "internship",
    "Training": "training",
    "Infrastructure": "infrastructure",
    "Duty Chart": "duty_chart",
}

SLUG_TO_CATEGORY = {v: k for k, v in CATEGORY_TO_SLUG.items()}
SLUG_TO_CATEGORY["duty-chart"] = "Duty Chart"


def category_slug(category: str) -> str:
    return CATEGORY_TO_SLUG.get(category, str(category).strip().lower().replace(" ", "_"))


def channel_group_for_category(category: str) -> str:
    return f"notice_data_{category_slug(category)}"


def is_department_scoped_role(user) -> bool:
    """Return True for coordinator/faculty roles that only see their own department."""
    if not user or not getattr(user, "is_authenticated", False):
        return True
    if getattr(user, "is_superuser", False):
        return False
    role = getattr(user, "role", None)
    return role in ("department_coordinator", "program_coordinator", "faculty")


def is_read_only_role(user) -> bool:
    if not user or not getattr(user, "is_authenticated", False):
        return True
    if getattr(user, "is_superuser", False):
        return False
    return getattr(user, "role", None) in (
        "principal",
        "department_coordinator",
        "program_coordinator",
        "faculty",
    )


def allowed_categories_for_user(user) -> Set[str]:
    """Return the exact set of notice categories the user is authorized to view/subscribe to."""
    if not user or not getattr(user, "is_authenticated", False):
        return set()
    if getattr(user, "is_superuser", False):
        return set(ALL_CATEGORIES)

    role = getattr(user, "role", None)
    if role in ("system_admin", "staff", "principal"):
        return set(ALL_CATEGORIES)
    if role == "placement_officer":
        return {"Placement", "Duty Chart"}
    if role == "internship_officer":
        return {"Internship"}
    if role == "training_officer":
        return {"Training"}
    if role in ("department_coordinator", "program_coordinator", "faculty"):
        return set(ALL_CATEGORIES)
    # Students and unknown roles strictly denied
    return set()


def allowed_category_slugs_for_user(user) -> List[str]:
    return sorted(category_slug(c) for c in allowed_categories_for_user(user))


def can_view_sync_logs(user) -> bool:
    if not user or not getattr(user, "is_authenticated", False):
        return False
    if getattr(user, "is_superuser", False):
        return True
    return getattr(user, "role", None) in (
        "system_admin",
        "staff",
        "placement_officer",
        "internship_officer",
        "training_officer",
        "principal",
    )


def can_trigger_resync(user) -> bool:
    if not user or not getattr(user, "is_authenticated", False):
        return False
    return bool(getattr(user, "is_superuser", False) or getattr(user, "role", None) == "system_admin")
