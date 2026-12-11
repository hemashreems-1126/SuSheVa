from fastapi.responses import JSONResponse
import logging
import os
import sys
from contextlib import asynccontextmanager

# Ensure backend root is in sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.security import RateLimitMiddleware, SecurityHeadersMiddleware, cors_settings
from app.config import settings
from app.db.session import init_db
from app.services.automation import auto_investigator
from app.services.seed import auto_seed_initial_data, start_background_seed, seed_state
from app.api.router import api_router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger(settings.PROJECT_NAME)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(f"Starting {settings.PROJECT_NAME} v{settings.VERSION} in {settings.ENVIRONMENT} mode...")
    init_db()
    logger.info("Database tables verified / initialized.")
    # Auto-seed sample ledger, prioritized alerts, investigations & evaluations if DB is empty
    if settings.SEED_IN_BACKGROUND:
        start_background_seed()
    else:
        auto_seed_initial_data()
    # AI investigates every triaged alert in the background (waits until seeding is done).
    auto_investigator.start()
    yield
    auto_investigator.stop()
    logger.info(f"Shutting down {settings.PROJECT_NAME}...")


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="SentinelGraph — fact-checked AML investigation assistant",
    lifespan=lifespan
)

# Configure CORS


@app.middleware("http")
async def warming_up_guard(request, call_next):
    """While the demo data is still being created, data routes answer 503 + Retry-After.
    The web app treats that as "server waking up" and retries, instead of showing zeros."""
    path = request.url.path
    if (not seed_state["ready"] and path.startswith(settings.API_PREFIX)
            and not path.startswith(f"{settings.API_PREFIX}/health") and request.method != "OPTIONS"):
        return JSONResponse({"detail": "The server is preparing its demo data. Try again in a few seconds."},
                            status_code=503, headers={"Retry-After": "5"})
    return await call_next(request)


# Added last = outermost, so CORS and security headers also apply to 429/503 above.
app.add_middleware(RateLimitMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(CORSMiddleware, **cors_settings())

# Mount API routers
app.include_router(api_router, prefix=settings.API_PREFIX)


# One-link deployment: when the built web app is present (the Docker image copies frontend/dist to
# backend/static), the same server serves it, so the app and its API share one address.
STATIC_DIR = os.environ.get("FRONTEND_DIST") or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static")

if os.path.isfile(os.path.join(STATIC_DIR, "index.html")):
    from fastapi.responses import FileResponse
    from fastapi.staticfiles import StaticFiles

    app.mount("/assets", StaticFiles(directory=os.path.join(STATIC_DIR, "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def web_app(full_path: str):
        if full_path.startswith(settings.API_PREFIX.strip("/") + "/") or full_path in ("docs", "openapi.json", "redoc"):
            return JSONResponse({"detail": "Not Found"}, status_code=404)
        candidate = os.path.realpath(os.path.join(STATIC_DIR, full_path))
        if full_path and candidate.startswith(os.path.realpath(STATIC_DIR) + os.sep) and os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(os.path.join(STATIC_DIR, "index.html"))  # client-side routes
else:
    @app.get("/")
    def root():
        return {
            "service": settings.PROJECT_NAME,
            "status": "online",
            "docs_url": "/docs",
            "api_prefix": settings.API_PREFIX
        }


if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("app.main:app", host="0.0.0.0", port=port)
