"""Local zero-key multimodal asset studio plus opt-in Cloud Studio adapters."""

from __future__ import annotations

import hashlib
import json
import math
import struct
import wave
from pathlib import Path
from typing import Any

from src.contracts.models import AssetKind, AssetRef, LanguageTag

# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _write_asset(
    output_dir: Path,
    rel_path: str,
    data: bytes,
    *,
    asset_id: str,
    asset_kind: AssetKind,
    mime_type: str,
    duration_ms: int | None = None,
    resolution: str | None = None,
    loudness_lufs: float | None = None,
) -> AssetRef:
    target = output_dir / rel_path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return AssetRef(
        asset_id=asset_id,
        asset_kind=asset_kind,
        sha256=_sha256_bytes(data),
        mime_type=mime_type,
        byte_size=len(data),
        duration_ms=duration_ms,
        resolution=resolution,
        loudness_lufs=loudness_lufs,
        local_bundle_path=rel_path.replace("\\", "/"),
    )


# ---------------------------------------------------------------------------
# 1. Layered SVGs (sprites/)
# ---------------------------------------------------------------------------


def _wrap_svg(title: str, bg_color: str, base: str, detail: str, highlight: str) -> str:
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img">\n'
        f"  <title>{title}</title>\n"
        '  <g id="layer-bg">\n'
        f'    <circle cx="128" cy="128" r="112" fill="{bg_color}"/>\n'
        "  </g>\n"
        '  <g id="layer-base">\n'
        f"    {base}\n"
        "  </g>\n"
        '  <g id="layer-detail">\n'
        f"    {detail}\n"
        "  </g>\n"
        '  <g id="layer-highlight">\n'
        f"    {highlight}\n"
        "  </g>\n"
        "</svg>\n"
    )


_SPRITE_SPECS: tuple[tuple[str, str, str], ...] = (
    (
        "mango",
        "sprite_mango",
        _wrap_svg(
            "Alphonso Mango",
            "#FFF4D9",
            '<path d="M126 62 C178 60, 200 112, 180 162 C164 202, 108 214, 78 184 C54 160, 74 68, 126 62 Z" fill="#FFB300" stroke="#A65E00" stroke-width="5"/>',
            '<path d="M126 62 C122 44, 134 32, 146 30" fill="none" stroke="#5D4037" stroke-width="7" stroke-linecap="round"/><path d="M132 54 C156 36, 184 42, 186 58 C168 68, 148 68, 132 54 Z" fill="#43A047"/>',
            '<ellipse cx="110" cy="118" rx="18" ry="30" transform="rotate(-18 110 118)" fill="#FFE082" opacity="0.65"/>',
        ),
    ),
    (
        "ball",
        "sprite_ball",
        _wrap_svg(
            "Play Ball",
            "#E3F2FD",
            '<circle cx="128" cy="128" r="78" fill="#EF5350" stroke="#8E2424" stroke-width="5"/>',
            '<path d="M52 118 Q128 84 204 118" fill="none" stroke="#FFCA28" stroke-width="18"/><path d="M54 148 Q128 182 202 148" fill="none" stroke="#29B6F6" stroke-width="16"/>',
            '<ellipse cx="98" cy="90" rx="22" ry="12" transform="rotate(-25 98 90)" fill="#FFFFFF" opacity="0.55"/>',
        ),
    ),
    (
        "auto_rickshaw",
        "sprite_auto_rickshaw",
        _wrap_svg(
            "Auto Rickshaw",
            "#F1F8E9",
            '<path d="M48 164 L54 110 C58 84, 78 72, 108 72 L166 72 C192 72, 206 94, 210 128 L210 164 Z" fill="#2E7D32" stroke="#1B5E20" stroke-width="5"/><rect x="48" y="132" width="162" height="36" rx="12" fill="#FBC02D"/>',
            '<rect x="74" y="88" width="54" height="36" rx="6" fill="#E0F7FA"/><rect x="138" y="88" width="44" height="36" rx="6" fill="#E0F7FA"/><circle cx="88" cy="176" r="22" fill="#37474F"/><circle cx="176" cy="176" r="22" fill="#37474F"/>',
            '<circle cx="88" cy="176" r="9" fill="#CFD8DC"/><circle cx="176" cy="176" r="9" fill="#CFD8DC"/><circle cx="204" cy="148" r="7" fill="#FFF9C4"/>',
        ),
    ),
    (
        "train",
        "sprite_train",
        _wrap_svg(
            "Toy Train",
            "#E8EAF6",
            '<rect x="40" y="96" width="150" height="72" rx="14" fill="#1E88E5" stroke="#0D47A1" stroke-width="5"/><rect x="150" y="64" width="52" height="44" rx="8" fill="#1565C0"/>',
            '<rect x="64" y="66" width="24" height="32" rx="4" fill="#E53935"/><rect x="158" y="76" width="32" height="22" rx="4" fill="#E3F2FD"/><circle cx="78" cy="176" r="20" fill="#424242"/><circle cx="130" cy="176" r="20" fill="#424242"/><circle cx="178" cy="176" r="20" fill="#424242"/>',
            '<circle cx="78" cy="176" r="8" fill="#FFD54F"/><circle cx="130" cy="176" r="8" fill="#FFD54F"/><circle cx="178" cy="176" r="8" fill="#FFD54F"/>',
        ),
    ),
    (
        "star",
        "sprite_star",
        _wrap_svg(
            "Glowing Star",
            "#263238",
            '<polygon points="128,44 152,98 210,104 166,144 178,202 128,172 78,202 90,144 46,104 104,98" fill="#FFD54F" stroke="#F57F17" stroke-width="5" stroke-linejoin="round"/>',
            '<circle cx="110" cy="126" r="6" fill="#5D4037"/><circle cx="146" cy="126" r="6" fill="#5D4037"/><path d="M112 146 Q128 160 144 146" fill="none" stroke="#5D4037" stroke-width="5" stroke-linecap="round"/>',
            '<polygon points="128,60 142,96 174,100 148,120 128,110" fill="#FFF9C4" opacity="0.65"/>',
        ),
    ),
    (
        "lotus",
        "sprite_lotus",
        _wrap_svg(
            "Pink Lotus",
            "#FCE4EC",
            '<path d="M128 58 C154 96, 158 144, 128 176 C98 144, 102 96, 128 58 Z" fill="#EC407A" stroke="#AD1457" stroke-width="4"/><path d="M84 92 C112 108, 124 142, 128 176 C92 168, 72 136, 84 92 Z" fill="#F48FB1"/><path d="M172 92 C144 108, 132 142, 128 176 C164 168, 184 136, 172 92 Z" fill="#F48FB1"/>',
            '<path d="M56 178 Q128 212 200 178 Q166 164 128 172 Q90 164 56 178 Z" fill="#43A047"/><circle cx="128" cy="164" r="10" fill="#FFD54F"/>',
            '<path d="M128 74 C140 100, 140 126, 128 148" fill="none" stroke="#FCE4EC" stroke-width="5" stroke-linecap="round" opacity="0.7"/>',
        ),
    ),
    (
        "clay_pot",
        "sprite_clay_pot",
        _wrap_svg(
            "Terracotta Matka",
            "#FFF3E0",
            '<ellipse cx="128" cy="148" rx="68" ry="58" fill="#D86A42" stroke="#8D3B1D" stroke-width="5"/><rect x="94" y="64" width="68" height="32" rx="10" fill="#C85B34" stroke="#8D3B1D" stroke-width="5"/>',
            '<path d="M72 136 Q128 162 184 136" fill="none" stroke="#FFE0B2" stroke-width="7" stroke-dasharray="10 8"/><ellipse cx="128" cy="64" rx="40" ry="10" fill="#A14322"/>',
            '<ellipse cx="102" cy="128" rx="14" ry="26" transform="rotate(14 102 128)" fill="#FFAB91" opacity="0.45"/>',
        ),
    ),
    (
        "tabla",
        "sprite_tabla",
        _wrap_svg(
            "Classical Tabla",
            "#EDE7F6",
            '<path d="M62 108 L194 108 L174 196 C158 210, 98 210, 82 196 Z" fill="#8D6E63" stroke="#4E342E" stroke-width="5"/><ellipse cx="128" cy="108" rx="68" ry="28" fill="#F5F5DC" stroke="#4E342E" stroke-width="5"/>',
            '<ellipse cx="128" cy="108" rx="28" ry="12" fill="#212121"/><path d="M74 128 L88 192 M104 134 L112 198 M152 134 L144 198 M182 128 L168 192" stroke="#D7CCC8" stroke-width="4"/>',
            '<ellipse cx="116" cy="102" rx="16" ry="5" fill="#FFFFFF" opacity="0.45"/>',
        ),
    ),
    (
        "rainbow",
        "sprite_rainbow",
        _wrap_svg(
            "Monsoon Rainbow",
            "#E0F7FA",
            '<path d="M36 178 A92 92 0 0 1 220 178" fill="none" stroke="#EF5350" stroke-width="18"/><path d="M54 178 A74 74 0 0 1 202 178" fill="none" stroke="#FFA726" stroke-width="18"/><path d="M72 178 A56 56 0 0 1 184 178" fill="none" stroke="#FFEE58" stroke-width="18"/>',
            '<path d="M90 178 A38 38 0 0 1 166 178" fill="none" stroke="#66BB6A" stroke-width="18"/><path d="M108 178 A20 20 0 0 1 148 178" fill="none" stroke="#42A5F5" stroke-width="18"/>',
            '<circle cx="52" cy="182" r="22" fill="#FFFFFF"/><circle cx="76" cy="184" r="18" fill="#FFFFFF"/><circle cx="182" cy="184" r="18" fill="#FFFFFF"/><circle cx="204" cy="182" r="22" fill="#FFFFFF"/>',
        ),
    ),
    (
        "sprout",
        "sprite_sprout",
        _wrap_svg(
            "Garden Sprout",
            "#F1F8E9",
            '<path d="M128 192 L128 112" stroke="#388E3C" stroke-width="10" stroke-linecap="round"/><path d="M128 134 C94 128, 72 100, 74 74 C104 72, 126 94, 128 134 Z" fill="#66BB6A" stroke="#2E7D32" stroke-width="4"/><path d="M128 118 C162 112, 184 86, 182 60 C152 58, 130 80, 128 118 Z" fill="#81C784" stroke="#2E7D32" stroke-width="4"/>',
            '<ellipse cx="128" cy="198" rx="64" ry="18" fill="#795548"/>',
            '<path d="M90 88 Q106 98 118 118" fill="none" stroke="#C8E6C9" stroke-width="4" stroke-linecap="round"/>',
        ),
    ),
)


# ---------------------------------------------------------------------------
# 2. Lottie JSON rigs (animations/)
# ---------------------------------------------------------------------------


def _build_lottie_rig(
    name: str,
    *,
    fps: int = 30,
    out_frame: int = 60,
    primary_rgb: list[float],
    accent_rgb: list[float],
    scale_peak: float = 108.0,
    y_bob: float = 8.0,
    rotate_deg: float = 0.0,
) -> dict[str, Any]:
    mid = out_frame // 2
    return {
        "v": "5.12.1",
        "fr": fps,
        "ip": 0,
        "op": out_frame,
        "w": 256,
        "h": 256,
        "nm": name,
        "ddd": 0,
        "assets": [],
        "layers": [
            {
                "ddd": 0,
                "ind": 1,
                "ty": 4,
                "nm": f"{name}_main",
                "sr": 1,
                "ks": {
                    "o": {"a": 0, "k": 100},
                    "r": {
                        "a": 1 if rotate_deg else 0,
                        "k": (
                            [
                                {"t": 0, "s": [0]},
                                {"t": mid, "s": [rotate_deg]},
                                {"t": out_frame, "s": [0]},
                            ]
                            if rotate_deg
                            else 0
                        ),
                    },
                    "p": {
                        "a": 1,
                        "k": [
                            {"t": 0, "s": [128, 128, 0]},
                            {"t": mid, "s": [128, 128 - y_bob, 0]},
                            {"t": out_frame, "s": [128, 128, 0]},
                        ],
                    },
                    "a": {"a": 0, "k": [0, 0, 0]},
                    "s": {
                        "a": 1,
                        "k": [
                            {"t": 0, "s": [100, 100, 100]},
                            {"t": mid, "s": [scale_peak, scale_peak, 100]},
                            {"t": out_frame, "s": [100, 100, 100]},
                        ],
                    },
                },
                "shapes": [
                    {
                        "ty": "el",
                        "p": {"a": 0, "k": [0, 0]},
                        "s": {"a": 0, "k": [140, 140]},
                        "nm": "head_ellipse",
                    },
                    {
                        "ty": "fl",
                        "c": {"a": 0, "k": primary_rgb + [1.0]},
                        "o": {"a": 0, "k": 100},
                        "nm": "head_fill",
                    },
                ],
                "ip": 0,
                "op": out_frame,
                "st": 0,
                "bm": 0,
            },
            {
                "ddd": 0,
                "ind": 2,
                "ty": 4,
                "nm": f"{name}_accent",
                "sr": 1,
                "ks": {
                    "o": {
                        "a": 1,
                        "k": [
                            {"t": 0, "s": [60]},
                            {"t": mid, "s": [100]},
                            {"t": out_frame, "s": [60]},
                        ],
                    },
                    "r": {"a": 0, "k": 0},
                    "p": {"a": 0, "k": [128, 148, 0]},
                    "a": {"a": 0, "k": [0, 0, 0]},
                    "s": {
                        "a": 1,
                        "k": [
                            {"t": 0, "s": [95, 85, 100]},
                            {"t": mid, "s": [110, 118, 100]},
                            {"t": out_frame, "s": [95, 85, 100]},
                        ],
                    },
                },
                "shapes": [
                    {
                        "ty": "rc",
                        "p": {"a": 0, "k": [0, 0]},
                        "s": {"a": 0, "k": [48, 18]},
                        "r": {"a": 0, "k": 9},
                        "nm": "cue_bar",
                    },
                    {
                        "ty": "fl",
                        "c": {"a": 0, "k": accent_rgb + [1.0]},
                        "o": {"a": 0, "k": 100},
                        "nm": "cue_fill",
                    },
                ],
                "ip": 0,
                "op": out_frame,
                "st": 0,
                "bm": 0,
            },
        ],
    }


_ANIMATION_SPECS: tuple[tuple[str, str, dict[str, Any]], ...] = (
    (
        "mama_idle",
        "anim_mama_idle",
        _build_lottie_rig(
            "mama_idle",
            out_frame=90,
            primary_rgb=[1.0, 0.88, 0.70],
            accent_rgb=[0.85, 0.42, 0.25],
            scale_peak=104.0,
            y_bob=4.0,
        ),
    ),
    (
        "mama_speaking_lipsync",
        "anim_mama_speaking_lipsync",
        _build_lottie_rig(
            "mama_speaking_lipsync",
            out_frame=45,
            primary_rgb=[1.0, 0.85, 0.65],
            accent_rgb=[0.90, 0.30, 0.30],
            scale_peak=106.0,
            y_bob=5.0,
        ),
    ),
    (
        "mama_encouraging",
        "anim_mama_encouraging",
        _build_lottie_rig(
            "mama_encouraging",
            out_frame=60,
            primary_rgb=[1.0, 0.90, 0.60],
            accent_rgb=[0.26, 0.63, 0.28],
            scale_peak=112.0,
            y_bob=10.0,
        ),
    ),
    (
        "mama_soft_wrap_wave",
        "anim_mama_soft_wrap_wave",
        _build_lottie_rig(
            "mama_soft_wrap_wave",
            out_frame=90,
            primary_rgb=[0.88, 0.80, 0.96],
            accent_rgb=[0.96, 0.78, 0.30],
            scale_peak=103.0,
            y_bob=6.0,
            rotate_deg=12.0,
        ),
    ),
    (
        "trace_sparkle",
        "anim_trace_sparkle",
        _build_lottie_rig(
            "trace_sparkle",
            out_frame=48,
            primary_rgb=[1.0, 0.94, 0.52],
            accent_rgb=[0.20, 0.72, 0.95],
            scale_peak=120.0,
            y_bob=3.0,
            rotate_deg=25.0,
        ),
    ),
    (
        "cause_effect_motion",
        "anim_cause_effect_motion",
        _build_lottie_rig(
            "cause_effect_motion",
            out_frame=60,
            primary_rgb=[0.50, 0.82, 0.65],
            accent_rgb=[1.0, 0.65, 0.15],
            scale_peak=114.0,
            y_bob=14.0,
        ),
    ),
)


# ---------------------------------------------------------------------------
# 3. Gentle 16-bit PCM WAV synthesis (audio/)
# ---------------------------------------------------------------------------


def _encode_wav_normalized(
    samples: list[float],
    sample_rate: int = 16_000,
    target_rms_dbfs: float = -18.0,
) -> bytes:
    """Normalize float samples safely to <= -16.0 dBFS RMS and encode 16-bit mono WAV."""
    if not samples:
        return b""
    rms = math.sqrt(sum(s * s for s in samples) / len(samples))
    target_rms = 10.0 ** (target_rms_dbfs / 20.0)
    gain = (target_rms / rms) if rms > 1e-9 else 0.0
    max_after = max(abs(s * gain) for s in samples)
    if max_after > 0.55:
        gain *= 0.55 / max_after

    frames = bytearray()
    for s in samples:
        clamped = max(-1.0, min(1.0, s * gain))
        frames.extend(struct.pack("<h", int(clamped * 32767.0)))

    import io

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(bytes(frames))
    return buf.getvalue()


def _synth_soft_wrap_lullaby(sample_rate: int = 16_000) -> tuple[bytes, int]:
    """~4.0s soothing C-major pentatonic melody."""
    duration_sec = 4.0
    notes = (261.63, 293.66, 329.63, 392.00, 329.63, 293.66, 261.63, 196.00)
    note_sec = duration_sec / len(notes)
    samples: list[float] = []
    for idx, freq in enumerate(notes):
        n_frames = int(sample_rate * note_sec)
        for i in range(n_frames):
            t = i / sample_rate
            env = math.sin(math.pi * min(1.0, t / note_sec)) ** 1.3
            val = (
                0.75 * math.sin(2.0 * math.pi * freq * t)
                + 0.25 * math.sin(2.0 * math.pi * (freq * 2.0) * t)
            )
            samples.append(env * val)
    return _encode_wav_normalized(samples, sample_rate, target_rms_dbfs=-19.0), int(duration_sec * 1000)


def _synth_completion_stamp_chime(sample_rate: int = 16_000) -> tuple[bytes, int]:
    """~1.5s warm rising triad chime."""
    duration_sec = 1.5
    chord_freqs = (523.25, 659.25, 783.99)
    n_frames = int(sample_rate * duration_sec)
    samples: list[float] = []
    for i in range(n_frames):
        t = i / sample_rate
        val = 0.0
        for onset_idx, freq in enumerate(chord_freqs):
            local_t = t - onset_idx * 0.14
            if local_t >= 0.0:
                env = math.exp(-3.2 * local_t) * min(1.0, local_t / 0.02)
                val += env * math.sin(2.0 * math.pi * freq * local_t)
        samples.append(val / len(chord_freqs))
    return _encode_wav_normalized(samples, sample_rate, target_rms_dbfs=-17.5), int(duration_sec * 1000)


def _synth_rhythm_pulse_bed(sample_rate: int = 16_000) -> tuple[bytes, int]:
    """~3.0s gentle tabla/marimba-inspired low pulse loop."""
    duration_sec = 3.0
    beats = (
        (0.0, 146.83),
        (0.5, 220.00),
        (1.0, 196.00),
        (1.5, 146.83),
        (2.0, 261.63),
        (2.5, 220.00),
    )
    n_frames = int(sample_rate * duration_sec)
    samples = [0.0] * n_frames
    for beat_start, freq in beats:
        start_i = int(beat_start * sample_rate)
        pulse_len = int(0.42 * sample_rate)
        for j in range(pulse_len):
            idx = start_i + j
            if idx >= n_frames:
                break
            t = j / sample_rate
            pitch = freq * (1.0 + 0.15 * math.exp(-25.0 * t))
            env = math.exp(-7.5 * t) * min(1.0, t / 0.01)
            samples[idx] += env * math.sin(2.0 * math.pi * pitch * t)
    return _encode_wav_normalized(samples, sample_rate, target_rms_dbfs=-19.0), int(duration_sec * 1000)


# ---------------------------------------------------------------------------
# Public local bundle generator
# ---------------------------------------------------------------------------


def generate_local_media_bundle(output_dir: Path) -> list[AssetRef]:
    """Generate layered SVGs, Lottie rigs, and gentle WAV audio locally (zero API keys)."""
    output_dir.mkdir(parents=True, exist_ok=True)
    refs: list[AssetRef] = []

    for slug, asset_id, svg_text in _SPRITE_SPECS:
        refs.append(
            _write_asset(
                output_dir,
                f"sprites/{slug}.svg",
                svg_text.encode("utf-8"),
                asset_id=asset_id,
                asset_kind=AssetKind.LAYERED_SVG,
                mime_type="image/svg+xml",
                resolution="256x256",
            )
        )

    for slug, asset_id, rig in _ANIMATION_SPECS:
        payload = (json.dumps(rig, separators=(",", ":")) + "\n").encode("utf-8")
        duration_ms = int(round((rig["op"] - rig["ip"]) / rig["fr"] * 1000))
        refs.append(
            _write_asset(
                output_dir,
                f"animations/{slug}.lottie.json",
                payload,
                asset_id=asset_id,
                asset_kind=AssetKind.LOTTIE_ANIM,
                mime_type="application/json",
                duration_ms=duration_ms,
                resolution=f"{rig['w']}x{rig['h']}",
            )
        )

    lullaby_bytes, lullaby_ms = _synth_soft_wrap_lullaby()
    refs.append(
        _write_asset(
            output_dir,
            "audio/soft_wrap_lullaby.wav",
            lullaby_bytes,
            asset_id="music_soft_wrap_lullaby",
            asset_kind=AssetKind.MUSIC_TRACK,
            mime_type="audio/wav",
            duration_ms=lullaby_ms,
            loudness_lufs=-16.0,
        )
    )

    chime_bytes, chime_ms = _synth_completion_stamp_chime()
    refs.append(
        _write_asset(
            output_dir,
            "audio/completion_stamp_chime.wav",
            chime_bytes,
            asset_id="sfx_completion_stamp_chime",
            asset_kind=AssetKind.SFX,
            mime_type="audio/wav",
            duration_ms=chime_ms,
            loudness_lufs=-16.0,
        )
    )

    rhythm_bytes, rhythm_ms = _synth_rhythm_pulse_bed()
    refs.append(
        _write_asset(
            output_dir,
            "audio/rhythm_pulse_bed.wav",
            rhythm_bytes,
            asset_id="music_rhythm_pulse_bed",
            asset_kind=AssetKind.MUSIC_TRACK,
            mime_type="audio/wav",
            duration_ms=rhythm_ms,
            loudness_lufs=-16.0,
        )
    )

    return refs


# ---------------------------------------------------------------------------
# Opt-in Cloud Studio adapters (never invoked during build or tests)
# ---------------------------------------------------------------------------

_ALLOWED_MUSIC_MODELS = frozenset({"lyria-4", "lyria-3-clip-preview"})


def _get_v1beta_client(api_key: str | None = None) -> Any:
    """Create a google-genai Client pinned to v1beta (uses ADC or env key)."""
    from google import genai

    kwargs: dict[str, Any] = {"http_options": {"api_version": "v1beta"}}
    if api_key:
        kwargs["api_key"] = api_key
    return genai.Client(**kwargs)


def generate_sprite_cloud(
    prompt: str,
    *,
    svg_layering: bool = True,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Generate a layered SVG/sprite asset via gemini-nano-banana-3 (v1beta, store=False)."""
    client = _get_v1beta_client(api_key)
    response = client.models.generate_content(
        model="gemini-nano-banana-3",
        contents=prompt,
        config={
            "store": False,
            "system_instruction": (
                "Return clean child-safe layered SVG with <g id='layer-...'> groups."
                if svg_layering
                else "Return clean child-safe flat vector sprite."
            ),
        },
    )
    return {"model": "gemini-nano-banana-3", "store": False, "svg_layering": svg_layering, "response": response}


def generate_micro_video_cloud(
    prompt: str,
    *,
    duration_sec: int = 6,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Generate a 3s-15s non-autoplay micro-video clip via gemini-omni-1.2-flash."""
    if not (3 <= duration_sec <= 15):
        raise ValueError(f"Micro-video duration_sec must be in [3, 15], got {duration_sec}")
    client = _get_v1beta_client(api_key)
    response = client.models.generate_content(
        model="gemini-omni-1.2-flash",
        contents=prompt,
        config={"store": False, "video_duration_sec": duration_sec},
    )
    return {"model": "gemini-omni-1.2-flash", "store": False, "duration_sec": duration_sec, "autoplay": False, "response": response}


def generate_tts_cloud(
    text: str,
    *,
    language: LanguageTag = LanguageTag.EN_IN,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Synthesize warm Mama narration across all 9 LanguageTags via gemini-3.8-flash-tts."""
    client = _get_v1beta_client(api_key)
    response = client.models.generate_content(
        model="gemini-3.8-flash-tts",
        contents=text,
        config={"store": False, "response_modalities": ["AUDIO"], "language_code": language.value},
    )
    return {"model": "gemini-3.8-flash-tts", "store": False, "language": language.value, "response": response}


def generate_music_cloud(
    prompt: str,
    *,
    model: str = "lyria-4",
    duration_sec: int = 30,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Generate instrumental background music refs via lyria-4 or lyria-3-clip-preview."""
    if model == "lyria-realtime-exp" or model not in _ALLOWED_MUSIC_MODELS:
        raise ValueError(
            f"Unsupported music model {model!r}; allowed: {sorted(_ALLOWED_MUSIC_MODELS)} "
            "(lyria-realtime-exp is strictly prohibited)"
        )
    client = _get_v1beta_client(api_key)
    response = client.models.generate_content(
        model=model,
        contents=f"Instrumental gentle lullaby music only (no vocals): {prompt}",
        config={"store": False, "duration_sec": duration_sec},
    )
    return {"model": model, "store": False, "instrumental_only": True, "response": response}
