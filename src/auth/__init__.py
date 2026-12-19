"""Auth package exports for Two-Plane IAM, TOTP, parent and builder routers."""

from src.auth.builder_router import router as builder_router
from src.auth.dependencies import (
    BuilderPrincipal,
    ParentPrincipal,
    assert_family_access,
    create_test_parent_token,
    get_builder_principal,
    get_parent_principal,
    require_totp_elevated,
    set_server_time_header,
)
from src.auth.router import router as parent_router
from src.auth.totp import (
    build_otpauth_uri,
    generate_backup_codes,
    generate_base32_secret,
    generate_totp_code,
    hash_backup_code,
    mask_email,
    verify_backup_code,
    verify_totp_code,
)

__all__ = [
    "BuilderPrincipal",
    "ParentPrincipal",
    "assert_family_access",
    "build_otpauth_uri",
    "builder_router",
    "create_test_parent_token",
    "generate_backup_codes",
    "generate_base32_secret",
    "generate_totp_code",
    "get_builder_principal",
    "get_parent_principal",
    "hash_backup_code",
    "mask_email",
    "parent_router",
    "require_totp_elevated",
    "set_server_time_header",
    "verify_backup_code",
    "verify_totp_code",
]
