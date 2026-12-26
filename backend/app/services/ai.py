"""Optional access to Claude. The app is complete without it.

One request per call, no retries, counted against a daily limit. Answers must fit a schema
and are still untrusted: callers check every fact before using one.
"""

import logging
import sqlite3
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as WaitTimeout
from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ValidationError

from app.config import get_settings
from app.models.schemas import ModelUsage
from app.repositories.database import Database
from app.services.providers.remote import RemoteLimits, ServiceFailure, spend_request

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 12.0
MAX_TOKENS = 4000
MAX_AT_ONCE = 2
# The SDK's timeout is for each network step. This pool puts a limit on the whole answer.
_pool = ThreadPoolExecutor(max_workers=MAX_AT_ONCE, thread_name_prefix="ai")


class AiUnavailable(Exception):
    """No usable answer. `code` is safe to show; the details are only logged."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class AiClient:
    def __init__(
        self,
        client: Any,
        database: Database,
        model: str,
        daily_limit: int,
        *,
        clock: Callable[[], float] = time.time,
        seconds: float = TIMEOUT_SECONDS + 1,
    ) -> None:
        self.seconds = seconds
        self.client = client
        self.database = database
        self.model = model
        self.clock = clock
        self.limits = RemoteLimits(requests_per_month=31 * 500, requests_per_day=daily_limit)
        self._slots = threading.BoundedSemaphore(MAX_AT_ONCE)

    def ask[T: BaseModel](
        self, instructions: str, facts: str, answer: type[T]
    ) -> tuple[T, ModelUsage]:
        import anthropic

        if not self._slots.acquire(timeout=1):
            raise AiUnavailable("busy")
        try:
            spend_request(
                self.database, "anthropic", self.limits, "AI service", self.clock()
            )
            waiting = _pool.submit(
                self.client.messages.parse,
                model=self.model,
                max_tokens=MAX_TOKENS,
                system=instructions,
                messages=[{"role": "user", "content": facts}],
                output_config={"effort": "low"},
                output_format=answer,
            )
            try:
                reply = waiting.result(timeout=self.seconds)
            except WaitTimeout:
                waiting.cancel()
                raise AiUnavailable("timeout") from None
        except AiUnavailable:
            raise
        except ServiceFailure as failure:
            raise AiUnavailable(failure.code) from failure
        except sqlite3.Error as error:
            raise AiUnavailable("storage") from error  # can't count it, so don't send it
        except anthropic.APITimeoutError as error:
            raise AiUnavailable("timeout") from error
        except (anthropic.AuthenticationError, anthropic.PermissionDeniedError) as error:
            raise self._unavailable("auth", error) from error
        except anthropic.RateLimitError as error:
            raise AiUnavailable("rate_limited") from error
        except (ValidationError, ValueError) as error:
            raise self._unavailable("bad_response", error) from error
        except Exception as error:  # nothing the AI service does may break a search
            raise self._unavailable("ai_error", error) from error
        finally:
            self._slots.release()
        if reply.stop_reason != "end_turn" or reply.parsed_output is None:
            logger.warning("AI answer not usable: %s", reply.stop_reason)
            raise AiUnavailable("bad_response")
        return reply.parsed_output, ModelUsage(
            model=reply.model,
            input_tokens=reply.usage.input_tokens,
            output_tokens=reply.usage.output_tokens,
        )

    @staticmethod
    def _unavailable(code: str, error: Exception) -> AiUnavailable:
        # The type only: messages can repeat what was sent.
        logger.warning("AI request failed: %s", type(error).__name__)
        return AiUnavailable(code)


@lru_cache
def _client(key: str, model: str, daily_limit: int, database_path: Path) -> AiClient | None:
    try:
        import anthropic
    except ImportError:
        logger.warning("LLM_PROVIDER=anthropic needs requirements-ai.txt. AI features are off.")
        return None
    client = anthropic.Anthropic(api_key=key or None, timeout=TIMEOUT_SECONDS, max_retries=0)
    return AiClient(client, Database(database_path), model, daily_limit)


def get_ai() -> AiClient | None:
    settings = get_settings()
    if settings.llm_provider == "none":
        return None
    return _client(
        settings.anthropic_api_key.get_secret_value(),
        settings.llm_model,
        settings.llm_daily_limit,
        settings.database_path,
    )
