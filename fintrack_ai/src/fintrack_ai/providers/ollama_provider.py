"""Local model through Ollama. Free, and the receipt data never leaves the machine."""

import json

import httpx

from fintrack_ai.providers.base import ProviderError, RawAnswer
from fintrack_ai.providers.prompt import SYSTEM_PROMPT, build_schema, build_user_prompt, parse_answers
from fintrack_ai.schemas import ReceiptItem

# The first call can be slow while Ollama loads the model into memory.
TIMEOUT_SECONDS = 120.0


class OllamaProvider:
    def __init__(self, base_url: str, model: str, client: httpx.AsyncClient | None = None) -> None:
        self.model = model
        self._base_url = base_url.rstrip("/")
        self._client = client or httpx.AsyncClient(timeout=TIMEOUT_SECONDS)

    async def classify(
        self, merchant: str, items: list[ReceiptItem], categories: list[str]
    ) -> list[RawAnswer]:
        payload = {
            "model": self.model,
            "stream": False,
            # A JSON schema makes Ollama produce only text that fits it, enum included.
            "format": build_schema(categories),
            "options": {"temperature": 0},
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": build_user_prompt(merchant, items, categories)},
            ],
        }
        try:
            response = await self._client.post(f"{self._base_url}/api/chat", json=payload)
            response.raise_for_status()
            content = response.json()["message"]["content"]
            return parse_answers(json.loads(content))
        except Exception as error:
            raise ProviderError(f"{type(error).__name__}: {error}") from error
