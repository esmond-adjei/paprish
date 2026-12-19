import asyncio
import hmac
import os
import signal
import sys

from starlette.types import ASGIApp, Receive, Scope, Send

HEADER = b"x-paprish-token"


class TokenCheck:
    """Refuses requests that lack the desktop app's per-launch token."""

    def __init__(self, app: ASGIApp, token: str) -> None:
        self.app = app
        self.token = token.encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket") or scope.get("method") == "OPTIONS":
            await self.app(scope, receive, send)
            return
        given = dict(scope["headers"]).get(HEADER, b"")
        if hmac.compare_digest(given, self.token):
            await self.app(scope, receive, send)
            return
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        await send({"type": "http.response.start", "status": 401, "headers": [(b"content-type", b"application/json")]})
        await send({"type": "http.response.body", "body": b'{"detail":"Missing or wrong token"}'})


def alive(pid: int) -> bool:
    if sys.platform == "win32":
        import ctypes

        kernel = ctypes.windll.kernel32
        handle = kernel.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
        if not handle:
            return False
        try:
            return bool(kernel.WaitForSingleObject(handle, 0) == 0x102)  # WAIT_TIMEOUT: still running
        finally:
            kernel.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


async def exit_with_parent(every: float = 1.0) -> None:
    """Shuts the server down once the desktop app in PAPRISH_PARENT_PID is gone, even if it was killed."""
    pid = int(os.environ.get("PAPRISH_PARENT_PID") or 0)
    if not pid:
        return
    while True:
        await asyncio.sleep(every)
        if not alive(pid):
            break
    signal.raise_signal(signal.SIGTERM)


async def shutdown() -> None:
    """Stops the server as SIGTERM would; the desktop app's graceful quit on Windows, which has no SIGTERM."""
    signal.raise_signal(signal.SIGTERM)
