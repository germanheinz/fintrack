"""Anthropic implementation. The model must answer through a tool, so the output is structured."""

import anthropic

from fintrack_ai.providers.base import ProviderError, RawAnswer
from fintrack_ai.providers.prompt import SYSTEM_PROMPT, build_schema, build_user_prompt, parse_answers
from fintrack_ai.schemas import ReceiptItem

TOOL_NAME = "submit_categories"
MAX_TOKENS = 4096


def build_tool(categories: list[str]) -> dict:
    return {
        "name": TOOL_NAME,
        "description": "Submit the category of every receipt line.",
        "input_schema": build_schema(categories),
    }


class AnthropicProvider:
    def __init__(self, api_key: str, model: str) -> None:
        if not api_key:
            raise RuntimeError("ANTHROPIC_API_KEY is not set")
        self.model = model
        self._client = anthropic.AsyncAnthropic(api_key=api_key)

    async def classify(
        self, merchant: str, items: list[ReceiptItem], categories: list[str]
    ) -> list[RawAnswer]:
        try:
            response = await self._client.messages.create(
                model=self.model,
                max_tokens=MAX_TOKENS,
                system=SYSTEM_PROMPT + f"\nAnswer only with the {TOOL_NAME} tool.",
                messages=[{"role": "user", "content": build_user_prompt(merchant, items, categories)}],
                tools=[build_tool(categories)],
                tool_choice={"type": "tool", "name": TOOL_NAME},
            )
        # Any failure here is a provider problem: the SDK can raise errors that are not APIError.
        except Exception as error:
            raise ProviderError(f"{type(error).__name__}: {error}") from error

        for block in response.content:
            if block.type == "tool_use" and block.name == TOOL_NAME:
                return parse_answers(block.input)
        raise ProviderError("The model did not call the tool")
