from .base import Provider, ProviderError
from .tradingview import TradingViewProvider
from .yahoo import YahooProvider

PROVIDERS: dict[str, Provider] = {p.name: p for p in [TradingViewProvider(), YahooProvider()]}
DEFAULT_CHAIN = ["tradingview", "yahoo"]

__all__ = ["PROVIDERS", "DEFAULT_CHAIN", "Provider", "ProviderError"]
