#!/usr/bin/env python3
"""
web/engine.py

Pure-Python (100% thu vien chuan: csv, decimal, math, statistics, json) Data Analytics Agent Engine
cho Cong ty Ban le Cong nghe Minh Quang - De 01.
Ke thua chinh xac 100% quy tac nghiep vu, lam tron Decimal(ROUND_HALF_UP), Gate 1-4 cua 4 Skills
(data_prep, eda, kpi, diagnosis) ma KHONG can cai pandas/numpy/matplotlib -> toi uu cho Vercel Serverless
(goi < 20 MB, chay full 48,480 dong + 72,202 su kien trong ~1.5 - 2.5 giay).

TUYET DOI KHONG sua doi du lieu goc. Moi ket qua phien lam viec luu rieng tai thu muc tam session_dir.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import statistics
import tempfile
import time
import uuid
from collections import Counter, defaultdict
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from typing import Any


PROJECT_ROOT = Path(__file__).resolve().parent.parent

MANDATORY_TX_COLUMNS = [
    "record_id",
    "record_date",
    "store_id",
    "product_id",
    "customer_id",
    "channel",
    "quantity",
    "unit_price",
    "unit_cost",
    "discount_rate",
    "status",
    "warranty_days",
]

VALID_CHANNELS = {"STORE", "WEB", "MARKETPLACE"}
VALID_STATUSES = {"COMPLETED", "CANCELLED", "RETURNED"}
VALID_EVENT_TYPES = {"SUPPORT"}
HIST_DATE_MIN = date(2025, 1, 1)
HIST_DATE_MAX = date(2025, 12, 31)
REPLAY_DATE_MAX = date(2026, 1, 31)

SESSIONS_ROOT = Path(tempfile.gettempdir()) / "minhquang_agent_sessions"


class AgentGateHaltError(RuntimeError):
    """Loi dung cung (STOP/HALT) khi vi pham Chot kiem tra chat luong."""

    def __init__(self, gate: str, code: str, message: str, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.gate = gate
        self.code = code
        self.message = message
        self.details = details or {}


# ==============================================================================
# HELPERS SO HOC CHINH XAC & THONG KE THUAN PYTHON
# ==============================================================================
def resolve_data_dir(explicit: str | None = None) -> Path:
    if explicit:
        p = Path(explicit).resolve()
        if p.exists():
            return p
    for cand in (PROJECT_ROOT / "Du_lieu" / "De_01", PROJECT_ROOT):
        if (cand / "source_A.csv").exists():
            return cand
    raise FileNotFoundError("Khong tim thay thu muc du lieu goc De 01 (source_A.csv).")


def verify_round_half_up() -> None:
    assert Decimal("10.5").quantize(Decimal("1"), rounding=ROUND_HALF_UP) == Decimal("11")
    assert Decimal("11.5").quantize(Decimal("1"), rounding=ROUND_HALF_UP) == Decimal("12")


def parse_strict_date(raw_value: str) -> tuple[date | None, str]:
    s = (raw_value or "").strip()
    if not s:
        return None, "EMPTY"
    # Fast path YYYY-MM-DD
    if len(s) == 10 and s[4] == "-" and s[7] == "-":
        try:
            return date(int(s[0:4]), int(s[5:7]), int(s[8:10])), "YYYY-MM-DD"
        except ValueError:
            return None, "INVALID"
    if len(s) == 10 and s[2] == "/" and s[5] == "/":
        try:
            return date(int(s[6:10]), int(s[3:5]), int(s[0:2])), "DD/MM/YYYY"
        except ValueError:
            return None, "INVALID"
    return None, "INVALID"


def parse_decimal_strict(raw_value: str) -> tuple[Decimal | None, bool]:
    s = (raw_value or "").strip()
    if not s:
        return None, False
    has_comma = "," in s
    cleaned = s.replace(",", "") if has_comma else s
    try:
        val = Decimal(cleaned)
        if not val.is_finite():
            return None, has_comma
        return val, has_comma
    except InvalidOperation:
        return None, has_comma


def format_decimal_clean(val: Decimal) -> str:
    s = format(val.normalize(), "f")
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s if s else "0"


def quantile_linear(sorted_vals: list[float], q: float) -> float:
    """Tuong duong pandas.Series.quantile(q, interpolation='linear')."""
    n = len(sorted_vals)
    if n == 0:
        return 0.0
    if n == 1:
        return float(sorted_vals[0])
    pos = q * (n - 1)
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    frac = pos - lo
    return float(sorted_vals[lo] + frac * (sorted_vals[hi] - sorted_vals[lo]))


def pearson_corr(xs: list[float], ys: list[float]) -> float:
    n = len(xs)
    if n < 2:
        return 0.0
    mx = sum(xs) / n
    my = sum(ys) / n
    num = 0.0
    dx2 = 0.0
    dy2 = 0.0
    for x, y in zip(xs, ys):
        dx = x - mx
        dy = y - my
        num += dx * dy
        dx2 += dx * dx
        dy2 += dy * dy
    den = math.sqrt(dx2 * dy2)
    return (num / den) if den > 0 else 0.0


def rank_average_ties(vals: list[float]) -> list[float]:
    n = len(vals)
    order = sorted(range(n), key=lambda i: vals[i])
    ranks = [0.0] * n
    i = 0
    while i < n:
        j = i
        v = vals[order[i]]
        while j + 1 < n and vals[order[j + 1]] == v:
            j += 1
        avg_r = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[order[k]] = avg_r
        i = j + 1
    return ranks


def spearman_corr(xs: list[float], ys: list[float]) -> float:
    if len(xs) < 2:
        return 0.0
    return pearson_corr(rank_average_ties(xs), rank_average_ties(ys))


def sample_skewness(vals: list[float], mean_v: float, std_v: float) -> float:
    n = len(vals)
    if n < 3 or std_v == 0:
        return 0.0
    m3 = sum(((v - mean_v) / std_v) ** 3 for v in vals)
    return (n / ((n - 1) * (n - 2))) * m3


def month_to_quarter(m: str) -> str:
    mm = int(m[5:7])
    return f"Q{(mm - 1) // 3 + 1}"


def safe_ratio(num: float | int, den: float | int, zero_msg: str) -> tuple[float | None, str]:
    if den == 0 or den is None:
        return None, zero_msg
    return float(num) / float(den), ""


def shapley_2factor(r3: float, r4: float, g3: float, g4: float) -> tuple[float, float]:
    dgp = float(g4 - g3)
    if r3 > 0 and r4 > 0:
        m3 = g3 / r3
        m4 = g4 / r4
        rev_eff = (r4 - r3) * ((m3 + m4) / 2.0)
        mgn_eff = (m4 - m3) * ((r3 + r4) / 2.0)
        return rev_eff, mgn_eff
    return dgp, 0.0


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


_CSV_NULL_SENTINELS = {"nan", "none", "null", "undefined", "inf", "-inf", "infinity", "-infinity"}


def _sanitize_csv_cell(val: Any) -> str:
    """Chuan hoa o CSV sach RFC 4180: loai bo NaN/None/null/undefined/Infinity -> '' va khong in ky hieu khoa hoc."""
    if val is None:
        return ""
    if isinstance(val, bool):
        return "True" if val else "False"
    if isinstance(val, int):
        return str(val)
    if isinstance(val, Decimal):
        if not val.is_finite():
            return ""
        return format_decimal_clean(val)
    if isinstance(val, float):
        if math.isnan(val) or math.isinf(val):
            return ""
        dec = Decimal(str(val))
        return format_decimal_clean(dec)
    s = str(val)
    if s.strip().lower() in _CSV_NULL_SENTINELS:
        return ""
    return s


def write_csv_bom(path: Path, fieldnames: list[str], rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(
            f,
            fieldnames=fieldnames,
            extrasaction="ignore",
            quoting=csv.QUOTE_MINIMAL,
            lineterminator="\r\n",
        )
        w.writeheader()
        for row in rows:
            w.writerow({k: _sanitize_csv_cell(row.get(k, "")) for k in fieldnames})


# ==============================================================================
# DOC BANG DANH MUC & BO SUNG (READ-ONLY)
# ==============================================================================
def load_reference_catalogs(data_dir: Path) -> dict[str, Any]:
    units: dict[str, dict[str, str]] = {}
    with (data_dir / "units.csv").open("r", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            sid = r["store_id"].strip().upper()
            units[sid] = {"store_id": sid, "unit_name": r["unit_name"].strip(), "region": r["region"].strip().upper()}

    items: dict[str, dict[str, str]] = {}
    with (data_dir / "items.csv").open("r", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            pid = r["product_id"].strip().upper()
            items[pid] = {
                "product_id": pid,
                "item_name": r["item_name"].strip(),
                "category": r["category"].strip().upper(),
                "standard_price": r["standard_price"].strip(),
                "sla_days": r["sla_days"].strip(),
            }

    parties: dict[str, dict[str, str]] = {}
    with (data_dir / "parties.csv").open("r", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            cid = r["customer_id"].strip().upper()
            parties[cid] = {"customer_id": cid, "segment": r["segment"].strip().upper()}

    targets: dict[tuple[str, str], int] = {}
    with (data_dir / "targets.csv").open("r", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            m = r["month"].strip()
            sid = r["store_id"].strip().upper()
            d_val, _ = parse_decimal_strict(r["revenue_target"])
            targets[(m, sid)] = int(d_val.quantize(Decimal("1"), rounding=ROUND_HALF_UP)) if d_val is not None else 0

    context: dict[tuple[str, str], dict[str, Any]] = {}
    with (data_dir / "context.csv").open("r", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            m = r["month"].strip()
            sid = r["store_id"].strip().upper()
            context[(m, sid)] = {
                "promo_index": float(r["promo_index"].strip()),
                "operating_days": int(float(r["operating_days"].strip())),
            }

    # Pre-aggregate events.csv -> dung 1 dong / record_id (chong fan-out)
    ev_agg: dict[str, list[Any]] = {}  # rid -> [cnt, sup_cnt, score_sum, score_cnt]
    raw_event_rows = 0
    with (data_dir / "events.csv").open("r", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            raw_event_rows += 1
            rid = r["record_id"].strip().upper()
            is_sup = 1 if r["event_type"].strip().upper() == "SUPPORT" else 0
            sc = int(r["event_score"].strip())
            entry = ev_agg.get(rid)
            if entry is None:
                ev_agg[rid] = [1, is_sup, sc, 1]
            else:
                entry[0] += 1
                entry[1] += is_sup
                entry[2] += sc
                entry[3] += 1

    with (data_dir / "schema_mapping.json").open("r", encoding="utf-8-sig") as f:
        schema_map = json.load(f)

    return {
        "units": units,
        "items": items,
        "parties": parties,
        "targets": targets,
        "context": context,
        "events_agg": ev_agg,
        "raw_event_rows": raw_event_rows,
        "schema_map": schema_map,
    }


def _canonical_sig(rec: dict[str, str]) -> tuple[str, ...]:
    dt, _ = parse_strict_date(rec["record_date"])
    d_sig = dt.isoformat() if dt else rec["record_date"].strip()

    def ds(v: str) -> str:
        d, _ = parse_decimal_strict(v)
        return format_decimal_clean(d) if d is not None else v.strip()

    return (
        rec["record_id"].strip().upper(),
        d_sig,
        rec["store_id"].strip().upper(),
        rec["product_id"].strip().upper(),
        rec["customer_id"].strip().upper(),
        rec["channel"].strip().upper(),
        ds(rec["quantity"]),
        ds(rec["unit_price"]),
        ds(rec["unit_cost"]),
        ds(rec["discount_rate"]),
        rec["status"].strip().upper(),
        ds(rec["warranty_days"]),
    )


def _map_csv_rows(
    reader: csv.DictReader,
    source_file: str,
    schema_map: dict[str, dict[str, str]],
) -> list[dict[str, Any]]:
    cols = list(reader.fieldnames or [])
    # Auto-detect standard vs src_* schema mapping
    if source_file in schema_map:
        col_map = schema_map[source_file]
    elif all(f"src_{c}" in cols for c in MANDATORY_TX_COLUMNS):
        col_map = {f"src_{c}": c for c in MANDATORY_TX_COLUMNS}
    else:
        col_map = {c: c for c in MANDATORY_TX_COLUMNS}

    missing_src = [src_c for src_c in col_map.keys() if src_c not in cols]
    missing_std = [c for c in MANDATORY_TX_COLUMNS if c not in set(col_map.values())]
    if missing_src or missing_std:
        raise AgentGateHaltError(
            gate="Gate 1",
            code="ERR_MISSING_MANDATORY_COLUMN",
            message=(
                f"Tệp '{source_file}' thiếu cột bắt buộc: {', '.join(missing_src or missing_std)}. "
                "Agent đã DỪNG (STOP/HALT) và giữ nguyên 100% kết quả hợp lệ trước đó."
            ),
            details={"source_file": source_file, "missing_columns": missing_src or missing_std},
        )

    out: list[dict[str, Any]] = []
    for idx, r in enumerate(reader, start=1):
        rec: dict[str, Any] = {"source_file": source_file, "source_row_number": idx}
        for src_c, std_c in col_map.items():
            v = r.get(src_c)
            rec[std_c] = "" if v is None else v
        out.append(rec)
    return out


# ==============================================================================
# SKILL 1: DATA PREP (DEDUP -> QUARANTINE -> OUTLIER FLAG -> ANTI-FANOUT MERGE)
# ==============================================================================
def execute_data_prep(
    raw_rows: list[dict[str, Any]],
    refs: dict[str, Any],
    max_valid_date: date = HIST_DATE_MAX,
    is_replay: bool = False,
) -> dict[str, Any]:
    verify_round_half_up()
    units = refs["units"]
    items = refs["items"]
    parties = refs["parties"]
    targets = refs["targets"]
    context = refs["context"]
    ev_agg = refs["events_agg"]

    # --- PHA A: KHU TRUNG THEO RECORD_ID ---
    by_id: dict[str, list[dict[str, Any]]] = defaultdict(list)
    empty_id_rows: list[dict[str, Any]] = []
    for r in raw_rows:
        rid = r["record_id"].strip().upper()
        if not rid:
            empty_id_rows.append(r)
        else:
            by_id[rid].append(r)

    dedup_kept: list[dict[str, Any]] = list(empty_id_rows)
    duplicates: list[dict[str, Any]] = []
    conflicts: list[dict[str, Any]] = []

    for rid, grp in by_id.items():
        if len(grp) == 1:
            dedup_kept.append(grp[0])
            continue
        sigs = {_canonical_sig(g) for g in grp}
        if len(sigs) > 1:
            conflicts.extend(grp)
            continue
        kept = grp[0]
        dedup_kept.append(kept)
        for dup in grp[1:]:
            d_reason = f"DUPLICATE_RECORD_ID_EQUIVALENT_TO_{kept['source_file']}:row_{kept['source_row_number']}"
            d_out = {
                "source_file": dup["source_file"],
                "source_row": dup["source_row_number"],
                "source_row_number": dup["source_row_number"],
                "reason": d_reason,
                "duplicate_reason": d_reason,
                "kept_source_file": kept["source_file"],
                "kept_source_row": kept["source_row_number"],
                "kept_source_row_number": kept["source_row_number"],
                "normalized_record_id": rid,
            }
            for c in MANDATORY_TX_COLUMNS:
                d_out[c] = dup[c]
            duplicates.append(d_out)

    if conflicts:
        raise AgentGateHaltError(
            gate="Gate 1",
            code="ERR_CONFLICTING_DUPLICATES",
            message=(
                f"Phát hiện {len(conflicts)} dòng trùng record_id nhưng KHÁC nội dung nghiệp vụ. "
                "Agent đã DỪNG theo Quy tắc 2 (không tự chọn dòng)."
            ),
            details={"conflicting_rows": len(conflicts)},
        )

    # --- PHA B: KIEM TRA QUY TAC & CACH LY ---
    clean: list[dict[str, Any]] = []
    quarantine: list[dict[str, Any]] = []
    reason_counts: Counter[str] = Counter()
    norm_counts: Counter[str] = Counter()
    status_counts: Counter[str] = Counter()

    for r in dedup_kept:
        reasons: list[str] = []
        rid = r["record_id"].strip().upper()
        if not rid:
            reasons.append("MISSING_RECORD_ID")

        dt_val, dt_fmt = parse_strict_date(r["record_date"])
        if dt_val is None:
            reasons.append("MISSING_RECORD_DATE" if dt_fmt == "EMPTY" else "INVALID_RECORD_DATE")
        elif not (HIST_DATE_MIN <= dt_val <= max_valid_date):
            reasons.append("RECORD_DATE_OUT_OF_RANGE")

        sid_raw = r["store_id"]
        sid = sid_raw.strip().upper()
        if not sid:
            reasons.append("MISSING_STORE_ID")
        elif sid not in units:
            reasons.append("INVALID_FK_STORE_ID")

        pid = r["product_id"].strip().upper()
        if not pid:
            reasons.append("MISSING_PRODUCT_ID")
        elif pid not in items:
            reasons.append("INVALID_FK_PRODUCT_ID")

        cid = r["customer_id"].strip().upper()
        if not cid:
            reasons.append("MISSING_CUSTOMER_ID")
        elif cid not in parties:
            reasons.append("INVALID_FK_CUSTOMER_ID")

        ch_raw = r["channel"]
        ch = ch_raw.strip().upper()
        if ch not in VALID_CHANNELS:
            reasons.append("INVALID_CHANNEL")

        st_raw = r["status"]
        st = st_raw.strip().upper()
        if st not in VALID_STATUSES:
            reasons.append("INVALID_STATUS")

        q_dec, _ = parse_decimal_strict(r["quantity"])
        if q_dec is None or q_dec != q_dec.to_integral_value() or q_dec <= 0:
            reasons.append("NON_POSITIVE_QUANTITY" if (q_dec is not None and q_dec <= 0) else "INVALID_OR_MISSING_QUANTITY")

        up_dec, up_comma = parse_decimal_strict(r["unit_price"])
        if up_dec is None:
            reasons.append("INVALID_OR_MISSING_UNIT_PRICE")
        elif up_dec < 0:
            reasons.append("NEGATIVE_UNIT_PRICE")

        uc_dec, _ = parse_decimal_strict(r["unit_cost"])
        if uc_dec is None:
            reasons.append("INVALID_OR_MISSING_UNIT_COST")
        elif uc_dec < 0:
            reasons.append("NEGATIVE_UNIT_COST")

        dr_dec, _ = parse_decimal_strict(r["discount_rate"])
        if dr_dec is None:
            reasons.append("INVALID_OR_MISSING_DISCOUNT_RATE")
        elif dr_dec < Decimal("0") or dr_dec > Decimal("1"):
            reasons.append("DISCOUNT_RATE_OUT_OF_RANGE")

        wd_dec, _ = parse_decimal_strict(r["warranty_days"])
        if wd_dec is None or wd_dec != wd_dec.to_integral_value() or wd_dec < 0:
            reasons.append("NEGATIVE_WARRANTY_DAYS" if (wd_dec is not None and wd_dec < 0) else "INVALID_OR_MISSING_WARRANTY_DAYS")

        if reasons:
            combo = "; ".join(reasons)
            reason_counts[combo] += 1
            q_out = {
                "source_file": r["source_file"],
                "source_row": r["source_row_number"],
                "source_row_number": r["source_row_number"],
                "reason": combo,
                "quarantine_reason": combo,
            }
            for c in MANDATORY_TX_COLUMNS:
                q_out[c] = r[c]
            quarantine.append(q_out)
            continue

        if dt_fmt == "DD/MM/YYYY":
            norm_counts["ddmmyyyy_standardized"] += 1
        if up_comma:
            norm_counts["comma_price_stripped"] += 1
        if sid_raw != sid:
            norm_counts["store_id_normalized"] += 1
        if st_raw != st:
            norm_counts["status_normalized"] += 1

        assert dt_val is not None and q_dec is not None and up_dec is not None
        assert uc_dec is not None and dr_dec is not None and wd_dec is not None
        q_int = int(q_dec)
        wd_int = int(wd_dec)
        if st == "COMPLETED":
            rev = int((Decimal(q_int) * up_dec * (Decimal("1") - dr_dec)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            cogs = int((Decimal(q_int) * uc_dec).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            gp = rev - cogs
        else:
            rev = 0
            cogs = 0
            gp = 0

        status_counts[st] += 1
        m_str = f"{dt_val.year:04d}-{dt_val.month:02d}"
        gm_str = (
            format_decimal_clean((Decimal(gp) / Decimal(rev)).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP))
            if rev > 0
            else ""
        )
        clean.append(
            {
                "source_file": r["source_file"],
                "source_row": r["source_row_number"],
                "source_row_number": r["source_row_number"],
                "record_id": rid,
                "record_date": dt_val.isoformat(),
                "month": m_str,
                "quarter": month_to_quarter(m_str),
                "store_id": sid,
                "product_id": pid,
                "customer_id": cid,
                "channel": ch,
                "quantity": q_int,
                "unit_price": format_decimal_clean(up_dec),
                "unit_price_f": float(up_dec),
                "unit_cost": format_decimal_clean(uc_dec),
                "unit_cost_f": float(uc_dec),
                "discount_rate": format_decimal_clean(dr_dec),
                "discount_rate_f": float(dr_dec),
                "status": st,
                "warranty_days": wd_int,
                "revenue": rev,
                "cogs": cogs,
                "gross_profit": gp,
                "gross_margin": gm_str,
            }
        )

    # --- PHA C: GAN CO NGOAI LAI HOP LE (TUKEY 3xIQR) ---
    if clean:
        q_sorted = sorted(float(x["quantity"]) for x in clean)
        p_sorted = sorted(x["unit_price_f"] for x in clean)
        qty_q1, qty_q3 = quantile_linear(q_sorted, 0.25), quantile_linear(q_sorted, 0.75)
        qty_hi = qty_q3 + 3.0 * (qty_q3 - qty_q1)
        p_q1, p_q3 = quantile_linear(p_sorted, 0.25), quantile_linear(p_sorted, 0.75)
        p_hi = p_q3 + 3.0 * (p_q3 - p_q1)
    else:
        qty_hi = p_hi = float("inf")

    outlier_cnt = 0
    for rec in clean:
        notes = []
        if rec["quantity"] > qty_hi:
            notes.append(f"quantity={rec['quantity']} > Tukey_3xIQR({qty_hi:.1f}); hợp lệ, giữ nguyên")
        if rec["unit_price_f"] > p_hi:
            notes.append(f"unit_price={rec['unit_price_f']:.0f} > Tukey_3xIQR({p_hi:.0f}); hợp lệ, giữ nguyên")
        rec["is_valid_outlier"] = len(notes) > 0
        rec["outlier_note"] = "; ".join(notes)
        if rec["is_valid_outlier"]:
            outlier_cnt += 1

    # --- GATE 1 ASSERTION ---
    raw_total = len(raw_rows)
    gate1_diff = raw_total - (len(clean) + len(quarantine) + len(duplicates))
    assert gate1_diff == 0, f"Gate 1 fail: diff={gate1_diff}"

    # --- PHA D: NOI CHONG FAN-OUT & GOP (MONTH, STORE_ID) ---
    pre_tx = len(clean)
    pre_rev = sum(x["revenue"] for x in clean)
    pre_cogs = sum(x["cogs"] for x in clean)
    pre_gp = sum(x["gross_profit"] for x in clean)

    quar_rids = {q["record_id"].strip().upper() for q in quarantine}
    ev_clean_matched_tx = 0
    ev_no_ev_tx = 0

    monthly_agg: dict[tuple[str, str], dict[str, Any]] = {}
    for rec in clean:
        u = units[rec["store_id"]]
        it = items[rec["product_id"]]
        pt = parties[rec["customer_id"]]
        ctx = context.get((rec["month"], rec["store_id"]))
        ev = ev_agg.get(rec["record_id"])

        rec["unit_name"] = u["unit_name"]
        rec["region"] = u["region"]
        rec["item_name"] = it["item_name"]
        rec["category"] = it["category"]
        rec["standard_price"] = it["standard_price"]
        rec["segment"] = pt["segment"]
        rec["promo_index"] = ctx["promo_index"] if ctx else None
        rec["operating_days"] = ctx["operating_days"] if ctx else None

        if ev is not None:
            rec["event_count"] = ev[0]
            rec["support_event_count"] = ev[1]
            rec["has_warranty_support"] = ev[1] > 0
            rec["event_score_mean"] = ev[2] / ev[3]
            ev_clean_matched_tx += 1
        else:
            rec["event_count"] = 0
            rec["support_event_count"] = 0
            rec["has_warranty_support"] = False
            rec["event_score_mean"] = None  # NA, KHONG gan 0!
            ev_no_ev_tx += 1

        assert rec["record_id"] not in quar_rids

        mk = (rec["month"], rec["store_id"])
        ma = monthly_agg.get(mk)
        if ma is None:
            ma = {
                "month": rec["month"],
                "quarter": rec["quarter"],
                "store_id": rec["store_id"],
                "unit_name": u["unit_name"],
                "region": u["region"],
                "total_transactions": 0,
                "completed_transactions": 0,
                "cancelled_transactions": 0,
                "returned_transactions": 0,
                "completed_with_warranty_support": 0,
                "total_revenue": 0,
                "total_cogs": 0,
                "total_gross_profit": 0,
                "promo_index": ctx["promo_index"] if ctx else None,
                "operating_days": ctx["operating_days"] if ctx else None,
            }
            monthly_agg[mk] = ma
        ma["total_transactions"] += 1
        if rec["status"] == "COMPLETED":
            ma["completed_transactions"] += 1
            if rec["has_warranty_support"]:
                ma["completed_with_warranty_support"] += 1
        elif rec["status"] == "CANCELLED":
            ma["cancelled_transactions"] += 1
        elif rec["status"] == "RETURNED":
            ma["returned_transactions"] += 1
        ma["total_revenue"] += rec["revenue"]
        ma["total_cogs"] += rec["cogs"]
        ma["total_gross_profit"] += rec["gross_profit"]

    # Outer join voi targets.csv cho lich su 2025; thang 2026-01 giu revenue_target = None (NA)
    if not is_replay and not any(rec["month"] >= "2026-01" for rec in clean):
        all_mk = sorted(set(monthly_agg.keys()) | set(targets.keys()))
    else:
        all_mk = sorted(set(monthly_agg.keys()) | set(targets.keys()))

    monthly_rows: list[dict[str, Any]] = []
    for m_str, sid in all_mk:
        ma = monthly_agg.get((m_str, sid))
        u = units.get(sid, {"unit_name": sid, "region": "NA"})
        ctx = context.get((m_str, sid))
        tgt = targets.get((m_str, sid))  # None cho 2026-01!
        tot_rev = ma["total_revenue"] if ma else 0
        if tgt is None:
            att_pct = None
            na_reason = f"NA: Tháng {m_str} chưa có chỉ tiêu trong targets.csv"
        elif tgt == 0:
            att_pct = None
            na_reason = "NA: Mẫu số revenue_target = 0"
        else:
            att_pct = tot_rev / tgt * 100.0
            na_reason = ""
        monthly_rows.append(
            {
                "month": m_str,
                "quarter": month_to_quarter(m_str),
                "store_id": sid,
                "unit_name": u["unit_name"],
                "region": u["region"],
                "total_transactions": ma["total_transactions"] if ma else 0,
                "completed_transactions": ma["completed_transactions"] if ma else 0,
                "cancelled_transactions": ma["cancelled_transactions"] if ma else 0,
                "returned_transactions": ma["returned_transactions"] if ma else 0,
                "completed_with_warranty_support": ma["completed_with_warranty_support"] if ma else 0,
                "total_revenue": tot_rev,
                "total_cogs": ma["total_cogs"] if ma else 0,
                "total_gross_profit": ma["total_gross_profit"] if ma else 0,
                "revenue_target": tgt,
                "target_attainment_pct": att_pct,
                "promo_index": ctx["promo_index"] if ctx else None,
                "operating_days": ctx["operating_days"] if ctx else None,
                "na_reason": na_reason,
            }
        )

    post_tx = len(clean)
    post_rev = sum(x["revenue"] for x in clean)
    post_mon_tx = sum(x["total_transactions"] for x in monthly_rows)
    post_mon_rev = sum(x["total_revenue"] for x in monthly_rows)
    raw_tgt_sum = sum(targets.values())
    post_tgt_sum = sum(x["revenue_target"] for x in monthly_rows if x["revenue_target"] is not None)

    assert pre_tx == post_tx == post_mon_tx
    assert pre_rev == post_rev == post_mon_rev
    assert raw_tgt_sum == post_tgt_sum

    ev_quar_excluded = sum(v[0] for k, v in ev_agg.items() if k in quar_rids)

    return {
        "clean": clean,
        "quarantine": quarantine,
        "duplicates": duplicates,
        "monthly": monthly_rows,
        "gate1": {
            "status": "PASS",
            "raw_rows": raw_total,
            "clean_rows": len(clean),
            "quarantine_rows": len(quarantine),
            "duplicate_rows": len(duplicates),
            "diff_rows": gate1_diff,
            "status_breakdown": dict(status_counts),
            "quarantine_reasons": dict(reason_counts.most_common()),
            "normalization_salvaged": dict(norm_counts),
            "valid_outliers_retained": outlier_cnt,
        },
        "gate2": {
            "status": "PASS",
            "pre_join_tx": pre_tx,
            "post_master_tx": post_tx,
            "post_monthly_tx": post_mon_tx,
            "diff_tx": post_tx - pre_tx,
            "pre_join_revenue_vnd": pre_rev,
            "post_master_revenue_vnd": post_rev,
            "post_monthly_revenue_vnd": post_mon_rev,
            "diff_revenue_vnd": post_rev - pre_rev,
            "pre_join_cogs_vnd": pre_cogs,
            "pre_join_gross_profit_vnd": pre_gp,
            "raw_targets_total_vnd": raw_tgt_sum,
            "post_targets_total_vnd": post_tgt_sum,
            "diff_targets_vnd": post_tgt_sum - raw_tgt_sum,
            "raw_event_rows": refs["raw_event_rows"],
            "unique_event_records": len(ev_agg),
            "quarantined_events_excluded": ev_quar_excluded,
            "clean_tx_with_events": ev_clean_matched_tx,
            "clean_tx_without_events": ev_no_ev_tx,
            "no_event_score_is_na": True,
        },
    }


# ==============================================================================
# SKILL 2: EDA (THONG KE ddof=1, TUONG QUAN SPEARMAN/PEARSON, DU LIEU 4 BIEU DO)
# ==============================================================================
def execute_eda(clean: list[dict[str, Any]]) -> dict[str, Any]:
    comp = [r for r in clean if r["status"] == "COMPLETED"]
    n_comp = len(comp)
    revs = sorted(float(r["revenue"]) for r in comp)
    non_out_revs = sorted(float(r["revenue"]) for r in comp if not r["is_valid_outlier"])

    mean_v = statistics.fmean(revs) if revs else 0.0
    med_v = quantile_linear(revs, 0.5)
    std_v = statistics.stdev(revs) if n_comp > 1 else 0.0  # ddof = 1
    p25_v = quantile_linear(revs, 0.25)
    p75_v = quantile_linear(revs, 0.75)

    no_mean = statistics.fmean(non_out_revs) if non_out_revs else 0.0
    no_std = statistics.stdev(non_out_revs) if len(non_out_revs) > 1 else 0.0

    # Histogram bins (0..35 trieu VND, 35 bins moi bin 1 trieu)
    bin_edges = list(range(0, 36))
    bin_counts = [0] * 35
    for v in non_out_revs:
        idx = int(v // 1_000_000)
        if 0 <= idx < 35:
            bin_counts[idx] += 1

    # Monthly trend
    m_map: dict[str, list[float]] = defaultdict(lambda: [0, 0, 0, 0.0])  # n, rev, gp, disc_sum
    for r in comp:
        e = m_map[r["month"]]
        e[0] += 1
        e[1] += r["revenue"]
        e[2] += r["gross_profit"]
        e[3] += r["discount_rate_f"]
    monthly_trend = []
    for m in sorted(m_map.keys()):
        cnt, rv, gp, dsum = m_map[m]
        monthly_trend.append(
            {
                "month": m,
                "n_completed": int(cnt),
                "revenue": int(rv),
                "gross_profit": int(gp),
                "gross_margin_pct": round(gp / rv * 100.0, 4) if rv > 0 else None,
                "avg_discount_pct": round(dsum / cnt * 100.0, 4) if cnt > 0 else None,
            }
        )

    # Category x Channel
    cc_map: dict[tuple[str, str], list[int]] = defaultdict(lambda: [0, 0, 0])
    for r in comp:
        e = cc_map[(r["category"], r["channel"])]
        e[0] += 1
        e[1] += r["revenue"]
        e[2] += r["gross_profit"]
    cat_channel = []
    for (cat, ch), (cnt, rv, gp) in sorted(cc_map.items()):
        cat_channel.append(
            {
                "category": cat,
                "channel": ch,
                "n_completed": cnt,
                "revenue": rv,
                "gross_profit": gp,
                "gross_margin_pct": round(gp / rv * 100.0, 4) if rv > 0 else None,
            }
        )

    # Discount vs Gross Margin correlation (n_pairs = COMPLETED with revenue > 0)
    xs: list[float] = []
    ys: list[float] = []
    tier_map: dict[float, list[float]] = defaultdict(list)
    neg_gm_count = 0
    for r in comp:
        if r["revenue"] > 0:
            d = r["discount_rate_f"]
            gm = r["gross_profit"] / r["revenue"]
            xs.append(d)
            ys.append(gm)
            tier_map[d].append(gm)
            if gm < 0:
                neg_gm_count += 1

    n_pairs = len(xs)
    sp_rho = spearman_corr(xs, ys)
    pe_r = pearson_corr(xs, ys)

    # OLS linear fit
    if n_pairs >= 2:
        mx = sum(xs) / n_pairs
        my = sum(ys) / n_pairs
        sxx = sum((x - mx) ** 2 for x in xs)
        sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
        slope = sxy / sxx if sxx > 0 else 0.0
        intercept = my - slope * mx
    else:
        slope = intercept = 0.0

    tiers = []
    scatter_sample_x = []
    scatter_sample_y = []
    for d_val in sorted(tier_map.keys()):
        gms = tier_map[d_val]
        gms_sorted = sorted(gms)
        neg_c = sum(1 for g in gms if g < 0)
        tiers.append(
            {
                "discount_pct": round(d_val * 100.0, 2),
                "n_tx": len(gms),
                "mean_gm_pct": round(statistics.fmean(gms) * 100.0, 2),
                "median_gm_pct": round(quantile_linear(gms_sorted, 0.5) * 100.0, 2),
                "negative_tx": neg_c,
            }
        )
        # Lay mau deu toi da 140 diem / bac de ve scatter muot tren trinh duyet
        step = max(1, len(gms_sorted) // 140)
        for idx in range(0, len(gms_sorted), step):
            scatter_sample_x.append(round(d_val * 100.0, 2))
            scatter_sample_y.append(round(gms_sorted[idx] * 100.0, 3))

    # Top outlier case studies
    outliers = [r for r in comp if r["is_valid_outlier"]]
    top_pos = sorted(outliers, key=lambda r: r["revenue"], reverse=True)[:3]
    top_neg = sorted(outliers, key=lambda r: r["gross_profit"])[:2]
    seen_ids = set()
    cases = []
    for r in top_pos + top_neg:
        if r["record_id"] in seen_ids:
            continue
        seen_ids.add(r["record_id"])
        cases.append(
            {
                "record_id": r["record_id"],
                "record_date": r["record_date"],
                "store_id": r["store_id"],
                "region": r["region"],
                "product_id": r["product_id"],
                "category": r["category"],
                "channel": r["channel"],
                "quantity": r["quantity"],
                "discount_pct": round(r["discount_rate_f"] * 100.0, 1),
                "revenue": r["revenue"],
                "gross_profit": r["gross_profit"],
                "gross_margin_pct": round(r["gross_profit"] / r["revenue"] * 100.0, 2) if r["revenue"] > 0 else None,
            }
        )

    return {
        "completed_n": n_comp,
        "completed_pct_of_clean": round(n_comp / len(clean) * 100.0, 2) if clean else 0.0,
        "std_ddof": 1,
        "revenue_stats": {
            "n": n_comp,
            "mean": round(mean_v, 2),
            "median": round(med_v, 2),
            "std_ddof1": round(std_v, 2),
            "min": int(revs[0]) if revs else 0,
            "p25": round(p25_v, 2),
            "p75": round(p75_v, 2),
            "max": int(revs[-1]) if revs else 0,
            "skewness": round(sample_skewness(revs, mean_v, std_v), 2),
            "non_outlier_n": len(non_out_revs),
            "non_outlier_mean": round(no_mean, 2),
            "non_outlier_std_ddof1": round(no_std, 2),
            "outlier_completed_count": len(outliers),
            "outlier_sample_values_m": [round(r["revenue"] / 1e6, 2) for r in outliers],
        },
        "histogram_regular_m": {"bin_starts": bin_edges[:-1], "counts": bin_counts},
        "monthly_trend": monthly_trend,
        "category_channel": cat_channel,
        "correlation": {
            "n_pairs": n_pairs,
            "recommended": "Spearman",
            "spearman_rho": round(sp_rho, 4),
            "pearson_r": round(pe_r, 4),
            "ols_slope": round(slope, 6),
            "ols_intercept": round(intercept, 6),
            "negative_margin_count": neg_gm_count,
            "tiers": tiers,
            "scatter_sample": {"x": scatter_sample_x, "y": scatter_sample_y},
        },
        "outlier_cases": cases,
    }


# ==============================================================================
# SKILL 3 & 4: KPI 2025 + CHAN DOAN PHAN RA Q3 vs Q4 (GATE 3) + BAO HANH
# ==============================================================================
def _compute_kpi_period(
    label: str, tx_rows: list[dict[str, Any]], mon_rows: list[dict[str, Any]]
) -> dict[str, Any]:
    comp = [r for r in tx_rows if r["status"] == "COMPLETED"]
    n_comp = len(comp)
    sum_r = sum(r["revenue"] for r in tx_rows)
    sum_c = sum(r["cogs"] for r in tx_rows)
    sum_g = sum(r["gross_profit"] for r in tx_rows)
    n_sup = sum(1 for r in comp if r["has_warranty_support"])

    valid_tgts = [m["revenue_target"] for m in mon_rows if m["revenue_target"] is not None]
    sum_tgt = sum(valid_tgts) if valid_tgts else 0
    has_targets = len(valid_tgts) > 0

    gm, gm_na = safe_ratio(sum_g, sum_r, "NA: Mẫu số SUM(r) = 0")
    aov, aov_na = safe_ratio(sum_r, n_comp, "NA: Mẫu số COUNT(COMPLETED) = 0")
    att, att_na = (
        safe_ratio(sum_r, sum_tgt, "NA: Mẫu số SUM(revenue_target) = 0")
        if has_targets
        else (None, "NA: Kỳ dữ liệu chưa có chỉ tiêu trong targets.csv")
    )
    sup, sup_na = safe_ratio(n_sup, n_comp, "NA: Mẫu số COUNT(COMPLETED) = 0")

    wdisc, _ = safe_ratio(sum(r["revenue"] * r["discount_rate_f"] for r in comp), sum_r, "NA")
    promos = [m["promo_index"] for m in mon_rows if m["promo_index"] is not None]
    avg_promo = statistics.fmean(promos) if promos else None

    return {
        "period": label,
        "total_transactions": len(tx_rows),
        "completed_transactions": n_comp,
        "total_revenue": sum_r,
        "total_cogs": sum_c,
        "total_gross_profit": sum_g,
        "gross_margin_pct": round(gm * 100.0, 6) if gm is not None else None,
        "aov_completed": round(aov, 2) if aov is not None else None,
        "total_revenue_target": sum_tgt if has_targets else None,
        "target_attainment_pct": round(att * 100.0, 6) if att is not None else None,
        "completed_with_support_tx": n_sup,
        "warranty_support_rate_pct": round(sup * 100.0, 6) if sup is not None else None,
        "weighted_discount_pct": round(wdisc * 100.0, 4) if wdisc is not None else None,
        "avg_promo_index": round(avg_promo, 3) if avg_promo is not None else None,
        "na_reason": "; ".join(x for x in (gm_na, aov_na, att_na, sup_na) if x),
    }


def _decomp_dim(
    q3_tx: list[dict[str, Any]],
    q4_tx: list[dict[str, Any]],
    key_fn,
    label_fields: list[str],
    total_dgp: int,
    q3_mon: list[dict[str, Any]] | None = None,
    q4_mon: list[dict[str, Any]] | None = None,
    promo_key_fn=None,
) -> list[dict[str, Any]]:
    def agg(rows: list[dict[str, Any]]) -> dict[tuple, dict[str, Any]]:
        d: dict[tuple, dict[str, Any]] = {}
        for r in rows:
            k = key_fn(r)
            e = d.get(k)
            if e is None:
                e = {"rev": 0, "cogs": 0, "gp": 0, "n_comp": 0, "rev_disc": 0.0, "list_val": 0.0}
                d[k] = e
            e["rev"] += r["revenue"]
            e["cogs"] += r["cogs"]
            e["gp"] += r["gross_profit"]
            if r["status"] == "COMPLETED":
                e["n_comp"] += 1
                e["rev_disc"] += r["revenue"] * r["discount_rate_f"]
                e["list_val"] += r["quantity"] * r["unit_price_f"]
        return d

    a3 = agg(q3_tx)
    a4 = agg(q4_tx)
    all_keys = sorted(set(a3.keys()) | set(a4.keys()))
    r3_tot = sum(x["rev"] for x in a3.values())
    r4_tot = sum(x["rev"] for x in a4.values())

    promo3: dict[Any, list[float]] = defaultdict(list)
    promo4: dict[Any, list[float]] = defaultdict(list)
    if q3_mon and q4_mon and promo_key_fn:
        for m in q3_mon:
            if m["promo_index"] is not None:
                promo3[promo_key_fn(m)].append(m["promo_index"])
        for m in q4_mon:
            if m["promo_index"] is not None:
                promo4[promo_key_fn(m)].append(m["promo_index"])

    out = []
    for k in all_keys:
        e3 = a3.get(k, {"rev": 0, "cogs": 0, "gp": 0, "n_comp": 0, "rev_disc": 0.0, "list_val": 0.0})
        e4 = a4.get(k, {"rev": 0, "cogs": 0, "gp": 0, "n_comp": 0, "rev_disc": 0.0, "list_val": 0.0})
        r3, r4 = e3["rev"], e4["rev"]
        g3, g4 = e3["gp"], e4["gp"]
        d_gp = g4 - g3
        d_rev = r4 - r3
        rev_eff, mgn_eff = shapley_2factor(r3, r4, g3, g4)
        gm3 = (g3 / r3 * 100.0) if r3 > 0 else None
        gm4 = (g4 / r4 * 100.0) if r4 > 0 else None
        wd3 = (e3["rev_disc"] / r3 * 100.0) if r3 > 0 else None
        wd4 = (e4["rev_disc"] / r4 * 100.0) if r4 > 0 else None
        cr3 = (e3["cogs"] / e3["list_val"] * 100.0) if e3["list_val"] > 0 else None
        cr4 = (e4["cogs"] / e4["list_val"] * 100.0) if e4["list_val"] > 0 else None
        share = (d_gp / total_dgp * 100.0) if total_dgp != 0 else None
        gp_pct = (d_gp / g3 * 100.0) if g3 != 0 else None

        row: dict[str, Any] = {f: val for f, val in zip(label_fields, k)}
        row.update(
            {
                "revenue_q3": r3,
                "revenue_q4": r4,
                "delta_revenue": d_rev,
                "rev_mix_q3_pct": round(r3 / r3_tot * 100.0, 2) if r3_tot > 0 else None,
                "rev_mix_q4_pct": round(r4 / r4_tot * 100.0, 2) if r4_tot > 0 else None,
                "gross_profit_q3": g3,
                "gross_profit_q4": g4,
                "delta_gp": d_gp,
                "delta_gp_pct": round(gp_pct, 2) if gp_pct is not None else None,
                "contribution_share_pct": round(share, 4) if share is not None else None,
                "revenue_effect_vnd": round(rev_eff, 2),
                "margin_effect_vnd": round(mgn_eff, 2),
                "gross_margin_q3_pct": round(gm3, 2) if gm3 is not None else None,
                "gross_margin_q4_pct": round(gm4, 2) if gm4 is not None else None,
                "delta_gross_margin_pp": round(gm4 - gm3, 2) if (gm3 is not None and gm4 is not None) else None,
                "weighted_disc_q3_pct": round(wd3, 2) if wd3 is not None else None,
                "weighted_disc_q4_pct": round(wd4, 2) if wd4 is not None else None,
                "cost_to_list_q3_pct": round(cr3, 2) if cr3 is not None else None,
                "cost_to_list_q4_pct": round(cr4, 2) if cr4 is not None else None,
            }
        )
        if promo_key_fn:
            pk = k[0]
            row["promo_index_q3"] = round(statistics.fmean(promo3[pk]), 2) if promo3[pk] else None
            row["promo_index_q4"] = round(statistics.fmean(promo4[pk]), 2) if promo4[pk] else None
        out.append(row)

    out.sort(key=lambda x: x["delta_gp"])
    # Gate 3 hard assertion: tong delta_gp cua chieu == total_dgp (sai lech = 0 VND!)
    assert sum(x["delta_gp"] for x in out) == total_dgp, f"Gate 3 fail on {label_fields}"
    return out


def execute_kpi_and_diagnosis(
    clean: list[dict[str, Any]], monthly: list[dict[str, Any]]
) -> dict[str, Any]:
    # Chi tinh tren lich su 2025 cho KPI & Q3/Q4 diagnosis
    tx_2025 = [r for r in clean if r["record_date"].startswith("2025-")]
    mon_2025 = [m for m in monthly if m["month"].startswith("2025-")]

    fy = _compute_kpi_period("FY_2025", tx_2025, mon_2025)
    quarterly = [fy]
    for q in ("Q1", "Q2", "Q3", "Q4"):
        quarterly.append(
            _compute_kpi_period(
                f"{q}_2025",
                [r for r in tx_2025 if r["quarter"] == q],
                [m for m in mon_2025 if m["quarter"] == q],
            )
        )
    q3_kpi = quarterly[3]
    q4_kpi = quarterly[4]

    q3_tx = [r for r in tx_2025 if r["quarter"] == "Q3"]
    q4_tx = [r for r in tx_2025 if r["quarter"] == "Q4"]
    q3_mon = [m for m in mon_2025 if m["quarter"] == "Q3"]
    q4_mon = [m for m in mon_2025 if m["quarter"] == "Q4"]

    total_dgp = q4_kpi["total_gross_profit"] - q3_kpi["total_gross_profit"]
    tot_rev_eff, tot_mgn_eff = shapley_2factor(
        q3_kpi["total_revenue"],
        q4_kpi["total_revenue"],
        q3_kpi["total_gross_profit"],
        q4_kpi["total_gross_profit"],
    )

    kpi_q3_vs_q4 = []
    for code, name, unit in (
        ("total_revenue", "Tổng doanh thu SUM(r)", "VNĐ"),
        ("total_gross_profit", "Tổng lợi nhuận gộp SUM(g)", "VNĐ"),
        ("gross_margin_pct", "Biên lợi nhuận gộp tổng SUM(g)/SUM(r)", "%"),
        ("aov_completed", "Giá trị GD hoàn tất bình quân (AOV)", "VNĐ/giao dịch"),
        ("target_attainment_pct", "Tỷ lệ hoàn thành chỉ tiêu SUM(r)/SUM(target)", "%"),
        ("warranty_support_rate_pct", "Tỷ lệ GD có liên hệ bảo hành (KPI riêng)", "%"),
    ):
        v3 = q3_kpi[code]
        v4 = q4_kpi[code]
        delta = (v4 - v3) if (v3 is not None and v4 is not None) else None
        pct = ((v4 - v3) / v3 * 100.0) if (v3 not in (None, 0) and v4 is not None) else None
        kpi_q3_vs_q4.append(
            {
                "kpi_code": code,
                "kpi_name": name,
                "unit": unit,
                "q3_2025": v3,
                "q4_2025": v4,
                "delta": round(delta, 4) if delta is not None else None,
                "pct_change": round(pct, 2) if pct is not None else None,
                "na_reason": "NA: Mẫu số Q3 = 0 hoặc thiếu dữ liệu" if pct is None else "",
            }
        )

    decomp_store = _decomp_dim(
        q3_tx, q4_tx, lambda r: (r["store_id"], r["unit_name"], r["region"]),
        ["store_id", "unit_name", "region"], total_dgp, q3_mon, q4_mon, lambda m: m["store_id"]
    )
    decomp_region = _decomp_dim(
        q3_tx, q4_tx, lambda r: (r["region"],),
        ["region"], total_dgp, q3_mon, q4_mon, lambda m: m["region"]
    )
    decomp_channel = _decomp_dim(q3_tx, q4_tx, lambda r: (r["channel"],), ["channel"], total_dgp)
    decomp_category = _decomp_dim(q3_tx, q4_tx, lambda r: (r["category"],), ["category"], total_dgp)
    decomp_segment = _decomp_dim(q3_tx, q4_tx, lambda r: (r["segment"],), ["segment"], total_dgp)
    decomp_ch_cat = _decomp_dim(q3_tx, q4_tx, lambda r: (r["channel"], r["category"]), ["channel", "category"], total_dgp)

    # Warranty by category
    comp_25 = [r for r in tx_2025 if r["status"] == "COMPLETED"]
    warranty_rows = []
    for cat in ("PHONE", "ACCESSORY", "LAPTOP", "HOME_DEVICE"):
        c_all = [r for r in comp_25 if r["category"] == cat]
        c_q3 = [r for r in c_all if r["quarter"] == "Q3"]
        c_q4 = [r for r in c_all if r["quarter"] == "Q4"]
        n_all = len(c_all)
        sup_all = sum(1 for r in c_all if r["has_warranty_support"])
        sup_q3 = sum(1 for r in c_q3 if r["has_warranty_support"])
        sup_q4 = sum(1 for r in c_q4 if r["has_warranty_support"])
        scores = [r["event_score_mean"] for r in c_all if r["event_score_mean"] is not None]
        warranty_rows.append(
            {
                "category": cat,
                "completed_tx_2025": n_all,
                "support_tx_2025": sup_all,
                "warranty_support_rate_2025_pct": round(sup_all / n_all * 100.0, 2) if n_all else None,
                "warranty_support_rate_q3_pct": round(sup_q3 / len(c_q3) * 100.0, 2) if c_q3 else None,
                "warranty_support_rate_q4_pct": round(sup_q4 / len(c_q4) * 100.0, 2) if c_q4 else None,
                "event_score_n_valid": len(scores),
                "event_score_na_count": n_all - len(scores),
                "event_score_mean_valid": round(statistics.fmean(scores), 3) if scores else None,
                "event_score_std_ddof1": round(statistics.stdev(scores), 3) if len(scores) > 1 else None,
                "avg_warranty_days": round(statistics.fmean(r["warranty_days"] for r in c_all), 1) if n_all else None,
            }
        )

    gate3 = {
        "status": "PASS",
        "gp_q3_vnd": q3_kpi["total_gross_profit"],
        "gp_q4_vnd": q4_kpi["total_gross_profit"],
        "total_delta_gp_vnd": total_dgp,
        "revenue_effect_vnd": round(tot_rev_eff, 0),
        "margin_effect_vnd": round(tot_mgn_eff, 0),
        "margin_effect_share_pct": round(tot_mgn_eff / total_dgp * 100.0, 2) if total_dgp else None,
        "revenue_effect_share_pct": round(tot_rev_eff / total_dgp * 100.0, 2) if total_dgp else None,
        "diffs_vnd": {
            "store": sum(x["delta_gp"] for x in decomp_store) - total_dgp,
            "region": sum(x["delta_gp"] for x in decomp_region) - total_dgp,
            "channel": sum(x["delta_gp"] for x in decomp_channel) - total_dgp,
            "category": sum(x["delta_gp"] for x in decomp_category) - total_dgp,
            "segment": sum(x["delta_gp"] for x in decomp_segment) - total_dgp,
            "channel_x_category": sum(x["delta_gp"] for x in decomp_ch_cat) - total_dgp,
        },
    }

    return {
        "fy2025": fy,
        "quarterly": quarterly,
        "kpi_q3_vs_q4": kpi_q3_vs_q4,
        "decomp": {
            "store": decomp_store,
            "region": decomp_region,
            "channel": decomp_channel,
            "category": decomp_category,
            "segment": decomp_segment,
            "channel_category": decomp_ch_cat,
        },
        "warranty_by_category": warranty_rows,
        "gate3": gate3,
    }


# ==============================================================================
# ORCHESTRATOR: CHAY TRON LUONG 4 SKILLS + LUU SESSION + DEMO REPLAY & FAILSAFE
# ==============================================================================
def _persist_session_artifacts(
    session_dir: Path,
    prep: dict[str, Any],
    diag: dict[str, Any],
    eda: dict[str, Any],
    timings: dict[str, float],
) -> dict[str, str]:
    session_dir.mkdir(parents=True, exist_ok=True)
    clean_cols = [
        "source_file", "source_row", "record_id", "record_date", "month",
        "store_id", "product_id", "customer_id", "channel", "quantity",
        "unit_price", "unit_cost", "discount_rate", "status", "warranty_days",
        "revenue", "cogs", "gross_profit", "gross_margin", "is_valid_outlier", "outlier_note",
    ]
    quar_cols = ["source_file", "source_row", "reason", *MANDATORY_TX_COLUMNS]
    dup_cols = [
        "source_file", "source_row", "reason",
        "kept_source_file", "kept_source_row", "normalized_record_id", *MANDATORY_TX_COLUMNS,
    ]
    master_cols = [
        *clean_cols,
        "unit_name", "region", "item_name", "category", "segment",
        "event_count", "has_warranty_support", "event_score_mean",
    ]

    write_csv_bom(session_dir / "clean.csv", clean_cols, prep["clean"])
    write_csv_bom(session_dir / "quarantine.csv", quar_cols, prep["quarantine"])
    write_csv_bom(session_dir / "duplicates.csv", dup_cols, prep["duplicates"])
    write_csv_bom(session_dir / "master_transactions.csv", master_cols, prep["clean"])

    if diag["quarterly"]:
        write_csv_bom(session_dir / "kpi_2025_summary.csv", list(diag["quarterly"][0].keys()), diag["quarterly"])
    if diag["kpi_q3_vs_q4"]:
        write_csv_bom(session_dir / "kpi_q3_vs_q4.csv", list(diag["kpi_q3_vs_q4"][0].keys()), diag["kpi_q3_vs_q4"])

    for key, fname in (
        ("store", "gp_decomp_store.csv"),
        ("region", "gp_decomp_region.csv"),
        ("channel", "gp_decomp_channel.csv"),
        ("category", "gp_decomp_category.csv"),
        ("segment", "gp_decomp_segment.csv"),
        ("channel_category", "gp_decomp_channel_category.csv"),
    ):
        rows = diag["decomp"][key]
        if rows:
            write_csv_bom(session_dir / fname, list(rows[0].keys()), rows)

    if diag["warranty_by_category"]:
        write_csv_bom(
            session_dir / "warranty_by_category.csv",
            list(diag["warranty_by_category"][0].keys()),
            diag["warranty_by_category"],
        )

    # Bao cao Markdown tom tat cua phien chay that
    g1 = prep["gate1"]
    g2 = prep["gate2"]
    g3 = diag["gate3"]
    fy = diag["fy2025"]
    md_lines = [
        "# BÁO CÁO PHIÊN CHẠY THỰC TẾ DATA ANALYTICS AGENT — MINH QUANG (ĐỀ 01)",
        "",
        f"- **Thời gian xử lý thực tế:** `{timings['total_s']}s` (`data_prep`: {timings['data_prep_s']}s, `eda`: {timings['eda_s']}s, `kpi_diagnosis`: {timings['kpi_diagnosis_s']}s)",
        f"- **Gate 1 (Đối soát dòng):** `raw={g1['raw_rows']:,} == clean({g1['clean_rows']:,}) + quarantine({g1['quarantine_rows']:,}) + duplicates({g1['duplicate_rows']:,})` (lệch `{g1['diff_rows']}`)",
        f"- **Gate 2 (Chống fan-out):** Số dòng trước/sau nối = `{g2['pre_join_tx']:,}` (lệch `{g2['diff_tx']}`), Doanh thu trước/sau nối = `{g2['pre_join_revenue_vnd']:,} VNĐ` (lệch `{g2['diff_revenue_vnd']} VNĐ`)",
        f"- **Gate 3 (Phân rã Q3→Q4):** `ΔGP = {g3['total_delta_gp_vnd']:+,} VNĐ` (sai lệch mọi chiều = `0 VNĐ`)",
        "",
        "## Chỉ số năm 2025",
        f"- Tổng doanh thu: `{fy['total_revenue']:,} VNĐ`",
        f"- Tổng lợi nhuận gộp: `{fy['total_gross_profit']:,} VNĐ` (Biên tổng: `{fy['gross_margin_pct']:.4f}%`)",
        f"- AOV COMPLETED: `{fy['aov_completed']:,.2f} VNĐ/đơn`",
        f"- Tỷ lệ hoàn thành chỉ tiêu: `{fy['target_attainment_pct']}`%",
        f"- Tỷ lệ liên hệ bảo hành (KPI riêng): `{fy['warranty_support_rate_pct']}`%",
        f"- Tương quan `(discount_rate, gross_margin)`: `Spearman ρ = {eda['correlation']['spearman_rho']}`, `Pearson r = {eda['correlation']['pearson_r']}` (`n_pairs = {eda['correlation']['n_pairs']:,}`)",
    ]
    (session_dir / "session_report.md").write_text("\n".join(md_lines) + "\n", encoding="utf-8")

    return {
        fn: sha256_file(session_dir / fn)
        for fn in (
            "clean.csv", "quarantine.csv", "duplicates.csv",
            "kpi_2025_summary.csv", "kpi_q3_vs_q4.csv", "gp_decomp_channel.csv", "session_report.md"
        )
        if (session_dir / fn).exists()
    }


def run_full_agent_session(
    mode: str = "de01",
    uploaded_csv_text: str | None = None,
    uploaded_filename: str | None = None,
    session_id: str | None = None,
) -> dict[str, Any]:
    """Chay that toan bo 4 Skills va luu ket qua theo phien tach biet khoi du lieu goc."""
    t_start = time.perf_counter()
    data_dir = resolve_data_dir()
    refs = load_reference_catalogs(data_dir)
    prefix = "sess_up_" if mode == "upload" else "sess_de01_"
    sid = session_id or f"{prefix}{uuid.uuid4().hex[:8]}"
    session_dir = SESSIONS_ROOT / sid

    t0 = time.perf_counter()
    raw_rows: list[dict[str, Any]] = []
    if mode == "upload" and uploaded_csv_text is not None:
        fname = uploaded_filename or "uploaded.csv"
        cleaned_text = uploaded_csv_text.lstrip("\ufeff")
        reader = csv.DictReader(io.StringIO(cleaned_text))
        raw_rows = _map_csv_rows(reader, fname, refs["schema_map"])
    else:
        for fname in ("source_A.csv", "source_B.csv"):
            with (data_dir / fname).open("r", encoding="utf-8-sig", newline="") as f:
                raw_rows.extend(_map_csv_rows(csv.DictReader(f), fname, refs["schema_map"]))

    prep = execute_data_prep(raw_rows, refs, max_valid_date=REPLAY_DATE_MAX if mode == "upload" else HIST_DATE_MAX)
    t_prep = round(time.perf_counter() - t0, 3)

    t1 = time.perf_counter()
    eda = execute_eda(prep["clean"])
    t_eda = round(time.perf_counter() - t1, 3)

    t2 = time.perf_counter()
    diag = execute_kpi_and_diagnosis(prep["clean"], prep["monthly"])
    t_diag = round(time.perf_counter() - t2, 3)

    total_s = round(time.perf_counter() - t_start, 3)
    timings = {
        "data_prep_s": t_prep,
        "eda_s": t_eda,
        "kpi_diagnosis_s": t_diag,
        "total_s": total_s,
    }

    hashes = _persist_session_artifacts(session_dir, prep, diag, eda, timings)

    return {
        "ok": True,
        "session_id": sid,
        "mode": mode,
        "source_label": uploaded_filename if mode == "upload" else "Bộ dữ liệu chuẩn Đề 01 (source_A + source_B)",
        "timings": timings,
        "skills_status": {
            "data_prep_skill": "DONE",
            "eda_skill": "DONE",
            "kpi_skill": "DONE",
            "diagnosis_skill": "DONE",
        },
        "gates": {
            "gate1": prep["gate1"],
            "gate2": prep["gate2"],
            "gate3": diag["gate3"],
            "gate4": {"status": "READY", "note": "Chạy nút Replay 2 lần để kích hoạt xác thực Gate 4"},
        },
        "eda": eda,
        "kpi": {
            "fy2025": diag["fy2025"],
            "quarterly": diag["quarterly"],
            "q3_vs_q4": diag["kpi_q3_vs_q4"],
        },
        "diagnosis": {
            "decomp": diag["decomp"],
            "warranty_by_category": diag["warranty_by_category"],
            "gate3": diag["gate3"],
        },
        "artifact_hashes": hashes,
    }


def run_replay_2x_demo() -> dict[str, Any]:
    """Chay that replay_batch.csv (1,050 dong) 2 lan lien tiep tren ban sao lich su 2025."""
    t0 = time.perf_counter()
    data_dir = resolve_data_dir()
    refs = load_reference_catalogs(data_dir)

    # Doc lich su 2025 sach tu source_A + source_B (khong sua file goc!)
    hist_raw: list[dict[str, Any]] = []
    for fname in ("source_A.csv", "source_B.csv"):
        with (data_dir / fname).open("r", encoding="utf-8-sig", newline="") as f:
            hist_raw.extend(_map_csv_rows(csv.DictReader(f), fname, refs["schema_map"]))
    base_prep = execute_data_prep(hist_raw, refs, max_valid_date=HIST_DATE_MAX)

    def to_raw_state(clean_rows: list[dict[str, Any]], prefix: str) -> list[dict[str, Any]]:
        out = []
        for idx, r in enumerate(clean_rows, start=1):
            rec = {"source_file": f"{prefix}::{r['source_file']}", "source_row_number": idx}
            for c in MANDATORY_TX_COLUMNS:
                rec[c] = str(r[c])
            out.append(rec)
        return out

    with (data_dir / "replay_batch.csv").open("r", encoding="utf-8-sig", newline="") as f:
        replay_raw = _map_csv_rows(csv.DictReader(f), "replay_batch.csv", refs["schema_map"])

    # Lan 1: State 2025 + replay_batch.csv
    r1_prep = execute_data_prep(
        to_raw_state(base_prep["clean"], "state2025") + replay_raw,
        refs,
        max_valid_date=REPLAY_DATE_MAX,
        is_replay=True,
    )
    # Lan 2: State sau Lan 1 + replay_batch.csv
    r2_prep = execute_data_prep(
        to_raw_state(r1_prep["clean"], "state_run1") + replay_raw,
        refs,
        max_valid_date=REPLAY_DATE_MAX,
        is_replay=True,
    )

    def summarize(p: dict[str, Any]) -> dict[str, Any]:
        rids = sorted(x["record_id"] for x in p["clean"])
        jan26_mon = [m for m in p["monthly"] if m["month"] == "2026-01"]
        jan26_tx = [x for x in p["clean"] if x["month"] == "2026-01"]
        return {
            "clean_rows": len(p["clean"]),
            "quarantine_rows": len(p["quarantine"]),
            "duplicate_rows": len(p["duplicates"]),
            "valid_keys_count": len(rids),
            "valid_keys_sha256": hashlib.sha256("\n".join(rids).encode("utf-8")).hexdigest()[:16],
            "total_revenue_vnd": sum(x["revenue"] for x in p["clean"]),
            "total_gross_profit_vnd": sum(x["gross_profit"] for x in p["clean"]),
            "jan2026_tx_count": len(jan26_tx),
            "jan2026_revenue_vnd": sum(x["revenue"] for x in jan26_tx),
            "jan2026_target_attainment": "NA" if all(m["target_attainment_pct"] is None for m in jan26_mon) else "ERROR",
            "jan2026_revenue_target": "NA" if all(m["revenue_target"] is None for m in jan26_mon) else "ERROR",
            "jan2026_events_na": all(x["event_count"] == 0 and x["event_score_mean"] is None for x in jan26_tx),
        }

    s1 = summarize(r1_prep)
    s2 = summarize(r2_prep)
    idempotent = (
        s1["valid_keys_sha256"] == s2["valid_keys_sha256"]
        and s1["total_revenue_vnd"] == s2["total_revenue_vnd"]
        and s1["clean_rows"] == s2["clean_rows"]
    )
    return {
        "ok": True,
        "gate4_status": "PASS" if idempotent else "STOP/HALT",
        "elapsed_s": round(time.perf_counter() - t0, 3),
        "baseline_2025_clean_rows": len(base_prep["clean"]),
        "replay_batch_rows": len(replay_raw),
        "run_1": s1,
        "run_2": s2,
        "diff_clean_rows": s2["clean_rows"] - s1["clean_rows"],
        "diff_revenue_vnd": s2["total_revenue_vnd"] - s1["total_revenue_vnd"],
        "idempotent_verified": idempotent,
    }


def run_missing_column_failsafe_demo(prior_session_id: str | None = None) -> dict[str, Any]:
    """Gia lap loi thieu cot bat buoc 'unit_price' -> chung minh STOP/HALT va bao toan 100% ket qua cu."""
    data_dir = resolve_data_dir()
    refs = load_reference_catalogs(data_dir)

    prior_hashes_before: dict[str, str] = {}
    session_dir = SESSIONS_ROOT / prior_session_id if prior_session_id else None
    if session_dir and session_dir.exists():
        for fn in ("clean.csv", "kpi_2025_summary.csv", "gp_decomp_channel.csv"):
            fp = session_dir / fn
            if fp.exists():
                prior_hashes_before[fn] = sha256_file(fp)

    # Tao CSV gia lap bi xoa cot unit_price
    broken_cols = [c for c in MANDATORY_TX_COLUMNS if c != "unit_price"]
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=broken_cols)
    w.writeheader()
    w.writerow(
        {
            "record_id": "D01-FAIL-001",
            "record_date": "2025-10-15",
            "store_id": "U001",
            "product_id": "P001",
            "customer_id": "C00001",
            "channel": "WEB",
            "quantity": "2",
            "unit_cost": "3000000",
            "discount_rate": "0.05",
            "status": "COMPLETED",
            "warranty_days": "365",
        }
    )

    caught_error = None
    try:
        reader = csv.DictReader(io.StringIO(buf.getvalue()))
        _map_csv_rows(reader, "simulated_missing_unit_price.csv", refs["schema_map"])
    except AgentGateHaltError as exc:
        caught_error = {
            "gate": exc.gate,
            "code": exc.code,
            "message": exc.message,
            "details": exc.details,
        }

    prior_hashes_after: dict[str, str] = {}
    if session_dir and session_dir.exists():
        for fn in prior_hashes_before:
            prior_hashes_after[fn] = sha256_file(session_dir / fn)

    preserved = prior_hashes_before == prior_hashes_after
    return {
        "ok": False,
        "gate1_status": "STOP/HALT",
        "error": caught_error,
        "prior_outputs_preserved": preserved,
        "prior_files_checked": list(prior_hashes_before.keys()),
    }


def load_task5_qa_evidence() -> dict[str, Any]:
    """Doc bang chung kiem thu thuc te tu outputs/task5/ cho Tab 4."""
    t5 = PROJECT_ROOT / "outputs" / "task5"
    res: dict[str, Any] = {"available": t5.exists()}
    if not t5.exists():
        return res

    pt = t5 / "pytest_output.txt"
    if pt.exists():
        res["pytest_output"] = pt.read_text(encoding="utf-8-sig", errors="replace")

    diff_csv = t5 / "independent_kpi_diff.csv"
    if diff_csv.exists():
        with diff_csv.open("r", encoding="utf-8-sig", newline="") as f:
            res["independent_kpi_diff"] = list(csv.DictReader(f))

    rep_json = t5 / "replay_idempotency_proof.json"
    if rep_json.exists():
        res["replay_proof"] = json.loads(rep_json.read_text(encoding="utf-8"))

    bench_json = t5 / "runtime_benchmark.json"
    if bench_json.exists():
        res["runtime_benchmark"] = json.loads(bench_json.read_text(encoding="utf-8"))

    return res
