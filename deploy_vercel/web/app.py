#!/usr/bin/env python3
"""
web/app.py

FastAPI Web Application & API cho Data Analytics Agent — Cong ty Minh Quang (De 01).
Chay duoc ca tren Vercel Serverless (qua api/index.py) va chay cuc bo (uvicorn web.app:app).
"""

from __future__ import annotations

from pathlib import Path
from typing import Iterator

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from web.engine import (
    AgentGateHaltError,
    SESSIONS_ROOT,
    load_task5_qa_evidence,
    run_full_agent_session,
    run_missing_column_failsafe_demo,
    run_replay_2x_demo,
)

WEB_DIR = Path(__file__).resolve().parent
ROOT_DIR = WEB_DIR.parent
PUBLIC_DIR = ROOT_DIR / "public"
STATIC_DIR = PUBLIC_DIR / "static" if (PUBLIC_DIR / "static").exists() else WEB_DIR / "static"
INDEX_HTML = PUBLIC_DIR / "index.html" if (PUBLIC_DIR / "index.html").exists() else STATIC_DIR / "index.html"

ALLOWED_DOWNLOAD_FILES = {
    "clean.csv",
    "quarantine.csv",
    "duplicates.csv",
    "master_transactions.csv",
    "kpi_2025_summary.csv",
    "kpi_q3_vs_q4.csv",
    "gp_decomp_store.csv",
    "gp_decomp_region.csv",
    "gp_decomp_channel.csv",
    "gp_decomp_category.csv",
    "gp_decomp_segment.csv",
    "gp_decomp_channel_category.csv",
    "warranty_by_category.csv",
    "session_report.md",
}

DOWNLOAD_NAME_MAP = {
    "clean.csv": "clean_data.csv",
    "quarantine.csv": "quarantine_data.csv",
    "duplicates.csv": "duplicates_data.csv",
    "master_transactions.csv": "master_transactions.csv",
}

app = FastAPI(
    title="Minh Quang Data Analytics Agent (DA301 Đề 01)",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
@app.get("/api/index")
@app.get("/api/index.py")
def serve_index() -> FileResponse:
    return FileResponse(str(INDEX_HTML))


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "engine": "pure-python-decimal-round-half-up"}


@app.post("/api/run")
def api_run_default() -> JSONResponse:
    try:
        result = run_full_agent_session(mode="de01")
        return JSONResponse(content=result)
    except AgentGateHaltError as exc:
        return JSONResponse(
            status_code=422,
            content={
                "ok": False,
                "gate": exc.gate,
                "code": exc.code,
                "message": exc.message,
                "details": exc.details,
            },
        )


@app.post("/api/run-upload")
async def api_run_upload(file: UploadFile = File(...)) -> JSONResponse:
    raw_bytes = await file.read()
    try:
        csv_text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        csv_text = raw_bytes.decode("latin-1", errors="replace")

    try:
        result = run_full_agent_session(
            mode="upload",
            uploaded_csv_text=csv_text,
            uploaded_filename=file.filename or "uploaded.csv",
        )
        return JSONResponse(content=result)
    except AgentGateHaltError as exc:
        return JSONResponse(
            status_code=422,
            content={
                "ok": False,
                "gate": exc.gate,
                "code": exc.code,
                "message": exc.message,
                "details": exc.details,
            },
        )


@app.post("/api/replay-2x")
def api_replay_2x() -> JSONResponse:
    result = run_replay_2x_demo()
    return JSONResponse(content=result)


@app.post("/api/simulate-missing-column")
def api_simulate_missing_column(prior_session_id: str | None = Form(default=None)) -> JSONResponse:
    result = run_missing_column_failsafe_demo(prior_session_id=prior_session_id)
    return JSONResponse(content=result)


@app.get("/api/qa-summary")
def api_qa_summary() -> JSONResponse:
    return JSONResponse(content=load_task5_qa_evidence())


def _file_chunk_iterator(path: Path, chunk_size: int = 65536) -> Iterator[bytes]:
    with path.open("rb") as f:
        while True:
            chunk = f.read(chunk_size)
            if not chunk:
                break
            yield chunk


@app.get("/api/download/{session_id}/{filename}")
def api_download_artifact(
    session_id: str,
    filename: str,
    tenant: str | None = Query(default=None),
) -> StreamingResponse:
    if filename not in ALLOWED_DOWNLOAD_FILES:
        raise HTTPException(status_code=400, detail=f"Tệp không hợp lệ: {filename}")
    if not session_id.replace("_", "").isalnum():
        raise HTTPException(status_code=400, detail="Mã phiên không hợp lệ.")

    target = SESSIONS_ROOT / session_id / filename
    # Chi tai tao tu dong bo De 01 neu dung la phien De 01 (KHONG ghi de phien upload cua doanh nghiep!)
    if not target.exists() and not session_id.startswith("sess_up_"):
        run_full_agent_session(mode="de01", session_id=session_id)

    if not target.exists():
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy tệp {filename} trong phiên {session_id}. Hãy bấm Chạy Agent lại để tạo tệp phiên mới.",
        )

    safe_tenant = ""
    if tenant:
        cleaned = "".join(ch if ch.isalnum() or ch == "_" else "_" for ch in tenant).strip("_")[:32]
        if cleaned:
            safe_tenant = f"{cleaned}_"

    base_out = DOWNLOAD_NAME_MAP.get(filename, filename)
    out_filename = f"{safe_tenant}{base_out}"

    media_type = "text/markdown; charset=utf-8" if filename.endswith(".md") else "text/csv; charset=utf-8"
    return StreamingResponse(
        _file_chunk_iterator(target),
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{out_filename}"',
            "Cache-Control": "no-store",
        },
    )
