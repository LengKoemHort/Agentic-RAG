"""Configuration for the RAG system."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv


def env_bool(key: str, default: bool | None = None) -> bool | None:
    value = os.environ.get(key)
    if value is None:
        return default
    return value.lower() in {"1", "true", "yes", "on"}


def env_int(key: str, default: int | None = None) -> int | None:
    value = os.environ.get(key)
    if value is None or value == "":
        return default
    return int(value)


def env_float(key: str, default: float | None = None) -> float | None:
    value = os.environ.get(key)
    if value is None or value == "":
        return default
    return float(value)


PROJECT_ROOT = Path(__file__).resolve().parents[4]

_env_path = PROJECT_ROOT / ".env"
if _env_path.exists():
    load_dotenv(_env_path)


SUPPORTED_EXTENSIONS = {
    "text": [".txt", ".md"],
    "word": [".docx", ".doc"],
    "spreadsheet": [".xlsx", ".xls"],
    "presentation": [".pptx", ".ppt"],
    "csv": [".csv"],
    "tsv": [".tsv"],
}


# Path to the local bge-reranker-v2-m3 model (cross-encoder).
RERANKER_MODEL_PATH = os.environ.get("RERANKER_MODEL_PATH")


# Master switch - set to False to fall back to the classic single-pass retrieval.
AGENTIC_RAG_ENABLED = env_bool("AGENTIC_RAG_ENABLED")


# Retrieval passes.
TOP_K_BROAD = env_int("AGENTIC_TOP_K_BROAD")
TOP_K_RERANK = env_int("AGENTIC_TOP_K_RERANK")
RETRIEVAL_K = env_int("AGENTIC_RETRIEVAL_K")


# Confidence gating.
CONFIDENCE_THRESHOLD_KM = env_float("AGENTIC_CONFIDENCE_THRESHOLD_KM")
CONFIDENCE_THRESHOLD_EN = env_float("AGENTIC_CONFIDENCE_THRESHOLD_EN")

# Hard floor below which a query is rejected outright, regardless of language.
# Between this floor and CONFIDENCE_THRESHOLD_*, the top-1 chunk is used to ask
# the user a clarifying follow-up question instead of confidently answering.
CONFIDENCE_REJECT_FLOOR = env_float("AGENTIC_CONFIDENCE_REJECT_FLOOR", 0.50)


# Retry policy.
MAX_RETRIES = env_int("AGENTIC_MAX_RETRIES")


# Query path controls.
QUERY_VALIDATION_ENABLED = env_bool("AGENTIC_QUERY_VALIDATION_ENABLED")
# Keep follow-up questions enabled by default for drop-in folder replacement.
FOLLOWUP_SUGGESTIONS_ENABLED = env_bool("AGENTIC_FOLLOWUPS_ENABLED")
FOLLOWUP_SUGGESTIONS_COUNT = max(0, env_int("AGENTIC_FOLLOWUPS_COUNT"))


# LLM feature toggles.
LLM_CONTENT_ENABLED = env_bool("LLM_CONTENT_ENABLED")
# Stream generated answer tokens to the browser as they are produced (Redis bus).
STREAM_TOKENS_ENABLED = env_bool("AGENTIC_STREAM_TOKENS_ENABLED", default=True)

# Language support.
SUPPORTED_LANGUAGES = ["km", "en", "multi"]


# Query queue.
QUEUE_MAX_WORKERS = env_int("AGENTIC_QUEUE_MAX_WORKERS")
QUEUE_MAX_QUEUE_SIZE = env_int("AGENTIC_QUEUE_MAX_QUEUE_SIZE")
QUEUE_TIMEOUT_SECONDS = env_int("AGENTIC_QUEUE_TIMEOUT_SECONDS")
QUEUE_DEFAULT_PRIORITY = env_int("AGENTIC_QUEUE_DEFAULT_PRIORITY")


# Chunking
CHUNK_SIZE = env_int("CHUNK_SIZE")
CHUNK_OVERLAP = env_int("CHUNK_OVERLAP")
EMBED_BATCH_SIZE = env_int("EMBED_BATCH_SIZE")
QDRANT_UPSERT_BATCH_SIZE = env_int("QDRANT_UPSERT_BATCH_SIZE")

# Model Configuration
LLM_MODEL_NAME = os.environ.get("LLM_MODEL_NAME")

# Prompts

_ANSWER_PREFIX_INSTRUCTION = (
    "If the question is specific and factual (asking for a particular value, date, name, "
    "requirement, etc.), you MUST begin your answer with exactly one direct-answer line "
    "in this format: **Answer:** <the specific value/date/name/requirement that answers "
    "the question>. Then add a blank line and follow with supporting details/explanation "
    "below it. Never skip the **Answer:** line for a factual question, even if the details "
    "section repeats it. If the question is broad or open-ended, skip the **Answer:** line "
    "and answer normally.\n\n"
)

SYNTHESIS_PROMPT = f"""You are a helpful assistant.
Extract the answer from the context below based on the question.
If the answer is not in the context, use the context to answer as best you can.
Do NOT say "not found" if the context contains the information.
CRITICAL: Answer in the EXACT SAME language as the context below. If the context is in English, answer in English. If the context is in Khmer, answer in Khmer. NEVER translate the context content.
{_ANSWER_PREFIX_INSTRUCTION}Context:
{{context}}

Question:
{{question}}

Answer:"""

# Kept as an alias for any external code still importing the old name.
CONTENT_SYNTHESIS_PROMPT = SYNTHESIS_PROMPT
