from contextlib import asynccontextmanager
from functools import lru_cache
import logging

from fastapi import Depends, FastAPI, HTTPException

from fintrack_ai.categorizer import build_response
from fintrack_ai.config import Settings, get_settings
from fintrack_ai.providers.anthropic_provider import AnthropicProvider
from fintrack_ai.providers.base import LlmProvider, ProviderError
from fintrack_ai.providers.ollama_provider import OllamaProvider
from fintrack_ai.schemas import CategorizationRequest, CategorizationResponse
from fintrack_ai.security import verify_token

logger = logging.getLogger("fintrack_ai")

@asynccontextmanager
async def lifespan(_: FastAPI):
    # Stop at startup, not at the first request, when a secret is missing.
    settings = get_settings()
    if settings.provider == "anthropic" and not settings.anthropic_api_key:
        raise RuntimeError("ANTHROPIC_API_KEY is not set. Put it in .env and load it.")
    yield


app = FastAPI(title="fintrack-ai", lifespan=lifespan)


@lru_cache
def get_provider() -> LlmProvider:
    settings: Settings = get_settings()
    if settings.provider == "anthropic":
        return AnthropicProvider(api_key=settings.anthropic_api_key, model=settings.model)
    return OllamaProvider(base_url=settings.ollama_url, model=settings.model)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "UP"}


@app.post(
    "/categorize",
    response_model=CategorizationResponse,
    response_model_by_alias=True,
    dependencies=[Depends(verify_token)],
)
async def categorize(
    request: CategorizationRequest, provider: LlmProvider = Depends(get_provider)
) -> CategorizationResponse:
    try:
        answers = await provider.classify(request.merchant, request.items, request.item_categories)
    except ProviderError as error:
        # The log keeps the cause. The response does not: it could hold receipt data.
        logger.error("Model provider failed: %s", error, exc_info=True)
        raise HTTPException(status_code=502, detail="Model provider failed") from error
    return build_response(request, answers, provider.model)
