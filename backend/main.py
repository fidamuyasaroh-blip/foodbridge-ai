import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from pathlib import Path

from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.db import init_db
from backend.routers import donors, recipients, tps, surplus, surplus_actions, logs

app = FastAPI(
    title="FoodBridge AI",
    description="Sistem Redistribusi Surplus Makanan MBG Berbasis GIS & AI Matching",
    version="1.0.0",
)

_origins_env = os.environ.get("CORS_ORIGINS", "*").strip()
_allow_origins = [o.strip() for o in _origins_env.split(",") if o.strip()] or ["*"]
_allow_credentials = _allow_origins != ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allow_origins,
    allow_credentials=_allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    init_db()


@app.middleware("http")
async def strip_api_prefix(request, call_next):
    # Allow frontend to use /api/* (Vite proxy style) in production too.
    path = request.scope.get("path", "")
    if path == "/api" or path.startswith("/api/"):
        request.scope["path"] = path[4:] or "/"
    return await call_next(request)


@app.get("/health")
def health():
    return {"status": "ok"}


_FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"


@app.get("/")
def root():
    index = _FRONTEND_DIST / "index.html"
    if index.is_file():
        return FileResponse(str(index))
    return {
        "name": "FoodBridge AI",
        "status": "ok",
        "docs": "/docs",
        "modules": ["donors", "recipients", "tps", "surplus", "matching", "logs"],
    }


app.include_router(donors.router)
app.include_router(recipients.router)
app.include_router(tps.router)
app.include_router(surplus.router)
app.include_router(surplus_actions.router)
app.include_router(logs.router)


# Serve built frontend (single-service deploy). Build with: cd frontend && npm run build
if _FRONTEND_DIST.is_dir():
    _assets = _FRONTEND_DIST / "assets"
    if _assets.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(full_path: str):
        # Don't shadow API/docs/openapi
        if full_path.startswith(("api/", "docs", "openapi.json", "redoc")):
            from fastapi import HTTPException
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (_FRONTEND_DIST / full_path).resolve()
        # prevent path traversal; only serve real files inside dist
        if full_path and str(candidate).startswith(str(_FRONTEND_DIST.resolve())) and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(_FRONTEND_DIST / "index.html"))
