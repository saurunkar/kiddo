"""Upload catalog/evergreen_v1/** to gs://{bucket}/evergreen/ with sha256 metadata."""

from __future__ import annotations

import argparse
import hashlib
import mimetypes
import os
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent

_CONTENT_TYPES: dict[str, str] = {
    ".svg": "image/svg+xml",
    ".json": "application/json",
    ".wav": "audio/wav",
    ".gz": "application/gzip",
    ".png": "image/png",
    ".webp": "image/webp",
    ".mp4": "video/mp4",
}


def _guess_content_type(path: Path) -> str:
    if path.suffix.lower() in _CONTENT_TYPES:
        return _CONTENT_TYPES[path.suffix.lower()]
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def sync_evergreen(
    *,
    bucket_name: str,
    catalog_dir: Path,
    prefix: str = "evergreen",
    dry_run: bool = False,
) -> list[dict[str, str]]:
    if not catalog_dir.is_dir():
        raise FileNotFoundError(f"Catalog directory does not exist: {catalog_dir}")

    files = sorted(
        p for p in catalog_dir.rglob("*") if p.is_file() and not p.name.endswith(".tmp")
    )
    plan: list[dict[str, str]] = []
    for path in files:
        rel = path.relative_to(catalog_dir).as_posix()
        object_name = f"{prefix.strip('/')}/{rel}" if prefix.strip("/") else rel
        plan.append(
            {
                "local_path": str(path),
                "object_name": object_name,
                "content_type": _guess_content_type(path),
                "sha256": _sha256_file(path),
                "byte_size": str(path.stat().st_size),
            }
        )

    if dry_run:
        for item in plan:
            print(
                f"[DRY-RUN] gs://{bucket_name}/{item['object_name']} "
                f"({item['content_type']}, {item['byte_size']}B, sha256={item['sha256'][:12]}...)"
            )
        print(f"[DRY-RUN] Total objects: {len(plan)}")
        return plan

    from google.cloud import storage

    client = storage.Client()
    bucket = client.bucket(bucket_name)
    for item in plan:
        blob = bucket.blob(item["object_name"])
        blob.metadata = {"sha256": item["sha256"], "source": "evergreen_v1"}
        blob.upload_from_filename(item["local_path"], content_type=item["content_type"])
        print(
            f"[UPLOADED] gs://{bucket_name}/{item['object_name']} "
            f"({item['content_type']}, sha256={item['sha256'][:12]}...)"
        )
    print(f"Uploaded {len(plan)} evergreen objects to gs://{bucket_name}/{prefix.strip('/')}/")
    return plan


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Sync evergreen catalog bundle to GCS.")
    parser.add_argument(
        "--bucket",
        default=os.getenv("MAMA_ASSETS_BUCKET", ""),
        help="Target GCS bucket name (or set MAMA_ASSETS_BUCKET).",
    )
    parser.add_argument(
        "--catalog-dir",
        type=Path,
        default=PROJECT_ROOT / "catalog" / "evergreen_v1",
        help="Local evergreen catalog directory.",
    )
    parser.add_argument(
        "--prefix",
        default="evergreen",
        help="GCS object key prefix.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print upload plan without calling GCS.",
    )
    args = parser.parse_args(argv)
    if not args.bucket:
        print("Error: --bucket (or MAMA_ASSETS_BUCKET) is required.", file=sys.stderr)
        return 2
    sync_evergreen(
        bucket_name=args.bucket,
        catalog_dir=args.catalog_dir,
        prefix=args.prefix,
        dry_run=args.dry_run,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
