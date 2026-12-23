"""Minimal typed Python client for the Lupin API."""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, Callable, Mapping


@dataclass(frozen=True)
class LupinApiError(Exception):
    status: int
    code: str
    message: str


Transport = Callable[[str, str, Mapping[str, str], bytes | None], tuple[int, Any]]


def _urllib_transport(
    method: str, url: str, headers: Mapping[str, str], body: bytes | None
) -> tuple[int, Any]:
    request = urllib.request.Request(url, data=body, headers=dict(headers), method=method)
    try:
        with urllib.request.urlopen(request) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8"))


class LupinClient:
    def __init__(
        self,
        base_url: str,
        token: str | None = None,
        transport: Transport | None = None,
        timeout: float = 30.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.transport = transport or _urllib_transport
        self.timeout = timeout

    def _request(self, method: str, path: str, body: Any | None = None) -> Any:
        headers: dict[str, str] = {"accept": "application/json"}
        if self.token is not None:
            headers["authorization"] = f"Bearer {self.token}"
        data = None
        if body is not None:
            headers["content-type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        status, payload = self.transport(method, f"{self.base_url}{path}", headers, data)
        if not 200 <= int(status) < 300:
            error = payload.get("error", {}) if isinstance(payload, dict) else {}
            raise LupinApiError(
                int(status),
                str(error.get("code", "UNKNOWN")),
                str(error.get("message", f"Lupin returned {status}")),
            )
        return payload

    def list_runs(self, limit: int = 50) -> list[dict[str, Any]]:
        query = urllib.parse.urlencode({"limit": limit})
        payload = self._request("GET", f"/api/v1/runs?{query}")
        return list(payload.get("runs", []))

    def get_run(self, run_id: str) -> dict[str, Any]:
        return self._request("GET", f"/api/v1/runs/{urllib.parse.quote(run_id, safe='')}")

    def ask(self, question: str) -> dict[str, Any]:
        return self._request("POST", "/api/v1/copilot/ask", {"question": question})
