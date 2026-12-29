from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    ENVIRONMENT: str = "development"
    DATABASE_URL: str = "sqlite+aiosqlite:///./smart_expense.db"
    REDIS_URL: str = ""
    GOOGLE_CLIENT_ID: str = "dev-mode"
    JWT_SECRET: str = "dev-jwt-secret"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRY_HOURS: int = 24
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: str = "lax"
    ACCESS_COOKIE_NAME: str = "lumina_access_token"
    ALLOWED_ORIGINS: str = (
        "http://localhost,https://localhost,capacitor://localhost,"
        "https://capacitor.localhost,http://localhost:3000,https://lumina-three-lac.vercel.app"
    )
    GROQ_API_KEY: str = ""
    FIREBASE_CREDENTIALS_JSON: str = ""
    RATE_LIMIT_DEFAULT: str = "120/minute"
    REQUEST_TIMEOUT_SECONDS: float = 15.0
    DB_POOL_SIZE: int = 10
    DB_MAX_OVERFLOW: int = 20
    ENABLE_IN_PROCESS_SCHEDULER: bool = True
    OTEL_SERVICE_NAME: str = "lumina-api"
    OTEL_EXPORTER_OTLP_ENDPOINT: str = ""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @model_validator(mode="after")
    def validate_production_secrets(self):
        if self.ENVIRONMENT.lower() == "production":
            if not self.JWT_SECRET or self.JWT_SECRET == "dev-jwt-secret" or len(self.JWT_SECRET) < 32:
                raise ValueError("Production requires a strong JWT_SECRET of at least 32 characters.")
            if not self.GOOGLE_CLIENT_ID or self.GOOGLE_CLIENT_ID == "dev-mode":
                raise ValueError("Production cannot run with GOOGLE_CLIENT_ID='dev-mode'.")
        return self

    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.ALLOWED_ORIGINS.split(",") if origin.strip()]


settings = Settings()
