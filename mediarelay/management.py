import os
from typing import Literal
from uuid import UUID

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException
from pydantic import Field

from .contracts import Contract

Operation = Literal[
    "config.update",
    "network.join",
    "network.select",
    "network.scan",
    "network.policy",
    "hotspot.update",
    "job.action",
]


class Change(Contract):
    operation: Operation
    values: dict = Field(default_factory=dict, max_length=24)


class Receipt(Contract):
    id: UUID
    outcome: Literal["applied", "sent", "rejected", "conflict", "unavailable"]


class Report(Contract):
    snapshot: dict = Field(max_length=8)
    receipt: Receipt | None = None


def cipher():
    key = os.environ.get("MEDIARELAY_CONTROL_KEY")
    if not key:
        raise HTTPException(503, "La gestión remota aún no está habilitada.")
    try:
        return Fernet(key.encode())
    except ValueError as exc:
        raise HTTPException(503, "La clave de gestión remota no es válida.") from exc


def protect(change):
    return cipher().encrypt(change.model_dump_json().encode()).decode()


def unprotect(payload):
    try:
        return Change.model_validate_json(cipher().decrypt(payload.encode()))
    except (ValueError, InvalidToken) as exc:
        raise HTTPException(503, "No se pudo leer el cambio pendiente.") from exc


def redact(value):
    if isinstance(value, dict):
        return {
            key: ""
            if key.lower() in {"secret", "password", "token", "proof", "invite"}
            else redact(item)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [redact(item) for item in value]
    return value
