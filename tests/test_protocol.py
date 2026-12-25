import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from mediarelay.contracts import Policy, Telemetry
from mediarelay.server import app as server
from mediarelay.server import migrate

pytestmark = pytest.mark.skipif(
    not os.environ.get("MEDIARELAY_TEST_DB"),
    reason="dedicated test PostgreSQL required",
)


def test_pairing_commands_conflicts_and_revocation(monkeypatch):
    monkeypatch.setenv("MEDIARELAY_DATABASE_URL", os.environ["MEDIARELAY_TEST_DB"])
    monkeypatch.setenv("MEDIARELAY_REGISTRATION", "open")
    migrate()
    with TestClient(server) as client:
        assert client.get("/readyz").status_code == 200

        def register():
            account = {
                "email": f"{uuid4().hex}@example.test",
                "password": "test-password-123",
            }
            response = client.post("/api/v1/register", json=account)
            assert response.status_code == 201
            return {"Authorization": "Bearer " + response.json()["token"]}

        owner, other = register(), register()
        identifier = uuid4().hex
        proof = uuid4().hex
        device = {"Authorization": "Bearer " + proof}
        pair_request = {"device_id": identifier, "name": "Camera", "proof": proof}
        code = client.post("/api/v1/pair", json=pair_request).json()["code"]
        assert (
            client.post(
                "/api/v1/pair/approve", json={"code": code}, headers=owner
            ).status_code
            == 200
        )
        assert client.post("/api/v1/pair", json=pair_request).json()["paired"]
        assert client.get("/api/v1/devices", headers=other).json() == []
        report = Telemetry(
            version="test",
            revision=0,
            policy=Policy(),
            queue=0,
            cameras=0,
            free_bytes=100,
        )
        with client.websocket_connect("/api/v1/device/events", headers=device) as ws:
            ws.send_json(report.model_dump())
            first = ws.receive_json()
            assert first["revision"] == 1
            url = f"/api/v1/devices/{identifier}"
            update = {"revision": 1, "policy": Policy(poll_seconds=40).model_dump()}
            assert (
                client.put(url + "/desired", json=update, headers=other).status_code
                == 409
            )
            assert (
                client.put(url + "/desired", json=update, headers=owner).json()[
                    "revision"
                ]
                == 2
            )
            order = {"action": "camera.scan", "id": str(uuid4())}
            assert (
                client.post(url + "/commands", json=order, headers=owner).status_code
                == 200
            )
            report.revision = 1
            report.local_changes = True
            ws.send_json(report.model_dump())
            state = ws.receive_json()
            assert state["conflict"]
            assert state["commands"][0]["id"] == order["id"]
            ws.send_json({"completed": order["id"]})
            ws.send_json(report.model_dump())
            assert ws.receive_json()["commands"] == []
        assert client.delete(url, headers=owner).status_code == 200
        assert (
            client.post(
                "/api/v1/device/heartbeat", json=report.model_dump(), headers=device
            ).status_code
            == 401
        )


def test_account_keeps_multiple_devices_and_offline_settings(monkeypatch):
    monkeypatch.setenv("MEDIARELAY_DATABASE_URL", os.environ["MEDIARELAY_TEST_DB"])
    monkeypatch.setenv("MEDIARELAY_REGISTRATION", "open")
    migrate()
    with TestClient(server) as client:
        person = {
            "email": f"{uuid4().hex}@example.test",
            "password": "test-password-123",
        }
        account = client.post("/api/v1/register", json=person).json()["token"]
        login = {"Authorization": f"Bearer {account}"}
        devices = []
        for name in ("Studio", "Travel"):
            identifier, proof = uuid4().hex, uuid4().hex
            code = client.post(
                "/api/v1/pair",
                json={"device_id": identifier, "name": name, "proof": proof},
            ).json()["code"]
            assert (
                client.post(
                    "/api/v1/pair/approve", json={"code": code}, headers=login
                ).status_code
                == 200
            )
            assert (
                client.post(
                    "/api/v1/pair/approve", json={"code": code}, headers=login
                ).status_code
                == 404
            )
            devices.append((identifier, proof))
        client.delete("/api/v1/session", headers=login)
        refreshed = client.post("/api/v1/login", json=person).json()["token"]
        login = {"Authorization": f"Bearer {refreshed}"}
        assert len(client.get("/api/v1/devices", headers=login).json()) == 2
        first = devices[0]
        staged = client.put(
            f"/api/v1/devices/{first[0]}/desired",
            headers=login,
            json={
                "revision": 0,
                "policy": {
                    "edge": {"hotspot_mode": "always", "storage_quota_mib": 512}
                },
            },
        )
        assert staged.json()["revision"] == 1
        rows = client.get("/api/v1/devices", headers=login).json()
        assert all(not row["online"] for row in rows)
        assert rows[0]["desired"]["edge"]["hotspot_mode"] == "always"
        assert rows[1]["desired"] is None
        payload = Telemetry(
            version="legacy",
            revision=0,
            policy=Policy(),
            queue=0,
            cameras=0,
            free_bytes=100,
        ).model_dump(exclude_none=True)
        device_auth = {"Authorization": "Bearer " + first[1]}
        legacy = client.post(
            "/api/v1/device/heartbeat", headers=device_auth, json=payload
        ).json()
        assert "edge" not in legacy["policy"]
        payload["settings"] = {"hotspot_mode": "no_internet"}
        payload["hardware"] = {
            "model": "Raspberry Pi 4 Model B",
            "peripherals": [{"kind": "camera", "name": "Nikon D3000"}],
        }
        payload["activity"] = {
            "transferring": 1,
            "waiting": 2,
            "paused": 0,
            "failed": 0,
            "completed": 7,
            "storage_total": 200,
        }
        reply = client.post(
            "/api/v1/device/heartbeat", headers=device_auth, json=payload
        ).json()
        assert reply["policy"]["edge"]["hotspot_mode"] == "always"
        payload["revision"] = reply["revision"]
        payload["settings"] = reply["policy"]["edge"]
        assert (
            client.post(
                "/api/v1/device/heartbeat", headers=device_auth, json=payload
            ).status_code
            == 200
        )
        row = client.get("/api/v1/devices", headers=login).json()[0]
        assert row["online"] and row["reported"]["activity"]["transferring"] == 1
        assert row["reported"]["revision"] == row["revision"]
        assert row["reported"]["hardware"] == payload["hardware"]


def test_remote_private_changes_apply_only_to_their_device(monkeypatch):
    import psycopg
    from cryptography.fernet import Fernet

    monkeypatch.setenv("MEDIARELAY_DATABASE_URL", os.environ["MEDIARELAY_TEST_DB"])
    monkeypatch.setenv("MEDIARELAY_REGISTRATION", "open")
    monkeypatch.setenv("MEDIARELAY_CONTROL_KEY", Fernet.generate_key().decode())
    migrate()
    with TestClient(server) as client:

        def account():
            token = client.post(
                "/api/v1/register",
                json={
                    "email": f"{uuid4().hex}@example.test",
                    "password": "test-password-123",
                },
            ).json()["token"]
            return {"Authorization": f"Bearer {token}"}

        owner, other = account(), account()
        device_id, proof = uuid4().hex, uuid4().hex
        code = client.post(
            "/api/v1/pair",
            json={
                "device_id": device_id,
                "name": "Travel",
                "proof": proof,
            },
        ).json()["code"]
        assert (
            client.post(
                "/api/v1/pair/approve", json={"code": code}, headers=owner
            ).status_code
            == 200
        )
        route = f"/api/v1/devices/{device_id}/management"
        change = {
            "operation": "network.join",
            "values": {"ssid": "Holiday", "password": "synthetic-password"},
        }
        assert client.post(route, json=change, headers=other).status_code == 404
        assert client.get(route, headers=other).status_code == 404
        queued = client.post(route, json=change, headers=owner)
        assert queued.status_code == 202
        command_id = queued.json()["id"]
        with psycopg.connect(os.environ["MEDIARELAY_TEST_DB"]) as db:
            stored = db.execute(
                "SELECT payload FROM device_changes WHERE id=%s", (command_id,)
            ).fetchone()
            assert "synthetic-password" not in stored[0]
        assert "synthetic-password" not in client.get(route, headers=owner).text
        device = {"Authorization": f"Bearer {proof}"}
        expected = {
            "snapshot": {"network": {"active_ssid": "Home", "password": "ignore-this"}}
        }
        first = client.post("/api/v1/device/management", json=expected, headers=device)
        assert first.json()["change"]["values"] == change["values"]
        expected["receipt"] = {"id": command_id, "outcome": "sent"}
        assert (
            client.post(
                "/api/v1/device/management", json=expected, headers=device
            ).json()["change"]
            is None
        )
        visible = client.get(route, headers=owner).json()
        assert visible["changes"][0]["outcome"] == "sent"
        assert not visible["snapshot"]["network"]["password"]
        with psycopg.connect(os.environ["MEDIARELAY_TEST_DB"]) as db:
            assert (
                db.execute(
                    "SELECT payload FROM device_changes WHERE id=%s", (command_id,)
                ).fetchone()[0]
                is None
            )
