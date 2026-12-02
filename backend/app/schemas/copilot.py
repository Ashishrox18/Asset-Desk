"""Pydantic schemas for Asset Operations Copilot requests, tools, and grounded responses."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.device import DeviceResponse
from app.schemas.quality import AISuggestionResponse, DataQualityIssueResponse

ToolName = Literal[
    "get_asset_summary",
    "search_devices",
    "get_device_details",
    "get_data_quality_summary",
    "get_data_quality_issues",
    "get_warranty_summary",
    "get_expiring_warranties",
    "explain_device_issue",
    "create_correction_suggestion",
]


class CopilotContext(BaseModel):
    active_section: str | None = Field(default=None, max_length=40)
    selected_asset_tag: str | None = Field(default=None, max_length=32)
    selected_issue_id: str | None = Field(default=None, max_length=64)


class CopilotMessageTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=1000)


class CopilotChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=600)
    history: list[CopilotMessageTurn] = Field(default_factory=list, max_length=8)
    context: CopilotContext | None = None


class CopilotToolCall(BaseModel):
    tool: ToolName
    arguments: dict[str, Any] = Field(default_factory=dict)


class CopilotMetric(BaseModel):
    label: str
    value: str | int


class CopilotActionLink(BaseModel):
    label: str
    action_type: Literal["open_device", "navigate_section", "generate_suggestions"]
    target: str


class CopilotChatResponse(BaseModel):
    answer: str
    tool_used: ToolName
    applied_filters: dict[str, Any] = Field(default_factory=dict)
    data_source: str
    provider: str
    is_mock: bool
    metrics: list[CopilotMetric] = Field(default_factory=list)
    devices: list[DeviceResponse] = Field(default_factory=list)
    issues: list[DataQualityIssueResponse] = Field(default_factory=list)
    suggestions: list[AISuggestionResponse] = Field(default_factory=list)
    actions: list[CopilotActionLink] = Field(default_factory=list)
    total_matching: int | None = None
