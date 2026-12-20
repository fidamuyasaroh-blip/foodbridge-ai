from datetime import datetime
from typing import Optional, List, Literal
from pydantic import BaseModel, Field


class MBGCreate(BaseModel):
    name: str
    address: str
    lat: float
    lon: float
    contact: Optional[str] = None


class RecipientCreate(BaseModel):
    name: str
    address: str
    lat: float
    lon: float
    capacity: int = Field(ge=0)
    need: int = Field(ge=0)
    contact: Optional[str] = None


class RecipientUpdate(BaseModel):
    name: Optional[str] = None
    address: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    capacity: Optional[int] = Field(default=None, ge=0)
    need: Optional[int] = Field(default=None, ge=0)
    contact: Optional[str] = None


class TPSCreate(BaseModel):
    name: str
    address: str
    lat: float
    lon: float


class TPSUpdate(BaseModel):
    name: Optional[str] = None
    address: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None


class FoodSurplusCreate(BaseModel):
    donor_id: int
    food_name: str
    portions: int = Field(gt=0)
    production_time: datetime
    expiry_time: datetime
    lat: Optional[float] = None
    lon: Optional[float] = None


class ProcessResponse(BaseModel):
    food_id: int
    eligibility: str
    reason: str
    next_action: str


class ApproveDistribution(BaseModel):
    food_id: int
    recipient_id: int
    scheduled_at: Optional[datetime] = None


class DisposeRequest(BaseModel):
    food_id: int
    tps_id: Optional[int] = None
    scheduled_at: Optional[datetime] = None
    reason: Optional[str] = None


class StatusUpdate(BaseModel):
    status: Literal["IN_TRANSIT", "DELIVERED", "DISPOSED_TO_TPS", "CANCELLED"]
