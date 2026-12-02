"""Asset Operations Copilot REST API endpoint."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.schemas.copilot import CopilotChatRequest, CopilotChatResponse
from app.services.copilot_service import handle_copilot_chat

router = APIRouter(prefix="/copilot", tags=["copilot"])


@router.post("/chat", response_model=CopilotChatResponse)
async def copilot_chat(
    payload: CopilotChatRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> CopilotChatResponse:
    return await handle_copilot_chat(db, payload, settings=settings)
