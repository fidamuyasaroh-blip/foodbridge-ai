from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.db import init_db
from backend.routers import donors, recipients, tps, surplus, surplus_actions, logs

app = FastAPI(
    title="FoodBridge AI",
    description="Sistem Redistribusi Surplus Makanan MBG Berbasis GIS & AI Matching",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    init_db()


@app.get("/")
def root():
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
