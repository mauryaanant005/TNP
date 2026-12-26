"""Institutional Notice PDF Generator & Digital Register Archive.

Generates an A4 PDF copy for any notice across all 5 TCET notice categories
(Placement, Internship, Training, Infrastructure, Duty Chart) and stores it on
`Notice.pdf_file` under an unguessable UUID path in `MEDIA_ROOT`.

Rendering strategy:
1. Primary (Production Docker / Linux): WeasyPrint HTML -> PDF with TCET
   repeating letterhead, watermark, footer, category-specific tables, and Copy To.
2. Local Windows Dev Fallback (when GTK/Pango DLLs are absent): Headless Edge
   or Chrome `--print-to-pdf` from the same HTML document.
3. Minimal Pure-Python Fallback (e.g. stripped CI containers): Valid `%PDF-1.4`
   structured text archive built with zero native dependencies.
"""

from __future__ import annotations

import base64
import html
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import uuid
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from django.conf import settings
from django.core.files.base import ContentFile
from django.utils import timezone

logger = logging.getLogger(__name__)

_EXPLICIT_BULLET_PREFIX = re.compile(r"^(?:[•●◦▪]|\-\s+|\*\s+|\d+[.)]\s+)")


def _esc(val: Any) -> str:
    return html.escape(str(val or ""), quote=True)


def _strip_bullet_prefix(line: str) -> str:
    line = re.sub(r"^[•●◦▪\-*\s]+", "", str(line or ""))
    line = re.sub(r"^\d+[.)]\s*", "", line)
    return line.strip()


def _format_display_date(val: Any) -> str:
    if not val:
        return ""
    if isinstance(val, datetime):
        return val.strftime("%d/%m/%Y")
    if isinstance(val, date):
        return val.strftime("%d/%m/%Y")
    clean = str(val).strip()
    if re.match(r"^\d{2}[/.]\d{2}[/.]\d{4}$", clean):
        return clean
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", clean)
    if m:
        return f"{m.group(3)}/{m.group(2)}/{m.group(1)}"
    return clean


def _format_deadline_sentence(deadline: Any, deadline_text: str = "") -> str:
    if deadline_text and deadline_text.strip():
        return deadline_text.strip()
    if not deadline:
        return ""
    if isinstance(deadline, (date, datetime)):
        return f"All the eligible and interested students are required to register their names online latest by {deadline.strftime('%d.%m.%Y')} by 10.00 am."
    clean = str(deadline).strip()
    if clean.lower().startswith("all the eligible"):
        return clean
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", clean)
    if m:
        return f"All the eligible and interested students are required to register their names online latest by {m.group(3)}.{m.group(2)}.{m.group(1)} by 10.00 am."
    return f"All the eligible and interested students are required to register their names online latest by {clean}."


@lru_cache(maxsize=4)
def _asset_data_uri(rel_path: str) -> str:
    base_dir = Path(getattr(settings, "BASE_DIR", "."))
    candidates = [
        base_dir / "client_app" / "src" / "assets" / rel_path,
        base_dir / "assets" / rel_path,
    ]
    for path in candidates:
        if path.is_file():
            try:
                encoded = base64.b64encode(path.read_bytes()).decode("ascii")
                return f"data:image/png;base64,{encoded}"
            except Exception:
                logger.warning("Failed reading TCET image asset: %s", path, exc_info=True)
    return ""


def _render_rich_bullets_html(text: str, *, compact: bool = True) -> str:
    if not text or not str(text).strip():
        return ""
    raw_lines = [line.strip() for line in str(text).splitlines() if line.strip()]
    if not raw_lines:
        return ""

    list_cls = "cell-list" if compact else "notice-bullets"
    sub_cls = "cell-subheading" if compact else "notice-subheading"
    has_explicit = any(_EXPLICIT_BULLET_PREFIX.match(line) for line in raw_lines)
    if not has_explicit:
        items = "".join(f"<li>{_esc(_strip_bullet_prefix(l))}</li>" for l in raw_lines if _strip_bullet_prefix(l))
        return f'<ul class="{list_cls}">{items}</ul>' if items else ""

    blocks: List[Tuple[str, Any]] = []
    for line in raw_lines:
        if _EXPLICIT_BULLET_PREFIX.match(line):
            cleaned = _strip_bullet_prefix(line)
            if not cleaned:
                continue
            if blocks and blocks[-1][0] == "list":
                blocks[-1][1].append(cleaned)
            else:
                blocks.append(("list", [cleaned]))
        else:
            blocks.append(("heading", _strip_bullet_prefix(line)))

    parts: List[str] = []
    for kind, val in blocks:
        if kind == "heading":
            parts.append(f'<div class="{sub_cls}">{_esc(val)}</div>')
        else:
            items = "".join(f"<li>{_esc(item)}</li>" for item in val)
            parts.append(f'<ul class="{list_cls}">{items}</ul>')
    return "".join(parts)


def _render_multiline_html(text: str, *, compact: bool = True) -> str:
    lines = [_strip_bullet_prefix(l) for l in str(text or "").splitlines() if l.strip()]
    if not lines:
        return ""
    if len(lines) == 1:
        return f"<span>{_esc(lines[0])}</span>"
    return _render_rich_bullets_html(text, compact=compact)


def _render_copyto_html(*, for_internship_or_training: bool = False) -> str:
    fourth = "T&amp;P Coordinator" if for_internship_or_training else "All HODs"
    return (
        '<div class="copyto-block">'
        '<div class="copyto-header">Copy to:</div>'
        '<table class="copyto-table"><tbody>'
        '<tr>'
        '<td class="copyto-recipient">Principal</td>'
        '<td rowspan="2" class="copyto-brace">&#125;</td>'
        '<td rowspan="2" class="copyto-note">---------------For kind information please</td>'
        '</tr>'
        '<tr><td class="copyto-recipient">Vice-Principal</td></tr>'
        '<tr>'
        '<td class="copyto-recipient">All Deans</td>'
        '<td rowspan="4" class="copyto-brace-tall">&#125;</td>'
        '<td rowspan="4" class="copyto-note">-------For necessary communication</td>'
        '</tr>'
        f'<tr><td class="copyto-recipient">{fourth}</td></tr>'
        '<tr><td class="copyto-recipient">Website</td></tr>'
        '<tr><td class="copyto-recipient">Notice Board of TCET</td></tr>'
        '</tbody></table></div>'
    )


def _render_signature_html(name: str, designation: str, *, include_sd: bool = True) -> str:
    clean_name = (name or "").strip() or "(Dr. Zahir Aalam)"
    if not clean_name.startswith("("):
        clean_name = f"({clean_name.strip('()')})"
    clean_desig = (designation or "").strip() or "Dean (TP&amp;IL)"
    sd_html = '<p class="sig-sd">Sd/-</p>' if include_sd else ""
    return (
        '<div class="sig-row"><div class="sig-box">'
        f"{sd_html}"
        f'<p class="sig-name">{_esc(clean_name)}</p>'
        f'<p class="sig-desig">{_esc(clean_desig)}</p>'
        "</div></div>"
    )


def _parse_json_list(raw: Any) -> List[Dict[str, Any]]:
    if isinstance(raw, list):
        return [r for r in raw if isinstance(r, dict)]
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return [r for r in parsed if isinstance(r, dict)]
        except Exception:
            pass
    return []


_ROLE_FIELD_SPECS = [
    ("batch", "Batch", "inline"),
    ("eligibility_criteria", "Eligibility Criteria", "multiline"),
    ("roles_responsibilities", "Role & Responsibility", "bullets"),
    ("skills", "Skills Required", "bullets"),
    ("stipend", "Stipend", "inline"),
    ("compensation", "Compensation (CTC)", "inline"),
    ("internship_duration", "Duration", "inline"),
    ("mode", "Mode", "inline"),
    ("job_profile", "Job Profile", "inline"),
    ("job_description", "Job Details", "multiline"),
    ("location", "Location", "inline"),
    ("offer_type", "Offer Type", "inline"),
    ("additional_requirements", "Additional Details", "multiline"),
]


def _render_placement_body(notice) -> str:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    placement_roles = custom.get("placementRoles")
    if not isinstance(placement_roles, list):
        placement_roles = custom.get("placement_roles")
    roles_list = [r for r in (placement_roles or []) if isinstance(r, dict)]
    active_roles = [
        r for r in roles_list
        if any(str(r.get(k) or "").strip() for k in ("designation", "compensation", "stipend", "roles_responsibilities", "skills", "job_profile", "eligibility_criteria"))
    ]

    layout_mode = str(custom.get("roleTableLayout") or custom.get("role_table_layout") or "horizontal").strip().lower()
    if layout_mode != "vertical":
        layout_mode = "horizontal"

    parts: List[str] = []
    parts.append(_render_top_meta_and_sr(notice))
    parts.append(f'<p class="to-row"><strong>To:</strong> {_esc(notice.to or "")}</p>')
    parts.append(f'<p class="sub-row"><strong>Sub:</strong> {_esc(notice.subject or "")}</p>')

    clause_idx = 0

    def next_clause() -> str:
        nonlocal clause_idx
        clause_idx += 1
        return f"{clause_idx}."

    if (notice.intro or "").strip():
        parts.append(f'<div class="clause"><span class="clause-num">{next_clause()}</span><div class="clause-body">{_esc(notice.intro)}</div></div>')

    any_role_elig = any(str(r.get("eligibility_criteria") or "").strip() for r in active_roles)
    if (notice.eligibility_criteria or "").strip() and not (len(active_roles) >= 2 and any_role_elig):
        elig_html = _render_multiline_html(notice.eligibility_criteria, compact=False)
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><strong>Eligibility Criteria:</strong> {elig_html}</div></div>'
        )

    if len(active_roles) == 1:
        role = active_roles[0]
        if str(role.get("designation") or "").strip():
            parts.append(
                f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
                f'<div class="clause-body"><strong>Designation:</strong> {_esc(role["designation"].strip())}</div></div>'
            )
        for key, label, mode in _ROLE_FIELD_SPECS:
            if key == "eligibility_criteria" and (notice.eligibility_criteria or "").strip() and not any_role_elig:
                continue
            val = str(role.get(key) or "").strip()
            if not val:
                continue
            if key == "offer_type" and val.lower() == "regular":
                continue
            if key == "additional_requirements" and str(role.get("mode") or "").strip():
                continue
            val_html = (
                _render_rich_bullets_html(val, compact=False)
                if mode == "bullets"
                else _render_multiline_html(val, compact=False)
                if mode == "multiline"
                else _esc(val)
            )
            parts.append(
                f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
                f'<div class="clause-body"><strong>{_esc(label)}:</strong> {val_html}</div></div>'
            )
    elif len(active_roles) >= 2:
        parts.append(f'<div class="clause" style="margin-bottom:4px;"><span class="clause-num">{next_clause()}</span><div class="clause-body"><strong>Job Details:</strong></div></div>')
        if layout_mode == "horizontal":
            for start in range(0, len(active_roles), 3):
                group = active_roles[start:start + 3]
                label_w = 15 if len(group) == 3 else (18 if len(group) == 2 else 22)
                col_w = (100 - label_w) / len(group)
                visible_specs = [
                    spec for spec in _ROLE_FIELD_SPECS
                    if any(
                        str(r.get(spec[0]) or "").strip()
                        and not (spec[0] == "offer_type" and str(r.get(spec[0]) or "").strip().lower() == "regular")
                        and not (spec[0] == "additional_requirements" and str(r.get("mode") or "").strip())
                        for r in group
                    )
                ]
                ths = f'<th style="width:{label_w}%">Designations</th>' + "".join(
                    f'<th style="width:{col_w:.2f}%">{_esc(str(r.get("designation") or f"Role {idx+1}").strip())}</th>'
                    for idx, r in enumerate(group)
                )
                rows_html = []
                for key, label, mode in visible_specs:
                    cells = []
                    for r in group:
                        raw_val = str(r.get(key) or "").strip()
                        if key == "offer_type" and raw_val.lower() == "regular":
                            raw_val = ""
                        if key == "additional_requirements" and str(r.get("mode") or "").strip():
                            raw_val = ""
                        is_center = mode == "inline" or (key == "eligibility_criteria" and not _EXPLICIT_BULLET_PREFIX.match(raw_val))
                        cls = ' class="val-center"' if is_center else ""
                        if not raw_val:
                            inner = ""
                        elif mode == "bullets":
                            inner = _render_rich_bullets_html(raw_val, compact=True)
                        elif mode == "multiline":
                            inner = _render_multiline_html(raw_val, compact=True)
                        else:
                            inner = _esc(raw_val).replace("\n", "<br/>")
                        cells.append(f"<td{cls}>{inner}</td>")
                    rows_html.append(f'<tr><td class="particular-cell">{_esc(label)}</td>{"".join(cells)}</tr>')
                parts.append(f'<table class="role-table"><thead><tr>{ths}</tr></thead><tbody>{"".join(rows_html)}</tbody></table>')
        else:
            active_specs = [
                spec for spec in _ROLE_FIELD_SPECS
                if any(str(r.get(spec[0]) or "").strip() for r in active_roles)
            ][:6]
            ths = "<th>Designation</th>" + "".join(f"<th>{_esc(s[1])}</th>" for s in active_specs)
            rows_html = []
            for idx, r in enumerate(active_roles):
                tds = [f'<td class="particular-cell">{_esc(str(r.get("designation") or f"Role {idx+1}").strip())}</td>']
                for key, _lbl, mode in active_specs:
                    raw_val = str(r.get(key) or "").strip()
                    inner = (
                        _render_rich_bullets_html(raw_val, compact=True)
                        if mode == "bullets"
                        else _render_multiline_html(raw_val, compact=True)
                        if mode == "multiline"
                        else _esc(raw_val)
                    ) if raw_val else ""
                    tds.append(f"<td>{inner}</td>")
                rows_html.append(f'<tr>{"".join(tds)}</tr>')
            parts.append(f'<table class="role-table"><thead><tr>{ths}</tr></thead><tbody>{"".join(rows_html)}</tbody></table>')
    else:
        table_rows = _parse_json_list(custom.get("table_data") or notice.roles)
        if table_rows:
            body_rows = "".join(
                f"<tr><td>{_esc(r.get('type') or 'Regular')}</td><td>{_esc(r.get('salary') or 'Not specified')}</td><td>{_esc(r.get('position') or 'Not specified')}</td></tr>"
                for r in table_rows
            )
            parts.append(
                '<table class="role-table"><thead><tr><th>Type</th><th>CTC</th><th>Position</th></tr></thead>'
                f"<tbody>{body_rows}</tbody></table>"
            )

    any_role_loc = any(str(r.get("location") or "").strip() for r in active_roles)
    if (notice.location or "").strip() and not any_role_loc:
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><strong>Location:</strong> {_esc(notice.location)}</div></div>'
        )
    if (notice.walk_in_interview or "").strip():
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><strong>Selection Process:</strong> {_render_multiline_html(notice.walk_in_interview, compact=False)}</div></div>'
        )
    if (notice.about or "").strip():
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><strong>About Company:</strong> {_esc(notice.about)}</div></div>'
        )

    college_link = str(custom.get("college_registration_link") or "").strip()
    deadline_txt = _format_deadline_sentence(notice.deadline, str(custom.get("deadline_text") or ""))
    if deadline_txt or college_link:
        dl_line = _esc(deadline_txt or "All the eligible and interested students are required to register their names online.")
        link_line = (
            f'<div style="margin-top:3px;"><strong>Link for College Registration:</strong> '
            f'<a class="notice-link" href="{_esc(college_link)}">{_esc(college_link)}</a></div>'
            if college_link
            else ""
        )
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><div>{dl_line}</div>{link_line}</div></div>'
        )

    comp_link = (notice.company_registration_link or "").strip()
    if comp_link:
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body">Students are advised to see the website '
            f'<a class="notice-link" href="{_esc(comp_link)}">{_esc(comp_link)}</a> '
            f'before registering their names for the campus drive.</div></div>'
        )

    closing_html = (
        f'<div class="closing-atomic">'
        f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
        f'<div class="clause-body">All the registered students will receive mails from company or T&amp;P Cell regarding the process.</div></div>'
        + (f'<p class="note-box"><strong>Note:</strong> {_esc(notice.note)}</p>' if (notice.note or "").strip() else "")
        + _render_signature_html(notice.from_field, notice.from_designation)
        + _render_copyto_html(for_internship_or_training=False)
        + "</div>"
    )
    parts.append(closing_html)
    return "".join(parts)


def _render_internship_body(notice) -> str:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    parts = [
        _render_top_meta_and_sr(notice),
        f'<p class="to-row"><strong>To:</strong> {_esc(notice.to or "")}</p>',
        f'<p class="sub-row"><strong>Sub:</strong> {_esc(notice.subject or "")}</p>',
    ]
    clause_idx = 0

    def next_clause() -> str:
        nonlocal clause_idx
        clause_idx += 1
        return f"{clause_idx}."

    if (notice.intro or "").strip():
        parts.append(f'<div class="clause"><span class="clause-num">{next_clause()}</span><div class="clause-body">{_esc(notice.intro)}</div></div>')
    if (notice.eligibility_criteria or "").strip():
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><strong>Eligibility Criteria:</strong> {_render_multiline_html(notice.eligibility_criteria, compact=False)}</div></div>'
        )

    roles_data = _parse_json_list(custom.get("roles_data") or custom.get("table_data") or notice.roles)
    layout_mode = str(custom.get("roleTableLayout") or custom.get("role_table_layout") or "horizontal").strip().lower()
    if layout_mode != "vertical":
        layout_mode = "horizontal"

    def _fmt_branches(raw_branches: Any) -> str:
        if isinstance(raw_branches, list):
            clean = [str(b).strip() for b in raw_branches if str(b).strip()]
            return ", ".join(clean)
        return str(raw_branches or "").strip()

    if len(roles_data) == 1:
        r = roles_data[0]
        desig = str(r.get("designation") or r.get("position") or "").strip()
        if desig:
            parts.append(
                f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
                f'<div class="clause-body"><strong>Designation:</strong> {_esc(desig)}</div></div>'
            )
        resp = str(r.get("roles_responsibilities") or custom.get("roles_responsibilities") or "").strip()
        if resp:
            parts.append(
                f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
                f'<div class="clause-body"><strong>Roles &amp; Responsibilities:</strong> {_render_rich_bullets_html(resp, compact=False)}</div></div>'
            )
        skills = str(r.get("skills") or notice.skill_required or "").strip()
        if skills:
            parts.append(
                f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
                f'<div class="clause-body"><strong>Skills Required:</strong> {_render_rich_bullets_html(skills, compact=False)}</div></div>'
            )
        dur = f"{r.get('duration_value', '')} {r.get('duration_unit', '')}".strip() or str(r.get("duration") or "").strip()
        if dur:
            parts.append(
                f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
                f'<div class="clause-body"><strong>Internship Duration:</strong> {_esc(dur)}</div></div>'
            )
        stipend = str(r.get("stipend") or r.get("salary") or "Not Specified").strip()
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><strong>Stipend:</strong> {_esc(stipend)}</div></div>'
        )
    elif len(roles_data) > 1:
        parts.append(
            f'<div class="clause" style="margin-bottom:4px;"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><strong>Role Details:</strong></div></div>'
        )
        if layout_mode == "horizontal":
            for start in range(0, len(roles_data), 3):
                group = roles_data[start:start + 3]
                label_w = 16 if len(group) == 3 else (19 if len(group) == 2 else 22)
                col_w = (100 - label_w) / len(group)
                ths = f'<th style="width:{label_w}%">Designations</th>' + "".join(
                    f'<th style="width:{col_w:.2f}%">{_esc(str(r.get("designation") or r.get("position") or f"Role {i+1}").strip())}</th>'
                    for i, r in enumerate(group)
                )
                rows_html = []
                branches_vals = [_fmt_branches(r.get("eligible_branches") or custom.get("eligible_branches")) for r in group]
                if any(branches_vals):
                    rows_html.append(
                        '<tr><td class="particular-cell">Eligible Branches</td>'
                        + "".join(f'<td class="val-center">{_esc(v)}</td>' for v in branches_vals)
                        + "</tr>"
                    )
                resp_vals = [str(r.get("roles_responsibilities") or custom.get("roles_responsibilities") or "").strip() for r in group]
                if any(resp_vals):
                    rows_html.append(
                        '<tr><td class="particular-cell">Roles &amp; Responsibilities</td>'
                        + "".join(f"<td>{_render_rich_bullets_html(v, compact=True) if v else ''}</td>" for v in resp_vals)
                        + "</tr>"
                    )
                skill_vals = [str(r.get("skills") or notice.skill_required or "").strip() for r in group]
                if any(skill_vals):
                    rows_html.append(
                        '<tr><td class="particular-cell">Skills Required</td>'
                        + "".join(f"<td>{_render_rich_bullets_html(v, compact=True) if v else ''}</td>" for v in skill_vals)
                        + "</tr>"
                    )
                stipend_vals = [str(r.get("stipend") or r.get("salary") or "Not Specified").strip() for r in group]
                rows_html.append(
                    '<tr><td class="particular-cell">Stipend</td>'
                    + "".join(f'<td class="val-center">{_esc(v)}</td>' for v in stipend_vals)
                    + "</tr>"
                )
                dur_vals = [f"{r.get('duration_value', '')} {r.get('duration_unit', '')}".strip() or str(r.get("duration") or "").strip() for r in group]
                if any(dur_vals):
                    rows_html.append(
                        '<tr><td class="particular-cell">Duration</td>'
                        + "".join(f'<td class="val-center">{_esc(v)}</td>' for v in dur_vals)
                        + "</tr>"
                    )
                parts.append(f'<table class="role-table"><thead><tr>{ths}</tr></thead><tbody>{"".join(rows_html)}</tbody></table>')
        else:
            ths = "<th>Designation</th><th>Eligible Branches</th><th>Skills</th><th>Roles &amp; Responsibilities</th><th>Stipend</th><th>Duration</th>"
            trs = []
            for r in roles_data:
                desig = r.get("designation") or r.get("position") or "Intern"
                branches = _fmt_branches(r.get("eligible_branches") or custom.get("eligible_branches"))
                stipend = str(r.get("stipend") or r.get("salary") or "Not Specified")
                dur = f"{r.get('duration_value', '')} {r.get('duration_unit', '')}".strip() or str(r.get("duration") or "")
                resp = str(r.get("roles_responsibilities") or custom.get("roles_responsibilities") or "")
                skills = str(r.get("skills") or notice.skill_required or "")
                trs.append(
                    f"<tr><td class=\"particular-cell\">{_esc(desig)}</td>"
                    f"<td class=\"val-center\">{_esc(branches)}</td>"
                    f"<td>{_render_rich_bullets_html(skills, compact=True)}</td>"
                    f"<td>{_render_rich_bullets_html(resp, compact=True)}</td>"
                    f"<td class=\"val-center\">{_esc(stipend)}</td>"
                    f"<td class=\"val-center\">{_esc(dur)}</td></tr>"
                )
            parts.append(f'<table class="role-table"><thead><tr>{ths}</tr></thead><tbody>{"".join(trs)}</tbody></table>')
    elif (custom.get("roles_responsibilities") or "").strip():
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><strong>Role &amp; Responsibilities:</strong> {_render_rich_bullets_html(str(custom.get("roles_responsibilities")), compact=False)}</div></div>'
        )

    if (notice.location or "").strip():
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><strong>Location:</strong> {_esc(notice.location)}</div></div>'
        )
    college_link = str(custom.get("college_registration_link") or notice.company_registration_link or "").strip()
    deadline_txt = _format_deadline_sentence(notice.deadline, str(custom.get("deadline_text") or ""))
    if deadline_txt or college_link:
        parts.append(
            f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
            f'<div class="clause-body"><div>{_esc(deadline_txt)}</div>'
            + (f'<div style="margin-top:3px;"><strong>Register on the College Link:</strong> <a class="notice-link" href="{_esc(college_link)}">{_esc(college_link)}</a></div>' if college_link else "")
            + "</div></div>"
        )

    parts.append(
        '<div class="closing-atomic">'
        f'<div class="clause"><span class="clause-num">{next_clause()}</span>'
        '<div class="clause-body">All the registered students will receive mails from company or T&amp;P Cell regarding the process.</div></div>'
        + _render_signature_html(notice.from_field, notice.from_designation)
        + _render_copyto_html(for_internship_or_training=True)
        + "</div>"
    )
    return "".join(parts)


def _render_training_body(notice) -> str:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    parts = [
        _render_top_meta_and_sr(notice),
        f'<p class="to-row"><strong>To:</strong> {_esc(notice.to or "")}</p>',
        f'<p class="sub-row"><strong>Sub:</strong> {_esc(notice.subject or "")}</p>',
    ]
    if (notice.intro or "").strip():
        parts.append(f'<p class="body-para">{_esc(notice.intro)}</p>')
    if (notice.eligibility_criteria or "").strip():
        parts.append(f'<p class="body-para"><strong>Eligibility Criteria:</strong> {_esc(notice.eligibility_criteria)}</p>')

    kv_rows = []
    for key, label in [
        ("organiser", "Organiser"),
        ("topic", "Topic"),
        ("session_date", "Date"),
        ("session_time", "Time"),
        ("mode", "Mode / Venue"),
    ]:
        val = str(custom.get(key) or "").strip()
        if val:
            kv_rows.append(f"<tr><td class=\"particular-cell\" style=\"width:24%\">{label}</td><td>{_esc(val)}</td></tr>")
    if kv_rows:
        if custom.get("details_heading"):
            parts.append(f'<p class="body-para" style="font-weight:700;">{_esc(custom.get("details_heading"))}</p>')
        parts.append(f'<table class="role-table"><tbody>{"".join(kv_rows)}</tbody></table>')

    reasons = custom.get("reasons_to_attend")
    if isinstance(reasons, list) and reasons:
        bullets = "".join(f"<li>{_esc(x)}</li>" for x in reasons if str(x).strip())
        if bullets:
            parts.append(f'<p class="body-para" style="font-weight:700;margin-top:6px;">Reasons to Attend:</p><ul class="notice-bullets">{bullets}</ul>')

    reg_link = (notice.company_registration_link or custom.get("college_registration_link") or "").strip()
    if reg_link:
        parts.append(f'<p class="body-para"><strong>Registration Link:</strong> <a class="notice-link" href="{_esc(reg_link)}">{_esc(reg_link)}</a></p>')

    parts.append(
        '<div class="closing-atomic">'
        + (f'<p class="note-box"><strong>Note:</strong> {_esc(notice.note)}</p>' if (notice.note or "").strip() else "")
        + _render_signature_html(notice.from_field, notice.from_designation)
        + _render_copyto_html(for_internship_or_training=True)
        + "</div>"
    )
    return "".join(parts)


def _render_infrastructure_body(notice) -> str:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    form_data = custom.get("formData") if isinstance(custom.get("formData"), dict) else custom
    ref_no = str(notice.sr_no or form_data.get("refNo") or "").strip()
    formatted_date = _format_display_date(notice.date)

    to_lines = [
        x for x in [
            "To",
            form_data.get("toName"),
            form_data.get("toDesignation"),
            form_data.get("toInstitution") or notice.to,
            form_data.get("toAddressLine1"),
            form_data.get("toCity"),
        ] if str(x or "").strip()
    ]
    sender_lines = [
        x for x in [
            formatted_date,
            form_data.get("senderName") or notice.from_field,
            form_data.get("senderDesignation") or notice.from_designation,
            form_data.get("senderInstitution"),
            form_data.get("senderAddressLine1"),
        ] if str(x or "").strip()
    ]

    rows = form_data.get("tableRows") or _parse_json_list(custom.get("table_data") or notice.roles)
    trs = "".join(
        f'<tr><td class="particular-cell">{_esc(r.get("particulars") or r.get("category") or "")}</td>'
        f'<td>{_esc(r.get("requirements") or "").replace(chr(10), "<br/>")}</td>'
        f'<td>{_esc(r.get("remarks") or "").replace(chr(10), "<br/>")}</td></tr>'
        for r in (rows or []) if isinstance(r, dict)
    )
    table_html = (
        '<table class="role-table"><thead><tr><th style="width:20%">Particulars</th><th style="width:52%">Requirements</th><th style="width:28%">Remark</th></tr></thead>'
        f"<tbody>{trs}</tbody></table>"
        if trs
        else ""
    )

    return (
        '<div class="top-doc-grid">'
        '<span class="doc-code">TCET/FRM/MP-04/11</span>'
        '<div class="top-center-titles"><div class="top-cell-title">Training and Placement Cell</div></div>'
        '<span class="doc-revision">Revision: B</span>'
        "</div>"
        '<div style="display:flex;justify-content:space-between;margin:8px 0;font-size:12px;">'
        f'<div><div><strong>Ref No.:</strong> {_esc(ref_no)}</div>{"<br/>".join(_esc(l) for l in to_lines)}</div>'
        f'<div style="text-align:left;min-width:170px;">{"<br/>".join(_esc(l) for l in sender_lines)}</div>'
        "</div>"
        f'<p class="sub-row"><strong>Sub:</strong> {_esc(notice.subject or form_data.get("subject") or "")}</p>'
        + (f'<p class="body-para"><strong>{_esc(form_data.get("salutation"))}</strong></p>' if form_data.get("salutation") else "")
        + (f'<p class="body-para">{_esc(form_data.get("introParagraph") or notice.intro)}</p>' if (form_data.get("introParagraph") or notice.intro) else "")
        + table_html
        + (f'<p class="note-box"><strong>Note:</strong> {_esc(notice.note or form_data.get("note"))}</p>' if (notice.note or form_data.get("note")) else "")
        + '<div class="closing-atomic">'
        + (f'<p class="body-para">{_esc(form_data.get("closingParagraph"))}</p>' if form_data.get("closingParagraph") else "")
        + _render_signature_html(form_data.get("signatoryName") or notice.from_field, form_data.get("signatoryDesignation") or notice.from_designation, include_sd=False)
        + (f'<p class="body-para"><strong><u>Copy to:</u></strong> {_esc(form_data.get("copyTo"))}</p>' if form_data.get("copyTo") else _render_copyto_html())
        + "</div>"
    )


def _render_duty_chart_body(notice) -> str:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    table_data = custom.get("tableData") or _parse_json_list(notice.roles)
    event_dates = custom.get("eventDates") or []
    parts = [
        _render_top_meta_and_sr(notice),
        f'<p class="to-row"><strong>To:</strong> {_esc(notice.to or "")}</p>',
        f'<p class="sub-row"><strong>Sub:</strong> {_esc(notice.subject or "")}</p>',
    ]
    if (notice.intro or "").strip():
        parts.append(f'<p class="body-para">{_esc(notice.intro)}</p>')

    date_ths = "".join(f"<th>{_esc(_format_display_date(d))}</th>" for d in event_dates)
    trs = []
    for idx, row in enumerate(table_data, start=1):
        if not isinstance(row, dict):
            continue
        duty_map = row.get("dutyDates") if isinstance(row.get("dutyDates"), dict) else {}
        date_tds = "".join(f'<td class="val-center">{"✓" if duty_map.get(d) else ""}</td>' for d in event_dates)
        trs.append(
            f'<tr><td class="val-center">{idx}</td>'
            f'<td>{_esc(row.get("name") or "")}</td>'
            f'<td>{_esc(row.get("designation") or "")}</td>'
            f'<td class="val-center">{_esc(row.get("department") or "")}</td>'
            f'<td class="val-center">{_esc(row.get("reportingTime") or "")}</td>'
            f'{date_tds}'
            f'<td>{_esc(row.get("roles") or "")}</td></tr>'
        )
    if trs:
        parts.append(
            '<table class="role-table"><thead><tr>'
            "<th>Sr.</th><th>Name of Faculty</th><th>Designation</th><th>Dept</th><th>Reporting Time</th>"
            f"{date_ths}<th>Roles &amp; Responsibilities</th>"
            f'</tr></thead><tbody>{"".join(trs)}</tbody></table>'
        )
    parts.append(
        '<div class="closing-atomic">'
        + (f'<p class="note-box"><strong>Note:</strong> {_esc(notice.note)}</p>' if (notice.note or "").strip() else "")
        + _render_signature_html(notice.from_field or "Dr. B. K. Mishra", notice.from_designation or "Principal", include_sd=False)
        + _render_copyto_html()
        + "</div>"
    )
    return "".join(parts)


def _render_top_meta_and_sr(notice) -> str:
    return (
        '<div class="top-doc-grid">'
        '<span class="doc-code">TCET/FRM/MP-04/11</span>'
        '<div class="top-center-titles">'
        '<div class="top-cell-title">Training and Placement Cell</div>'
        '<h2 class="notice-heading">NOTICE</h2>'
        '</div>'
        '<span class="doc-revision">Revision: B</span>'
        '</div>'
        '<div class="sr-date-row">'
        f'<span><strong>Sr. No:</strong> {_esc(notice.sr_no or f"Notice #{notice.id}")}</span>'
        f'<span><strong>Date:</strong> {_esc(_format_display_date(notice.date))}</span>'
        '</div>'
    )


def build_notice_html(notice, *, for_browser: bool = False) -> str:
    """Build complete standalone A4 HTML+CSS document for any of the 5 notice categories."""
    cat = str(getattr(notice, "notice_type", "Placement") or "Placement").strip().lower()
    if cat in ("internship", "int"):
        body_inner = _render_internship_body(notice)
    elif cat in ("training", "trg"):
        body_inner = _render_training_body(notice)
    elif cat in ("infrastructure", "infra"):
        body_inner = _render_infrastructure_body(notice)
    elif cat in ("duty chart", "dutychart", "dc"):
        body_inner = _render_duty_chart_body(notice)
    else:
        body_inner = _render_placement_body(notice)

    header_uri = _asset_data_uri("tcet header.png")
    footer_uri = _asset_data_uri("tcet footer.png")
    watermark_uri = _asset_data_uri("img/logo.png")

    header_tag = f'<img src="{header_uri}" alt="TCET Header" class="header-img" />' if header_uri else ""
    footer_tag = f'<img src="{footer_uri}" alt="TCET Footer" class="footer-img" />' if footer_uri else ""
    watermark_tag = f'<img src="{watermark_uri}" alt="" class="watermark-img" />' if watermark_uri else ""

    if for_browser:
        page_css = """
        @page { size: A4 portrait; margin: 0; }
        body { margin: 0; padding: 0; width: 210mm; background: #fff; font-family: Arial, Helvetica, sans-serif; color: #000; }
        .page-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        .page-table > thead { display: table-header-group; }
        .page-table > tfoot { display: table-footer-group; }
        .page-table > tfoot > tr > td { height: 26.5mm; padding: 0; border: none; }
        .footer-fixed { position: fixed; bottom: 5mm; left: 0; right: 0; width: 100%; }
        .doc-body { padding: 0 8mm 3mm 8mm; position: relative; z-index: 1; }
        .header-img, .footer-img { width: 100%; height: auto; display: block; }
        .watermark-img { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 92mm; opacity: 0.075; z-index: 0; }
        """
        content_shell = (
            f"{watermark_tag}"
            f'<table class="page-table">'
            f'<thead><tr><td style="padding:0;border:none;">{header_tag}</td></tr></thead>'
            f'<tbody><tr><td style="padding:0;border:none;"><div class="doc-body">{body_inner}</div></td></tr></tbody>'
            f'<tfoot><tr><td><div class="footer-fixed">{footer_tag}</div></td></tr></tfoot>'
            f"</table>"
        )
    else:
        page_css = """
        @page {
          size: A4 portrait;
          margin: 43mm 8mm 27mm 8mm;
          @top-center {
            content: element(tcetHeader);
            width: 210mm;
          }
          @bottom-center {
            content: element(tcetFooter);
            width: 210mm;
          }
        }
        body { margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; color: #000000; font-size: 9.5pt; line-height: 1.32; }
        .running-header { position: running(tcetHeader); width: 210mm; margin: 0; padding: 0; }
        .running-footer { position: running(tcetFooter); width: 210mm; margin: 0 0 4mm 0; padding: 0; }
        .header-img, .footer-img { width: 210mm; height: auto; display: block; }
        .watermark-img { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 92mm; opacity: 0.075; z-index: -1; }
        .doc-body { position: relative; }
        """
        content_shell = (
            f'<div class="running-header">{header_tag}</div>'
            f'<div class="running-footer">{footer_tag}</div>'
            f"{watermark_tag}"
            f'<div class="doc-body">{body_inner}</div>'
        )

    shared_css = """
    * { box-sizing: border-box; }
    .top-doc-grid { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 4px; font-weight: 700; font-size: 9.5pt; color: #000; }
    .top-center-titles { text-align: center; margin-top: 6px; flex: 1; }
    .top-cell-title { font-size: 10pt; font-weight: 700; line-height: 1.2; color: #000; }
    .notice-heading { margin: 0; font-size: 10pt; font-weight: 700; letter-spacing: 0.02em; text-transform: uppercase; color: #000; }
    .sr-date-row { display: flex; justify-content: space-between; font-size: 9.5pt; margin: 4px 0 6px 0; color: #000; }
    .to-row { margin: 0 0 5px 0; font-size: 9.5pt; font-weight: 700; color: #000; }
    .sub-row { margin: 0 0 6px 0; font-size: 9.5pt; font-weight: 700; color: #000; }
    .body-para { margin: 0 0 5px 0; font-size: 9.5pt; line-height: 1.32; color: #000; }
    .clause { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 5px; font-size: 9.5pt; line-height: 1.32; color: #000; }
    .clause-num { width: 18px; flex: 0 0 18px; color: #000; }
    .clause-body { flex: 1 1 auto; min-width: 0; }
    .role-table { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 4px 0 6px 0; font-size: 8.3pt; line-height: 1.24; color: #000; }
    .role-table thead { display: table-header-group; }
    .role-table tr { break-inside: avoid; page-break-inside: avoid; }
    .role-table th, .role-table td { border: 1px solid #000; padding: 3px 5px; vertical-align: top; text-align: left; word-wrap: break-word; overflow-wrap: anywhere; }
    .role-table th { text-align: center; vertical-align: middle; font-weight: 700; background: transparent; color: #000; }
    .particular-cell { text-align: center !important; vertical-align: middle !important; font-weight: 700; }
    .val-center { text-align: center !important; vertical-align: middle !important; }
    .cell-subheading, .notice-subheading { font-weight: 700; margin: 2px 0 1px 0; }
    .cell-list { margin: 0; padding-left: 13px; list-style-type: disc; }
    .cell-list li { margin-bottom: 1.5px; line-height: 1.22; }
    .notice-bullets { margin: 3px 0 3px 18px; padding: 0; list-style-type: disc; }
    .notice-bullets li { margin-bottom: 2px; }
    .notice-link { color: #0000ee; text-decoration: underline; word-break: break-all; }
    .note-box { margin: 6px 0; font-size: 9pt; padding: 4px 8px; border-left: 3px solid #153f74; background: #f8fafc; }
    .closing-atomic { page-break-inside: avoid; break-inside: avoid; margin-top: 6px; }
    .sig-row { display: flex; justify-content: flex-end; margin: 8px 0 4px 0; }
    .sig-box { text-align: center; min-width: 165px; font-size: 9.5pt; line-height: 1.25; color: #000; }
    .sig-sd, .sig-desig { margin: 0; font-weight: 400; }
    .sig-name { margin: 0; font-weight: 700; }
    .copyto-block { font-size: 8.8pt; color: #000; margin-top: 4px; }
    .copyto-header { font-weight: 700; text-decoration: underline; margin-bottom: 2px; }
    .copyto-table { border-collapse: collapse; border: none; font-size: 8.6pt; line-height: 1.28; margin-left: 34px; }
    .copyto-table td { border: none; padding: 0 6px 0 0; vertical-align: middle; color: #000; }
    .copyto-recipient { min-width: 112px; padding-left: 4px; }
    .copyto-brace { font-family: "Times New Roman", Times, serif; font-size: 20pt; line-height: 1; padding: 0 4px !important; }
    .copyto-brace-tall { font-family: "Times New Roman", Times, serif; font-size: 40pt; line-height: 0.9; padding: 0 4px !important; }
    .copyto-note { white-space: nowrap; }
    """

    return (
        "<!doctype html><html><head><meta charset=\"utf-8\"/>"
        f"<title>{_esc(notice.sr_no or notice.subject or 'TCET Notice')}</title>"
        f"<style>{page_css}\n{shared_css}</style></head>"
        f"<body>{content_shell}</body></html>"
    )


def _find_headless_browser() -> Optional[str]:
    candidates = [
        shutil.which("google-chrome"),
        shutil.which("chromium"),
        shutil.which("chromium-browser"),
        shutil.which("msedge"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ]
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    return None


def _pdf_escape_text(text: str) -> str:
    clean = str(text or "").encode("latin-1", "replace").decode("latin-1")
    return clean.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _render_minimal_pdf_bytes(notice) -> bytes:
    """Pure-Python %PDF-1.4 fallback when neither WeasyPrint native libs nor Chrome exist."""
    lines: List[str] = [
        "TCET/FRM/MP-04/11 | Training and Placement Cell | Revision: B",
        f"Category: {getattr(notice, 'notice_type', 'Notice')} | Status: {getattr(notice, 'status', '')}",
        f"Sr. No: {getattr(notice, 'sr_no', '') or f'Notice #{notice.id}'} | Date: {_format_display_date(getattr(notice, 'date', ''))}",
        f"To: {getattr(notice, 'to', '')}",
        f"Sub: {getattr(notice, 'subject', '')}",
        "-" * 78,
    ]
    if getattr(notice, "intro", ""):
        lines.append(str(notice.intro))
    if getattr(notice, "eligibility_criteria", ""):
        lines.append(f"Eligibility: {notice.eligibility_criteria}")
    if getattr(notice, "location", ""):
        lines.append(f"Location: {notice.location}")
    if getattr(notice, "deadline", None):
        lines.append(f"Deadline: {_format_display_date(notice.deadline)}")
    if getattr(notice, "from_field", ""):
        lines.append(f"Signatory: {notice.from_field} ({getattr(notice, 'from_designation', '')})")

    wrapped: List[str] = []
    for raw in lines:
        chunk = str(raw or "").strip()
        while len(chunk) > 88:
            wrapped.append(chunk[:88])
            chunk = chunk[88:]
        if chunk:
            wrapped.append(chunk)

    stream_ops = ["BT", "/F1 10 Tf", "45 780 Td", "14 TL"]
    for idx, line in enumerate(wrapped[:50]):
        esc = _pdf_escape_text(line)
        if idx == 0:
            stream_ops.append(f"({esc}) Tj")
        else:
            stream_ops.append(f"T* ({esc}) Tj")
    stream_ops.append("ET")
    stream_bytes = "\n".join(stream_ops).encode("latin-1")

    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n",
        b"4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        f"5 0 obj << /Length {len(stream_bytes)} >>\nstream\n".encode("ascii") + stream_bytes + b"\nendstream\nendobj\n",
    ]

    buf = bytearray(b"%PDF-1.4\n")
    offsets: List[int] = [0]
    for obj in objects:
        offsets.append(len(buf))
        buf.extend(obj)
    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.extend(
        f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(buf)


def render_notice_pdf_bytes(notice) -> bytes:
    """Render an institutional PDF copy of `notice` and return raw PDF bytes."""
    try:
        from weasyprint import HTML  # noqa: WPS433

        html_doc = build_notice_html(notice, for_browser=False)
        pdf_bytes = HTML(string=html_doc).write_pdf()
        if pdf_bytes and pdf_bytes.startswith(b"%PDF"):
            return pdf_bytes
    except Exception as exc:
        logger.info("WeasyPrint unavailable or failed (%s); falling back.", exc)

    browser = None if os.environ.get("PYTEST_CURRENT_TEST") else _find_headless_browser()
    if browser:
        try:
            html_doc = build_notice_html(notice, for_browser=True)
            with tempfile.TemporaryDirectory() as tmpdir:
                html_path = Path(tmpdir) / "notice.html"
                pdf_path = Path(tmpdir) / "notice.pdf"
                user_dir = Path(tmpdir) / "profile"
                html_path.write_text(html_doc, encoding="utf-8")
                cmd = [
                    browser,
                    "--headless=new",
                    "--disable-gpu",
                    "--no-pdf-header-footer",
                    f"--user-data-dir={user_dir}",
                    f"--print-to-pdf={pdf_path}",
                    html_path.as_uri(),
                ]
                subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
                if pdf_path.is_file():
                    data = pdf_path.read_bytes()
                    if data.startswith(b"%PDF"):
                        return data
        except Exception:
            logger.warning("Headless browser PDF fallback failed for notice %s", getattr(notice, "id", None), exc_info=True)

    return _render_minimal_pdf_bytes(notice)


def build_notice_pdf_filename(notice) -> str:
    """Readable download filename for a notice PDF."""
    raw = (getattr(notice, "sr_no", "") or getattr(notice, "subject", "") or f"notice_{notice.id}").strip()
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", raw).strip("_")[:80] or f"notice_{notice.id}"
    return f"{safe}.pdf"


def archive_notice_pdf(notice, *, force: bool = False) -> bool:
    """Generate and persist a digital PDF copy onto `notice.pdf_file`.

    Skips DRAFT notices. Safely keeps publication resilient by logging instead
    of raising if storage fails. Deletes replaced PDF files only after saving
    the updated copy.
    """
    if not notice or getattr(notice, "status", "DRAFT") == "DRAFT":
        return False

    curr_version = int(getattr(notice, "version_count", 1) or 1)
    if (
        not force
        and notice.pdf_file
        and getattr(notice, "pdf_version", None) == curr_version
        and notice.pdf_file.storage.exists(notice.pdf_file.name)
    ):
        return False

    try:
        pdf_bytes = render_notice_pdf_bytes(notice)
        if not pdf_bytes or not pdf_bytes.startswith(b"%PDF"):
            return False

        old_name = notice.pdf_file.name if notice.pdf_file else ""
        old_storage = notice.pdf_file.storage if notice.pdf_file else None
        unique_name = f"{uuid.uuid4().hex}.pdf"

        notice.pdf_file.save(unique_name, ContentFile(pdf_bytes), save=False)
        notice.pdf_generated_at = timezone.now()
        notice.pdf_version = curr_version
        notice.save(update_fields=["pdf_file", "pdf_generated_at", "pdf_version"])

        if old_name and old_storage and old_name != notice.pdf_file.name:
            try:
                old_storage.delete(old_name)
            except Exception:
                logger.warning("Could not delete superseded notice PDF: %s", old_name, exc_info=True)
        return True
    except Exception:
        logger.exception("Failed archiving PDF copy for Notice #%s", getattr(notice, "id", None))
        return False
