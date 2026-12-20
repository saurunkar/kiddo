"""ConceptCardV1 extractor with deterministic local logic and gemini-helium live adapter."""

from __future__ import annotations

import base64
import json
import logging
import os
import re
import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Any

from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

from src.config import AppConfig, get_config
from src.contracts.models import ConceptCardV1, IngestionStatus
from src.parent_agent.evaluator import normalize_and_hash_ngrams

logger = logging.getLogger("mama.book_ingest.extractor")

HELIUM_MODEL_NAME = "gemini-helium"

_STOPWORDS: frozenset[str] = frozenset(
    {
        "the", "and", "for", "that", "this", "with", "from", "have", "were", "they",
        "their", "into", "over", "under", "once", "upon", "time", "said", "very",
        "when", "then", "there", "where", "what", "will", "would", "could", "should",
        "about", "after", "before", "little", "came", "went", "looked", "page", "book",
        "story", "chapter", "asked", "told", "made", "been", "some", "many", "more",
        "most", "other", "also", "just", "only", "like", "very", "here", "does", "done",
        "your", "ours", "mine", "them", "each", "every", "both", "much", "such", "than",
        "into", "onto", "down", "back", "good", "well", "great", "long", "tall", "small",
    }
)

_NUMBER_WORDS: dict[str, str] = {
    "one": "1",
    "two": "2",
    "three": "3",
    "four": "4",
    "five": "5",
    "six": "6",
    "seven": "7",
    "eight": "8",
    "nine": "9",
    "ten": "10",
    "eleven": "11",
    "twelve": "12",
}

_KNOWN_CHILD_OBJECTS: frozenset[str] = frozenset(
    {
        "mango", "mangoes", "apple", "apples", "banana", "bananas", "orange", "oranges",
        "elephant", "lion", "tiger", "monkey", "rabbit", "bird", "birds", "peacock",
        "butterfly", "fish", "turtle", "frog", "cat", "dog", "cow", "goat", "duck",
        "tree", "trees", "leaf", "leaves", "flower", "flowers", "lotus", "sun", "moon",
        "star", "stars", "cloud", "clouds", "rain", "rainbow", "river", "boat", "kite",
        "ball", "drum", "bell", "house", "train", "car", "bus", "wheel", "pot", "lamp",
        "diya", "cup", "spoon", "plate", "mat", "hat", "shoe", "book", "leaf", "seed",
        "circle", "square", "triangle", "red", "blue", "green", "yellow", "garden",
    }
)

_COUNT_MOTIF_RE = re.compile(
    r"\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+([a-z]{3,16})\b",
    re.IGNORECASE,
)
_WORD_RE = re.compile(r"[a-zA-Z]{3,20}")


class _ExtractedConceptsPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")

    objects: list[str] = Field(default_factory=list, max_length=12)
    phonics_cues: list[str] = Field(default_factory=list, max_length=8)
    counting_motifs: list[str] = Field(default_factory=list, max_length=8)


def _deterministic_extract_from_text(raw_text: str) -> _ExtractedConceptsPayload:
    lower_text = raw_text.lower()
    # Strip URLs/emails before mining words.
    cleaned = re.sub(r"https?://\S+", " ", lower_text)
    cleaned = re.sub(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", " ", cleaned)

    tokens = [w for w in _WORD_RE.findall(cleaned) if w not in _STOPWORDS and w not in _NUMBER_WORDS]
    counts = Counter(tokens)

    # Prioritize known early-childhood concrete objects, then frequent clean words.
    objects: list[str] = []
    for word, _ in counts.most_common():
        if word in _KNOWN_CHILD_OBJECTS and word not in objects:
            objects.append(word)
        if len(objects) >= 8:
            break
    if len(objects) < 6:
        for word, _ in counts.most_common():
            if word not in objects and len(word) <= 14:
                objects.append(word)
            if len(objects) >= 8:
                break

    # Derive concise phonics cues (never raw sentences).
    phonics_cues: list[str] = []
    seen_letters: set[str] = set()
    for obj in objects:
        letter = obj[0].lower()
        if letter in seen_letters:
            continue
        seen_letters.add(letter)
        phonics_cues.append(f"/{letter}/ as in {obj}")
        if len(phonics_cues) >= 6:
            break

    # Extract short counting motifs (e.g. "3 mangoes").
    counting_motifs: list[str] = []
    for match in _COUNT_MOTIF_RE.finditer(cleaned):
        num_tok = match.group(1).lower()
        noun_tok = match.group(2).lower()
        if noun_tok in _STOPWORDS or noun_tok in _NUMBER_WORDS:
            continue
        digit = _NUMBER_WORDS.get(num_tok, num_tok)
        motif = f"{digit} {noun_tok}"
        if motif not in counting_motifs:
            counting_motifs.append(motif)
        if len(counting_motifs) >= 6:
            break

    if not counting_motifs and objects:
        counting_motifs.append(f"count {objects[0]} (1-5)")

    return _ExtractedConceptsPayload(
        objects=objects[:12],
        phonics_cues=phonics_cues[:8],
        counting_motifs=counting_motifs[:8],
    )


def _deterministic_extract_from_image(image_bytes: bytes) -> _ExtractedConceptsPayload:
    try:
        with Image.open(BytesIO(image_bytes)) as img:
            orientation = "landscape" if img.width >= img.height else "portrait"
            return _ExtractedConceptsPayload(
                objects=["picture_page", orientation, "color", "shape"],
                phonics_cues=["/p/ as in picture", "/s/ as in shape", "/c/ as in color"],
                counting_motifs=["count shapes (1-5)"],
            )
    except Exception:
        return _ExtractedConceptsPayload(
            objects=["picture_page", "shape"],
            phonics_cues=["/p/ as in picture"],
            counting_motifs=["count objects (1-3)"],
        )


def _strip_json_fences(raw: str) -> str:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def _extract_with_live_gemini(
    *,
    raw_text: str | None,
    image_bytes: bytes | None,
    config: AppConfig,
) -> _ExtractedConceptsPayload | None:
    """Invoke gemini-helium (`store=False`), preferring GEMINI_API_KEY v1beta then Vertex AI."""
    if not raw_text and not image_bytes:
        return None
    try:
        from google import genai
        from google.genai import types

        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if api_key:
            client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
        else:
            client = genai.Client(
                vertexai=True,
                project=config.gcp_project,
                location=config.vertex_ai_location,
            )

        prompt = (
            "Inspect the uploaded children's book page image and/or text. "
            "Extract ONLY derived, copyright-safe early-childhood (ages 4-6) concept labels "
            "as JSON with keys: objects (list of 1-word concrete nouns pictured or mentioned), "
            "phonics_cues (list of short '/x/ as in word' cues), and counting_motifs (list of "
            "short '<n> <noun>' motifs). NEVER quote or copy sentences from the source material."
        )

        text_out = ""
        if hasattr(client, "interactions"):
            try:
                interaction_inputs: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
                if raw_text and raw_text.strip():
                    interaction_inputs.append({"type": "text", "text": raw_text[:8000]})
                if image_bytes:
                    interaction_inputs.append(
                        {
                            "type": "image",
                            "data": base64.b64encode(image_bytes).decode("ascii"),
                            "mime_type": "image/png",
                        }
                    )
                interaction = client.interactions.create(
                    model=HELIUM_MODEL_NAME,
                    input=interaction_inputs,
                    response_format=_ExtractedConceptsPayload.model_json_schema(),
                    store=False,
                )
                candidate_text = getattr(interaction, "output_text", None)
                if isinstance(candidate_text, str) and candidate_text.strip():
                    text_out = candidate_text
            except Exception:
                text_out = ""

        if not text_out.strip():
            input_payload: list[Any] = [prompt]
            if raw_text and raw_text.strip():
                input_payload.append(raw_text[:8000])
            if image_bytes:
                input_payload.append(types.Part.from_bytes(data=image_bytes, mime_type="image/png"))
            response = client.models.generate_content(
                model=HELIUM_MODEL_NAME,
                contents=input_payload,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                ),
            )
            text_out = response.text or ""

        parsed = json.loads(_strip_json_fences(text_out))
        return _ExtractedConceptsPayload.model_validate(parsed)
    except Exception as exc:
        logger.warning(
            "live_concept_extraction_fallback",
            extra={"structured": {"error_type": type(exc).__name__}},
        )
        return None


def _sanitize_label(label: str, *, max_len: int = 80) -> str:
    cleaned = " ".join(label.split()).strip()
    if not cleaned:
        return "Family Book"
    return cleaned[:max_len]


def extract_concept_card(
    family_id: str,
    job_id: str,
    *,
    raw_text: str | None = None,
    image_bytes: bytes | None = None,
    title_label: str = "Family Book",
    ttl_days: int = 30,
    use_live_model: bool = False,
    config: AppConfig | None = None,
) -> ConceptCardV1:
    """Extract an IP-safe TTL-scoped ConceptCardV1 without storing raw book paragraphs."""
    resolved_config = config or get_config()
    if ttl_days < 1:
        raise ValueError("ttl_days must be >= 1")

    ngram_hashes = normalize_and_hash_ngrams(raw_text, n=5) if raw_text else []

    def _mine_deterministic() -> dict[str, Any]:
        if raw_text and raw_text.strip():
            payload = _deterministic_extract_from_text(raw_text)
        elif image_bytes:
            payload = _deterministic_extract_from_image(image_bytes)
        else:
            payload = _ExtractedConceptsPayload(
                objects=["story_theme"],
                phonics_cues=["/s/ as in story"],
                counting_motifs=["count items (1-5)"],
            )
        return payload.model_dump(mode="json")

    extracted: _ExtractedConceptsPayload | None = None
    if use_live_model and (raw_text or image_bytes):
        extracted = _extract_with_live_gemini(
            raw_text=raw_text,
            image_bytes=image_bytes,
            config=resolved_config,
        )

    if extracted is None:
        try:
            from src.agents.curriculum_graph import run_adk_book_ingest

            raw_agent_out, _ = run_adk_book_ingest(
                family_id=family_id,
                job_id=job_id,
                raw_text=raw_text,
                image_bytes=image_bytes,
                deterministic_miner=_mine_deterministic,
                use_live_model=use_live_model,
                config=resolved_config,
            )
            extracted = _ExtractedConceptsPayload.model_validate(raw_agent_out)
        except Exception as exc:
            logger.warning(
                "adk_book_ingest_fallback",
                extra={"structured": {"error_type": type(exc).__name__}},
            )

    if extracted is None:
        extracted = _ExtractedConceptsPayload.model_validate(_mine_deterministic())

    # Ensure strictly short labels (no raw paragraph leakage).
    safe_objects = [o.strip()[:32] for o in extracted.objects if o.strip() and len(o.strip()) <= 32][:12]
    safe_phonics = [p.strip()[:48] for p in extracted.phonics_cues if p.strip() and len(p.strip()) <= 48][:8]
    safe_counting = [m.strip()[:48] for m in extracted.counting_motifs if m.strip() and len(m.strip()) <= 48][:8]

    expires_at = datetime.now(timezone.utc) + timedelta(days=ttl_days)
    card_id = f"card_{uuid.uuid4().hex[:16]}"

    card = ConceptCardV1(
        card_id=card_id,
        family_id=family_id,
        job_id=job_id,
        title_label=_sanitize_label(title_label),
        objects=safe_objects,
        phonics_cues=safe_phonics,
        counting_motifs=safe_counting,
        source_ngram_hashes=ngram_hashes,
        expires_at=expires_at,
        status=IngestionStatus.EXTRACTED,
    )
    logger.info(
        "concept_card_extracted",
        extra={
            "structured": {
                "card_id": card.card_id,
                "job_id": job_id,
                "object_count": len(card.objects),
                "hash_count": len(card.source_ngram_hashes),
                "ttl_days": ttl_days,
            }
        },
    )
    return card
