from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PAPRISH_", env_file=".env", extra="ignore")

    database_url: str = "postgresql://paprish:paprish@localhost:5434/paprish"
    grobid_url: str = "http://localhost:8070"
    data_dir: Path = Path("data")
    zotero_dir: Path = Path.home() / "Zotero"
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]


@lru_cache
def get_settings() -> Settings:
    return Settings()
