import json
from decimal import Decimal

import httpx
import pytest

from fintrack_ai.providers.base import ProviderError
from fintrack_ai.providers.ollama_provider import OllamaProvider
from fintrack_ai.schemas import ReceiptItem

ITEMS = [ReceiptItem(position=0, raw_name="HUEVOS L 12", line_total=Decimal("3.49"))]
CATEGORIES = ["Huevos", "Otros"]


def provider(handler) -> OllamaProvider:
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return OllamaProvider("http://ollama.test", "qwen-test", client=client)


async def test_it_sends_the_schema_and_reads_the_json_answer():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content)
        answer = {"items": [{"position": 0, "category": "Huevos", "confidence": 0.9}]}
        return httpx.Response(200, json={"message": {"content": json.dumps(answer)}})

    answers = await provider(handler).classify("Mercadona", ITEMS, CATEGORIES)

    assert seen["url"] == "http://ollama.test/api/chat"
    assert seen["body"]["model"] == "qwen-test"
    assert seen["body"]["stream"] is False
    category = seen["body"]["format"]["properties"]["items"]["items"]["properties"]["category"]
    assert category["enum"] == CATEGORIES
    assert [(a.position, a.category, a.confidence) for a in answers] == [(0, "Huevos", 0.9)]


async def test_a_server_error_becomes_a_provider_error():
    with pytest.raises(ProviderError):
        await provider(lambda request: httpx.Response(500)).classify("Shop", ITEMS, CATEGORIES)


async def test_text_that_is_not_json_becomes_a_provider_error():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"message": {"content": "not json"}})

    with pytest.raises(ProviderError):
        await provider(handler).classify("Shop", ITEMS, CATEGORIES)


async def test_a_missing_ollama_becomes_a_provider_error():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused")

    with pytest.raises(ProviderError):
        await provider(handler).classify("Shop", ITEMS, CATEGORIES)
