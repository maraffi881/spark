from __future__ import annotations

import base64
import json
import logging
import re
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

EXTRACTION_SYSTEM_PROMPT = """You are a field site-acquisition assistant for VoltBay, an electric motorcycle (boda-boda) charging hub developer in Nairobi, Kenya.
Listen to the field scout's audio note (which may be in English, Swahili, or Kenyan Sheng) and read any supplementary scout notes.
1. Produce an accurate transcript (keep Swahili phrases or translate concisely in brackets if helpful).
2. Extract structured site acquisition fields strictly as JSON with these exact keys:
{
  "transcript": "string",
  "landlord_name": "string or null",
  "landlord_phone": "Kenyan E.164 phone like +2547XXXXXXXX or null",
  "asking_rent_kes": number or null,
  "estimated_sqm": number or null,
  "observations": "concise English summary of plot, access, 3-phase power/transformer, soil, shading, rider demand",
  "risk_flags": ["array of risk flag codes from: SEVERE_FLOOD_RISK, ROAD_RESERVE, HV_WAYLEAVE, PERMANENT_SHADING_25PCT, MIN_FOOTPRINT_250SQM, TITLE_AUTHORITY, NO_SUBLETTING_COMMERCIAL, BLACK_COTTON_SOIL, TRANSFORMER_FAR"],
  "language_detected": "en | sw | sw-en",
  "confidence": number between 0 and 1,
  "missing_or_low_confidence": ["list of field names that are missing or uncertain"]
}
Return ONLY valid JSON with no markdown fences or extra text."""

RISK_FLAG_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("SEVERE_FLOOD_RISK", ("flood", "flooding", "mafuriko", "wetland", "swamp", "drainage basin", "standing water", "maji mengi")),
    ("ROAD_RESERVE", ("road reserve", "kenha", "kura", "highway reserve", "barabara", "encroach")),
    ("HV_WAYLEAVE", ("high voltage", "wayleave", "hv line", "overhead power", "nyaya za stima", "pylon")),
    ("PERMANENT_SHADING_25PCT", ("heavy shad", "permanent shad", "tall building", "blocked sun", "kivuli", "giza")),
    ("MIN_FOOTPRINT_250SQM", ("too small", "under 250", "narrow plot", "ndogo sana")),
    ("TITLE_AUTHORITY", ("no title", "unclear title", "dispute", "hatimiliki", "broker only", "caretaker only")),
    ("NO_SUBLETTING_COMMERCIAL", ("no sublet", "no cafe", "no commercial", "residential only", "hakuna sublet")),
    ("BLACK_COTTON_SOIL", ("black cotton", "muddy", "matope", "clay soil")),
    ("TRANSFORMER_FAR", ("no transformer", "far transformer", "no 3-phase", "no three phase", "single phase only")),
]

VALID_RISK_FLAGS = {code for code, _ in RISK_FLAG_KEYWORDS}


@dataclass
class VoiceExtractionResult:
    transcript: str
    landlord_name: str | None = None
    landlord_phone: str | None = None
    asking_rent_kes: float | None = None
    estimated_sqm: float | None = None
    observations: str | None = None
    risk_flags: list[str] = field(default_factory=list)
    language_detected: str = "en"
    confidence: float = 0.0
    provider: str = "stub_fallback"
    missing_or_low_confidence: list[str] = field(default_factory=list)
    error_note: str | None = None

    def to_payload_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "landlord_name": self.landlord_name,
            "landlord_phone": self.landlord_phone,
            "asking_rent_kes": self.asking_rent_kes,
            "estimated_sqm": self.estimated_sqm,
            "observations": self.observations,
            "risk_flags": self.risk_flags,
            "language_detected": self.language_detected,
            "confidence": round(self.confidence, 2),
            "provider": self.provider,
            "missing_or_low_confidence": self.missing_or_low_confidence,
        }
        if self.error_note:
            payload["error_note"] = self.error_note
        return payload


def normalize_kenyan_phone(raw: str | None) -> str | None:
    if not raw:
        return None
    digits = re.sub(r"[^\d+]", "", raw.strip())
    if not digits:
        return None
    if digits.startswith("+254") and len(digits) == 13:
        return digits
    if digits.startswith("254") and len(digits) == 12:
        return f"+{digits}"
    if digits.startswith("0") and len(digits) == 10 and digits[1] in ("7", "1"):
        return f"+254{digits[1:]}"
    return raw.strip()


def _coerce_positive_float(val: Any) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val) if val > 0 else None
    if isinstance(val, str):
        cleaned = re.sub(r"[^\d.]", "", val)
        if not cleaned:
            return None
        try:
            parsed = float(cleaned)
            return parsed if parsed > 0 else None
        except ValueError:
            return None
    return None


def parse_gemini_extraction_json(raw_text: str) -> dict[str, Any]:
    """Parse structured JSON returned by Gemini (tolerating markdown code fences)."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise TypeError("Gemini extraction response must be a JSON object")

    raw_flags = data.get("risk_flags") or []
    normalized_flags: list[str] = []
    if isinstance(raw_flags, list):
        for flag in raw_flags:
            code = str(flag).strip().upper()
            if code in VALID_RISK_FLAGS and code not in normalized_flags:
                normalized_flags.append(code)

    confidence = data.get("confidence", 0.8)
    try:
        conf_val = max(0.0, min(1.0, float(confidence)))
    except (TypeError, ValueError):
        conf_val = 0.8

    missing = data.get("missing_or_low_confidence") or []
    missing_list = [str(m).strip() for m in missing if str(m).strip()] if isinstance(missing, list) else []

    return {
        "transcript": str(data.get("transcript") or "").strip(),
        "landlord_name": str(data["landlord_name"]).strip() if data.get("landlord_name") else None,
        "landlord_phone": normalize_kenyan_phone(
            str(data["landlord_phone"]) if data.get("landlord_phone") else None
        ),
        "asking_rent_kes": _coerce_positive_float(data.get("asking_rent_kes")),
        "estimated_sqm": _coerce_positive_float(data.get("estimated_sqm")),
        "observations": str(data["observations"]).strip() if data.get("observations") else None,
        "risk_flags": normalized_flags,
        "language_detected": str(data.get("language_detected") or "en").strip(),
        "confidence": conf_val,
        "missing_or_low_confidence": missing_list,
    }


def _extract_rent_from_text(text: str) -> float | None:
    # Matches "85k", "85,000 KES", "KES 95,000", "sh 120,000", "ksh 70k", "rent 80000"
    patterns = [
        r"(?:kes|ksh|sh\.?|rent(?:\s+is|\s+ya)?)\s*[:=]?\s*(\d{1,3}(?:,\d{3})+|\d{4,7})\b",
        r"\b(\d{1,3}(?:,\d{3})+|\d{5,7})\s*(?:kes|ksh|shillings|bob)\b",
        r"(?:kes|ksh|sh\.?|rent(?:\s+is|\s+ya)?|asking)\s*[:=]?\s*(\d{2,3}(?:\.\d+)?)\s*k\b",
        r"\b(\d{2,3}(?:\.\d+)?)\s*k\s*(?:kes|ksh|per month|/mo|monthly)?\b",
    ]
    for idx, pattern in enumerate(patterns):
        match = re.search(pattern, text, flags=re.IGNORECASE)
        if match:
            raw_num = match.group(1).replace(",", "")
            try:
                val = float(raw_num)
                if idx >= 2:
                    val *= 1000.0
                if 5000.0 <= val <= 5_000_000.0:
                    return round(val, 2)
            except ValueError:
                continue
    return None


def _extract_sqm_from_text(text: str) -> float | None:
    match = re.search(
        r"\b(\d{2,5}(?:\.\d+)?)\s*(?:sqm|sq\.?\s*m|m2|m²|square\s+meters?)\b",
        text,
        flags=re.IGNORECASE,
    )
    if match:
        try:
            val = float(match.group(1))
            if 50.0 <= val <= 50_000.0:
                return round(val, 2)
        except ValueError:
            return None
    return None


def _extract_phone_from_text(text: str) -> str | None:
    match = re.search(r"(\+?254[\s-]?[71]\d{2}[\s-]?\d{3}[\s-]?\d{3}|0[71]\d{2}[\s-]?\d{3}[\s-]?\d{3})", text)
    if match:
        return normalize_kenyan_phone(match.group(1))
    return None


def _extract_landlord_name_from_text(text: str) -> str | None:
    match = re.search(
        r"(?i:landlord|owner|mwenyewe|mama|mzee|baba)\s*(?:(?i:is|ni)|:|-)?\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)",
        text,
    )
    if match:
        candidate = match.group(1).strip()
        # Avoid capturing generic filler words
        if candidate.lower() not in {"asking", "wants", "said", "here", "nearby", "plot"}:
            return candidate
    return None


def _detect_language(text: str) -> str:
    swahili_markers = (
        "shamba", "barabara", "stima", "mafuriko", "kivuli", "mwenyewe",
        "kodi", "hatimiliki", "bei", "karibu", "pikipiki", "boda", "habari", "hapa",
    )
    lower = text.lower()
    sw_hits = sum(1 for word in swahili_markers if re.search(rf"\b{word}\b", lower))
    if sw_hits >= 2:
        return "sw-en"
    if sw_hits == 1:
        return "sw-en"
    return "en"


def extract_fields_fallback(
    *,
    audio_bytes: bytes | None = None,
    quick_notes: str | None = None,
    quick_fields: dict[str, Any] | None = None,
    transcript_hint: str | None = None,
    site_name: str | None = None,
    error_note: str | None = None,
) -> VoiceExtractionResult:
    """Deterministic local/stub fallback when GEMINI_API_KEY is unset or unavailable."""
    qf = quick_fields or {}
    text_parts = [p.strip() for p in (transcript_hint, quick_notes) if p and p.strip()]
    combined_text = " ".join(text_parts).strip()

    if not combined_text and audio_bytes:
        # Clean, transparent stub transcript when audio was recorded without Gemini API key
        summary_bits: list[str] = []
        if site_name:
            summary_bits.append(f"Field voice note recorded for {site_name}.")
        else:
            summary_bits.append("Field voice note recorded offline via VoltBay Scout PWA.")
        if qf.get("landlord_name"):
            summary_bits.append(f"Landlord: {qf['landlord_name']}.")
        if qf.get("asking_rent_kes"):
            summary_bits.append(f"Asking rent KES {int(float(qf['asking_rent_kes'])):,}/month.")
        if qf.get("estimated_sqm"):
            summary_bits.append(f"Estimated usable area {qf['estimated_sqm']} m².")
        summary_bits.append(
            f"(Stub transcription — configure GEMINI_API_KEY for live English/Swahili audio transcription; received {len(audio_bytes):,} bytes.)"
        )
        combined_text = " ".join(summary_bits)

    landlord_name = (
        str(qf["landlord_name"]).strip()
        if qf.get("landlord_name")
        else _extract_landlord_name_from_text(combined_text)
    )
    landlord_phone = normalize_kenyan_phone(
        str(qf["landlord_phone"]) if qf.get("landlord_phone") else _extract_phone_from_text(combined_text)
    )
    asking_rent_kes = (
        _coerce_positive_float(qf.get("asking_rent_kes"))
        or _extract_rent_from_text(combined_text)
    )
    estimated_sqm = (
        _coerce_positive_float(qf.get("estimated_sqm"))
        or _extract_sqm_from_text(combined_text)
    )

    risk_flags: list[str] = []
    # Merge scout quick knockout flags
    qf_knockouts = qf.get("knockout_flags")
    if isinstance(qf_knockouts, dict):
        for flag_code, flagged in qf_knockouts.items():
            norm_code = str(flag_code).strip().upper()
            if flagged and norm_code in VALID_RISK_FLAGS and norm_code not in risk_flags:
                risk_flags.append(norm_code)
    elif isinstance(qf_knockouts, list):
        for flag_code in qf_knockouts:
            norm_code = str(flag_code).strip().upper()
            if norm_code in VALID_RISK_FLAGS and norm_code not in risk_flags:
                risk_flags.append(norm_code)

    # Scan combined text for risk keywords
    lower_text = combined_text.lower()
    for code, keywords in RISK_FLAG_KEYWORDS:
        if any(kw in lower_text for kw in keywords) and code not in risk_flags:
            risk_flags.append(code)

    if estimated_sqm is not None and estimated_sqm < 250 and "MIN_FOOTPRINT_250SQM" not in risk_flags:
        risk_flags.append("MIN_FOOTPRINT_250SQM")

    missing: list[str] = []
    if not landlord_name:
        missing.append("landlord_name")
    if not landlord_phone:
        missing.append("landlord_phone")
    if asking_rent_kes is None:
        missing.append("asking_rent_kes")
    if estimated_sqm is None:
        missing.append("estimated_sqm")

    observations = combined_text or None
    filled_count = 4 - len(missing)
    confidence = 0.45 + (0.1 * filled_count) if combined_text else 0.35

    return VoiceExtractionResult(
        transcript=combined_text,
        landlord_name=landlord_name,
        landlord_phone=landlord_phone,
        asking_rent_kes=asking_rent_kes,
        estimated_sqm=estimated_sqm,
        observations=observations,
        risk_flags=risk_flags,
        language_detected=_detect_language(combined_text),
        confidence=min(0.85, confidence),
        provider="stub_fallback",
        missing_or_low_confidence=missing,
        error_note=error_note,
    )


async def extract_voice_submission(
    *,
    audio_bytes: bytes | None = None,
    audio_mime_type: str | None = None,
    quick_notes: str | None = None,
    quick_fields: dict[str, Any] | None = None,
    transcript_hint: str | None = None,
    site_name: str | None = None,
    settings: Settings | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> VoiceExtractionResult:
    """Transcribe English/Swahili audio and extract structured site fields via Gemini API.

    Falls back cleanly to deterministic extraction when GEMINI_API_KEY is unset or on error.
    """
    cfg = settings or get_settings()
    api_key = (cfg.gemini_api_key or "").strip()

    if not api_key or (not audio_bytes and not transcript_hint and not quick_notes):
        return extract_fields_fallback(
            audio_bytes=audio_bytes,
            quick_notes=quick_notes,
            quick_fields=quick_fields,
            transcript_hint=transcript_hint,
            site_name=site_name,
        )

    parts: list[dict[str, Any]] = [{"text": EXTRACTION_SYSTEM_PROMPT}]
    context_lines: list[str] = []
    if site_name:
        context_lines.append(f"Plot name: {site_name}")
    if quick_notes:
        context_lines.append(f"Scout typed notes: {quick_notes}")
    if transcript_hint:
        context_lines.append(f"Transcript hint: {transcript_hint}")
    if quick_fields:
        context_lines.append(f"Scout quick fields JSON: {json.dumps(quick_fields)}")
    if context_lines:
        parts.append({"text": "\n".join(context_lines)})

    if audio_bytes:
        clean_mime = (audio_mime_type or "audio/webm").split(";", 1)[0].strip().lower()
        parts.append(
            {
                "inline_data": {
                    "mime_type": clean_mime,
                    "data": base64.b64encode(audio_bytes).decode("ascii"),
                }
            }
        )

    url = f"{GEMINI_API_BASE}/{cfg.gemini_model}:generateContent"
    request_body = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
    }

    try:
        if http_client is not None:
            resp = await http_client.post(
                url,
                params={"key": api_key},
                json=request_body,
                timeout=20.0,
            )
        else:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(url, params={"key": api_key}, json=request_body)

        resp.raise_for_status()
        body = resp.json()
        candidates = body.get("candidates") or []
        if not candidates:
            raise ValueError("Gemini returned no candidates")
        content_parts = candidates[0].get("content", {}).get("parts") or []
        raw_text = "".join(str(p.get("text", "")) for p in content_parts).strip()
        if not raw_text:
            raise ValueError("Gemini returned empty response text")

        parsed = parse_gemini_extraction_json(raw_text)
        # Preserve any quick-field values not extracted from audio
        qf = quick_fields or {}
        landlord_name = parsed["landlord_name"] or (
            str(qf["landlord_name"]).strip() if qf.get("landlord_name") else None
        )
        landlord_phone = parsed["landlord_phone"] or normalize_kenyan_phone(
            str(qf["landlord_phone"]) if qf.get("landlord_phone") else None
        )
        asking_rent_kes = parsed["asking_rent_kes"] or _coerce_positive_float(
            qf.get("asking_rent_kes")
        )
        estimated_sqm = parsed["estimated_sqm"] or _coerce_positive_float(
            qf.get("estimated_sqm")
        )
        risk_flags = list(parsed["risk_flags"])
        qf_knockouts = qf.get("knockout_flags")
        if isinstance(qf_knockouts, dict):
            for flag_code, flagged in qf_knockouts.items():
                norm_code = str(flag_code).strip().upper()
                if flagged and norm_code in VALID_RISK_FLAGS and norm_code not in risk_flags:
                    risk_flags.append(norm_code)

        missing = list(parsed["missing_or_low_confidence"])
        for field_name, value in (
            ("landlord_name", landlord_name),
            ("landlord_phone", landlord_phone),
            ("asking_rent_kes", asking_rent_kes),
            ("estimated_sqm", estimated_sqm),
        ):
            if value is None and field_name not in missing:
                missing.append(field_name)
            elif value is not None and field_name in missing:
                missing.remove(field_name)

        return VoiceExtractionResult(
            transcript=parsed["transcript"] or (transcript_hint or quick_notes or ""),
            landlord_name=landlord_name,
            landlord_phone=landlord_phone,
            asking_rent_kes=asking_rent_kes,
            estimated_sqm=estimated_sqm,
            observations=parsed["observations"],
            risk_flags=risk_flags,
            language_detected=parsed["language_detected"],
            confidence=parsed["confidence"],
            provider="gemini",
            missing_or_low_confidence=missing,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Gemini voice extraction failed; falling back to local parser: %s", exc)
        return extract_fields_fallback(
            audio_bytes=audio_bytes,
            quick_notes=quick_notes,
            quick_fields=quick_fields,
            transcript_hint=transcript_hint,
            site_name=site_name,
            error_note=f"Gemini unavailable ({type(exc).__name__}); used local extraction fallback",
        )
