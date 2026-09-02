import asyncio
import hashlib
import time
from collections import deque


class LoginRateLimiter:
    """Small in-process limiter for a single backend instance."""

    def __init__(self, attempts: int, window_seconds: int) -> None:
        self.attempts = attempts
        self.window_seconds = window_seconds
        self._attempts: dict[str, deque[float]] = {}
        self._lock = asyncio.Lock()

    @staticmethod
    def key(client_ip: str, username: str) -> str:
        value = f"{client_ip}\0{username.lower()}".encode()
        return hashlib.sha256(value).hexdigest()

    async def register(self, key: str) -> int | None:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        async with self._lock:
            attempts = self._attempts.setdefault(key, deque())
            while attempts and attempts[0] <= cutoff:
                attempts.popleft()
            if len(attempts) >= self.attempts:
                return max(1, int(self.window_seconds - (now - attempts[0])))
            attempts.append(now)
            return None

    async def clear(self, key: str) -> None:
        async with self._lock:
            self._attempts.pop(key, None)
