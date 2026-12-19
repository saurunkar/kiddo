"""Mama Educator multi-agent runtime powered by `google-adk` and `a2a-sdk`."""

from .curriculum_graph import (
    ParentGateBridgeAgent,
    run_adk_book_ingest,
    run_adk_book_ingest_async,
    run_adk_curriculum_pipeline,
    run_adk_curriculum_pipeline_async,
)
from .runtime import MamaAgenticLlm, ensure_adk_genai_env

__all__ = [
    "MamaAgenticLlm",
    "ParentGateBridgeAgent",
    "ensure_adk_genai_env",
    "run_adk_book_ingest",
    "run_adk_book_ingest_async",
    "run_adk_curriculum_pipeline",
    "run_adk_curriculum_pipeline_async",
]
