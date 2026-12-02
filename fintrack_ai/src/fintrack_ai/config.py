"""Settings come from environment variables, never from files in the repository."""

import os
from dataclasses import dataclass
from functools import lru_cache


@dataclass(frozen=True)
class Settings:
    internal_token: str
    anthropic_api_key: str
    model: str
    provider: str = "anthropic"
    ollama_url: str = "http://localhost:11434"


@lru_cache
def get_settings() -> Settings:
    token = os.environ.get("FINTRACK_AI_TOKEN", "")
    if not token:
        raise RuntimeError("FINTRACK_AI_TOKEN is not set")

    provider = os.environ.get("FINTRACK_AI_PROVIDER", "ollama").lower()
    if provider == "ollama":
        model = os.environ.get("OLLAMA_MODEL", "qwen2.5:7b")
    elif provider == "anthropic":
        model = os.environ.get("ANTHROPIC_MODEL", "claude-haiku-4-5")
    else:
        raise RuntimeError(f"FINTRACK_AI_PROVIDER must be ollama or anthropic, not {provider}")

    return Settings(
        internal_token=token,
        anthropic_api_key=os.environ.get("ANTHROPIC_API_KEY", ""),
        model=model,
        provider=provider,
        ollama_url=os.environ.get("OLLAMA_URL", "http://localhost:11434"),
    )
