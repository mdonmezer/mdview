from .base import Provider, ProviderError
from .tradingview import TradingViewProvider, get_tv_auth_status, set_tv_session

PROVIDERS: dict[str, Provider] = {"tradingview": TradingViewProvider()}
DEFAULT_CHAIN = ["tradingview"]

__all__ = ["PROVIDERS", "DEFAULT_CHAIN", "Provider", "ProviderError", "get_tv_auth_status", "set_tv_session"]
