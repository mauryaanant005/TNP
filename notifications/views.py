from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from base.permissions import HasRole
from notifications.targeting import visible_to
from django.db.models import Prefetch, Q

from django.core.exceptions import ValidationError
from .serializers import NotificationSerializer
from .models import Notification, NotificationRead, TARGET_AUDIENCE_CHOICES
from base.models import User, FacultyResponsibility
from base.error_utils import safe_error_payload
from student.models import Student

import logging

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Permission helpers
# ---------------------------------------------------------------------------

# Maps each role to the set of target_audience values it is allowed to use.
ROLE_AUDIENCE_PERMISSIONS = {
    "system_admin": {c[0] for c in TARGET_AUDIENCE_CHOICES},  # all
    "principal": {c[0] for c in TARGET_AUDIENCE_CHOICES},
    "staff": {
        "all_students",
        "department_students",
        "year_students",
        "all_faculty",
        "department_faculty",
        "all_staff",
        "all_users",
    },
    "department_coordinator": {
        "department_students",
        "department_faculty",
        "all_students",
        "all_faculty",
    },
    "placement_officer": {
        "all_students",
        "department_students",
        "year_students",
    },
    "training_officer": {
        "all_students",
        "department_students",
        "year_students",
        "all_faculty",
        "department_faculty",
    },
    "internship_officer": {
        "all_students",
        "department_students",
        "year_students",
    },
    "faculty": {
        "department_students",
        "department_faculty",
    },
    # Added T-11: the role existed on the User model but had no entry here, so
    # a program coordinator could not create any notification at all. Scoped to
    # match training_officer, which is the closest equivalent responsibility.
    "program_coordinator": {
        "all_students",
        "department_students",
        "year_students",
        "all_faculty",
        "department_faculty",
    },
    # student is intentionally absent — they cannot author notifications at all
}

# Derived from the table above rather than repeated, so a role added there is
# automatically allowed to POST and cannot drift out of sync (T-11).
NOTIFICATION_AUTHORS = tuple(ROLE_AUDIENCE_PERMISSIONS)


DEPT_ALIASES = {
    "COMP": ["COMP", "CMPN", "COMPUTER"],
    "CMPN": ["COMP", "CMPN", "COMPUTER"],
    "MECH": ["MECH", "MECHANICAL"],
    "Mech": ["MECH", "MECHANICAL"],
    "IT": ["IT", "INFT", "INFORMATION TECHNOLOGY"],
    "INFT": ["IT", "INFT", "INFORMATION TECHNOLOGY"],
    "E&TC": ["E&TC", "EXTC", "ELECTRONICS"],
    "EXTC": ["E&TC", "EXTC", "ELECTRONICS"],
    "AI&DS": ["AI&DS", "AIDS", "AI-DS"],
    "AIDS": ["AI&DS", "AIDS", "AI-DS"],
    "AI&ML": ["AI&ML", "AIML", "AI-ML"],
    "AIML": ["AI&ML", "AIML", "AI-ML"],
    "CS&E": ["CS&E", "CSE"],
    "CSE": ["CS&E", "CSE"],
    "E&CS": ["E&CS", "ECS"],
    "ECS": ["E&CS", "ECS"],
}


def _expand_dept_variants(departments):
    variants = set()
    for dept in departments:
        d_clean = str(dept).strip()
        if not d_clean:
            continue
        variants.add(d_clean)
        key_upper = d_clean.upper()
        if key_upper in DEPT_ALIASES:
            variants.update(DEPT_ALIASES[key_upper])
        if d_clean in DEPT_ALIASES:
            variants.update(DEPT_ALIASES[d_clean])
    return list(variants)


def _build_department_q(departments):
    """
    Build a Q filter for Student.department that handles aliases and division prefixes:
    - Matches exact 'IT', 'MECH', 'COMP', etc.
    - Matches prefixes like 'IT-A', 'MECH-B', 'COMP-C'
    """
    from django.db.models import Q
    q = Q()
    all_variants = _expand_dept_variants(departments)
    for dept in all_variants:
        q |= Q(department__iexact=dept) | Q(department__istartswith=f"{dept}-")
    return q


def _build_faculty_dept_q(departments):
    """
    Build a Q filter for FacultyResponsibility.department using the same
    alias and division prefix logic.
    """
    from django.db.models import Q
    q = Q()
    all_variants = _expand_dept_variants(departments)
    for dept in all_variants:
        q |= Q(department__iexact=dept) | Q(department__istartswith=f"{dept}-")
    return q


def _resolve_recipients(target_audience, departments, academic_years, creator):
    """
    Returns a QuerySet of User objects that should receive the notification,
    given the targeting rule and optional department/year filters.
    """
    role = creator.role

    # For department-scoped roles (faculty, department_coordinator),
    # automatically restrict to their own department if no departments specified.
    dept_scoped_roles = {"faculty", "department_coordinator"}
    if role in dept_scoped_roles and not departments:
        try:
            resp = FacultyResponsibility.objects.filter(user=creator).first()
            if resp and resp.department:
                departments = [resp.department]
        except Exception:
            pass

    # All student-targeted audiences apply combined department + year filters
    if target_audience in ("all_students", "department_students", "year_students"):
        qs = Student.objects.all()
        if departments:
            qs = qs.filter(_build_department_q(departments))
        if academic_years:
            year_q = Q()
            for yr in academic_years:
                yr_clean = str(yr).strip()
                if yr_clean:
                    year_q |= Q(academic_year__iexact=yr_clean)
            qs = qs.filter(year_q)
        return User.objects.filter(students__in=qs, role="student")

    if target_audience in ("all_faculty", "department_faculty"):
        if departments:
            faculty_ids = (
                FacultyResponsibility.objects.filter(_build_faculty_dept_q(departments))
                .values_list("user_id", flat=True)
            )
            return User.objects.filter(id__in=faculty_ids, role="faculty")
        return User.objects.filter(role="faculty")

    if target_audience == "all_staff":
        return User.objects.filter(role="staff")

    if target_audience == "all_placement_officers":
        return User.objects.filter(role="placement_officer")

    if target_audience == "all_training_officers":
        return User.objects.filter(role="training_officer")

    if target_audience == "all_internship_officers":
        return User.objects.filter(role="internship_officer")

    if target_audience == "all_users":
        return User.objects.all()

    return User.objects.none()


# ---------------------------------------------------------------------------
# Views
# ---------------------------------------------------------------------------


def _reads_by(user):
    """Prefetch only `user`'s read rows, into the attribute the serializer reads.

    Plain `prefetch_related("read_by")` would load every user's read row for
    every notification on the page — 10,000 rows per notification at target
    size — and the serializer's `read_by.filter(...)` then bypassed the cache
    anyway, one query per row. This loads at most one row per notification.
    """
    return Prefetch(
        "read_by",
        queryset=NotificationRead.objects.filter(user=user),
        to_attr=NotificationSerializer.READS_ATTR,
    )

class NotificationListCreate(generics.ListCreateAPIView):
    serializer_class = NotificationSerializer
    # Everyone authenticated reads their own notifications; everyone except a
    # student may create one. Which *audiences* each role may target is the
    # finer rule below, in ROLE_AUDIENCE_PERMISSIONS.
    permission_classes = [HasRole.of(*NOTIFICATION_AUTHORS, read_any=True)]

    def get_queryset(self):
        """
        Return notifications visible to the requesting user (or only those sent
        by the requesting user when `?sent=true`), ordered newest-first.

        Uses select_related to avoid N+1 on creator lookups, and
        prefetch_related to allow efficient is_read computation per notification.

        Supports optional query params:
        - ?sent=true         — return notifications created by the user
        - ?category=<value>  — filter by category
        - ?is_read=true|false — filter by read status
        """
        user = self.request.user
        sent_only = self.request.query_params.get("sent", "").lower() == "true"

        base_qs = (
            Notification.objects.filter(creator=user)
            if sent_only
            else visible_to(user)
        )
        qs = (
            base_qs
            .select_related("creator")
            .prefetch_related(_reads_by(user))
            .order_by("-created_at")
        )

        # Optional category filter
        category = self.request.query_params.get("category")
        if category:
            qs = qs.filter(category=category)

        # Optional read/unread filter
        is_read_param = self.request.query_params.get("is_read")
        if is_read_param is not None:
            want_read = is_read_param.lower() == "true"
            read_notification_ids = NotificationRead.objects.filter(
                user=user
            ).values_list("notification_id", flat=True)
            if want_read:
                qs = qs.filter(id__in=read_notification_ids)
            else:
                qs = qs.exclude(id__in=read_notification_ids)

        return qs

    @staticmethod
    def _parse_list_field(request_data, field_name, default=None):
        if hasattr(request_data, "getlist"):
            raw_values = request_data.getlist(field_name)
        else:
            raw_values = request_data.get(field_name, default if default is not None else "")

        if raw_values is None:
            return [] if default is None else list(default)
        if isinstance(raw_values, list):
            return [v.strip() for raw in raw_values for v in str(raw).split(",") if v.strip()]
        return [v.strip() for v in str(raw_values).split(",") if v.strip()]

    @classmethod
    def extract_and_validate_payload(cls, request, user, instance=None):
        """Shared payload validation for both notification creation and updates."""
        if "title" in request.data or instance is None:
            title = str(request.data.get("title", "")).strip()
        else:
            title = instance.title

        if "message" in request.data or instance is None:
            message = str(request.data.get("message", "")).strip()
        else:
            message = instance.message

        category = request.data.get(
            "category", instance.category if instance else "general"
        )
        target_audience = request.data.get(
            "target_audience", instance.target_audience if instance else "all_students"
        )

        if not title:
            return None, Response(
                {"error": "title is required."}, status=status.HTTP_400_BAD_REQUEST
            )
        if not message:
            return None, Response(
                {"error": "message is required."}, status=status.HTTP_400_BAD_REQUEST
            )

        valid_categories = {c[0] for c in Notification._meta.get_field("category").choices}
        if category not in valid_categories:
            return None, Response(
                {"error": f"Invalid category '{category}'. Valid: {sorted(valid_categories)}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        allowed_audiences = ROLE_AUDIENCE_PERMISSIONS.get(user.role, set())
        unchanged_existing_audience = (
            instance is not None and target_audience == instance.target_audience
        )
        if target_audience not in allowed_audiences and not unchanged_existing_audience:
            return None, Response(
                {
                    "error": (
                        f"Your role '{user.role}' is not allowed to target '{target_audience}'."
                    )
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        if "target_departments" in request.data or instance is None:
            departments = cls._parse_list_field(request.data, "target_departments")
        else:
            departments = list(instance.target_departments or [])

        if "target_academic_years" in request.data or instance is None:
            academic_years = cls._parse_list_field(request.data, "target_academic_years")
        else:
            academic_years = list(instance.target_academic_years or [])

        dept_scoped_roles = {"faculty", "department_coordinator"}
        if user.role in dept_scoped_roles and not unchanged_existing_audience:
            resp = (
                FacultyResponsibility.objects.filter(user=user)
                .exclude(department__isnull=True)
                .exclude(department="")
                .first()
            )
            if not resp:
                return None, Response(
                    {"error": "You do not have an assigned department to create notifications for."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            departments = [resp.department]

        files_list = request.FILES.getlist("files")
        if len(files_list) > 1:
            return None, Response(
                {"error": "Only 1 file can be uploaded per notification."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded_file = files_list[0] if files_list else None
        if uploaded_file:
            try:
                Notification._meta.get_field("files").run_validators(uploaded_file)
            except ValidationError as e:
                return None, Response(
                    {"error": "; ".join(e.messages)}, status=status.HTTP_400_BAD_REQUEST
                )

        return {
            "title": title,
            "message": message,
            "category": category,
            "target_audience": target_audience,
            "target_departments": departments,
            "target_academic_years": academic_years,
            "uploaded_file": uploaded_file,
        }, None

    def create(self, request, *args, **kwargs):
        """
        Create a notification and assign recipients based on the target_audience rule.
        """
        user = request.user
        payload, error_response = self.extract_and_validate_payload(request, user)
        if error_response is not None:
            return error_response

        title = payload["title"]
        message = payload["message"]
        category = payload["category"]
        target_audience = payload["target_audience"]
        departments = payload["target_departments"]
        academic_years = payload["target_academic_years"]
        uploaded_file = payload["uploaded_file"]

        # --- Create notification ---
        try:
            notification = Notification.objects.create(
                title=title,
                message=message,
                category=category,
                target_audience=target_audience,
                target_departments=departments,
                target_academic_years=academic_years,
                creator=user,
                files=uploaded_file,
            )

            # T-23: recipients are NOT materialised. The targeting metadata
            # stored above fully determines who receives this, and
            # `visible_to()` evaluates it at read time — so an "all students"
            # broadcast writes one row, not one per student.
            #
            # The websocket fan-out is still per-user, because a push has to be
            # addressed to somebody. It resolves ids lazily and uses them only
            # to pick channel groups; nothing is written to the database.
            recipient_ids = list(
                _resolve_recipients(
                    target_audience, departments, academic_years, user
                ).values_list("id", flat=True)
            )

            logger.info(
                "Notification %s created by user %s — %d recipients for audience '%s' "
                "(resolved at read time, not stored)",
                notification.id,
                user.id,
                len(recipient_ids),
                target_audience,
            )
            if not recipient_ids:
                logger.warning(
                    "Notification %s reaches 0 recipients (audience=%s, depts=%s, years=%s)",
                    notification.id,
                    target_audience,
                    departments,
                    academic_years,
                )

            from channels.layers import get_channel_layer
            from asgiref.sync import async_to_sync

            channel_layer = get_channel_layer()
            if channel_layer:
                for recipient_id in recipient_ids:
                    try:
                        async_to_sync(channel_layer.group_send)(
                            f"user_{recipient_id}_notifications",
                            {
                                "type": "new_notification",
                                "message": f"New notification: {title}",
                            },
                        )
                    except Exception as e:
                        logger.error(f"Failed to send websocket notification: {e}")

            serializer = self.get_serializer(notification)
            return Response(serializer.data, status=status.HTTP_201_CREATED)

        except Exception as exc:
            return Response(safe_error_payload(exc), status=status.HTTP_400_BAD_REQUEST)


class NotificationDetail(generics.RetrieveUpdateDestroyAPIView):
    """
    Retrieve, update, or delete a single notification.

    - GET: Accessible if the requesting user is a recipient (marks as read).
    - PUT/PATCH/DELETE: Restricted strictly to the notification's creator
      (or system_admin / superuser).
    """

    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        base = (
            Notification.objects.all()
            if (user.is_superuser or getattr(user, "role", None) == "system_admin")
            else visible_to(user, include_created=True)
        )
        return (
            base.select_related("creator")
            .prefetch_related(_reads_by(user))
        )

    @staticmethod
    def _ensure_can_modify(request, instance):
        if (
            instance.creator_id != request.user.id
            and not request.user.is_superuser
            and getattr(request.user, "role", None) != "system_admin"
        ):
            return Response(
                {"error": "Only the creator can edit or delete this notification."},
                status=status.HTTP_403_FORBIDDEN,
            )
        return None

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()

        # Mark as read only when the requester is an actual Inbox recipient
        if visible_to(request.user).filter(pk=instance.pk).exists():
            NotificationRead.objects.get_or_create(
                notification=instance,
                user=request.user,
            )

        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        forbidden = self._ensure_can_modify(request, instance)
        if forbidden is not None:
            return forbidden

        payload, error_response = NotificationListCreate.extract_and_validate_payload(
            request, request.user, instance=instance
        )
        if error_response is not None:
            return error_response

        instance.title = payload["title"]
        instance.message = payload["message"]
        instance.category = payload["category"]
        instance.target_audience = payload["target_audience"]
        instance.target_departments = payload["target_departments"]
        instance.target_academic_years = payload["target_academic_years"]

        remove_file = str(request.data.get("remove_file", "")).lower() == "true"
        old_file_name = instance.files.name if instance.files else None
        old_storage = instance.files.storage if instance.files else None

        if payload["uploaded_file"] is not None:
            instance.files = payload["uploaded_file"]
        elif remove_file:
            instance.files = None

        instance.save()

        if old_file_name and (payload["uploaded_file"] is not None or remove_file):
            if not instance.files or instance.files.name != old_file_name:
                try:
                    old_storage.delete(old_file_name)
                except Exception as exc:
                    logger.warning("Failed to delete old notification file %s: %s", old_file_name, exc)

        serializer = self.get_serializer(instance)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def partial_update(self, request, *args, **kwargs):
        return self.update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        forbidden = self._ensure_can_modify(request, instance)
        if forbidden is not None:
            return forbidden

        file_name = instance.files.name if instance.files else None
        storage = instance.files.storage if instance.files else None
        instance.delete()

        if file_name and storage:
            try:
                storage.delete(file_name)
            except Exception as exc:
                logger.warning("Failed to delete notification file %s: %s", file_name, exc)

        return Response(status=status.HTTP_204_NO_CONTENT)


class NotificationMarkRead(APIView):
    """
    PATCH /api/notifications/<pk>/mark-read/

    Idempotent endpoint to mark a notification as read for the requesting user.
    Returns 200 regardless of whether it was already read.
    """

    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        try:
            notification = visible_to(request.user).get(pk=pk)
        except Notification.DoesNotExist:
            return Response(
                {"error": "Notification not found or you are not a recipient."},
                status=status.HTTP_404_NOT_FOUND,
            )

        NotificationRead.objects.get_or_create(
            notification=notification,
            user=request.user,
        )
        return Response({"status": "marked_read"}, status=status.HTTP_200_OK)


class NotificationUnreadCount(APIView):
    """
    GET /api/notifications/unread-count/

    Returns the number of unread notifications for the requesting user.
    Useful for badge counters in nav bars.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        visible = visible_to(user)
        total = visible.count()
        read_count = NotificationRead.objects.filter(
            user=user, notification__in=visible
        ).count()
        unread = total - read_count
        return Response({"unread_count": unread}, status=status.HTTP_200_OK)