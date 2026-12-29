from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import declarative_base
from app.config import settings

db_url = settings.DATABASE_URL
if db_url.startswith("postgres://"):
    db_url = db_url.replace("postgres://", "postgresql+asyncpg://", 1)
elif db_url.startswith("postgresql://"):
    db_url = db_url.replace("postgresql://", "postgresql+asyncpg://", 1)

# asyncpg uses ssl= not sslmode=
if "asyncpg" in db_url and "sslmode=" in db_url:
    db_url = db_url.replace("sslmode=", "ssl=")

engine_kwargs = {"echo": False}
if db_url.startswith("sqlite"):
    engine_kwargs["connect_args"] = {"timeout": 15}
else:
    engine_kwargs["pool_size"] = settings.DB_POOL_SIZE
    engine_kwargs["max_overflow"] = settings.DB_MAX_OVERFLOW
    engine_kwargs["pool_timeout"] = settings.REQUEST_TIMEOUT_SECONDS
    engine_kwargs["pool_pre_ping"] = True

engine = create_async_engine(db_url, **engine_kwargs)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)

Base = declarative_base()

async def get_db():
    async with AsyncSessionLocal() as session:
        yield session

async def init_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    
    # Auto-migrate each column separately so errors in one don't break others (especially on SQLite)
    auto_migrations = [
        "ALTER TABLE users ADD COLUMN dob DATE;",
        "ALTER TABLE users ADD COLUMN last_budget_update DATE;",
        "ALTER TABLE users ADD COLUMN fcm_token VARCHAR;",
        "ALTER TABLE users ADD COLUMN preferred_currency VARCHAR;",
        "ALTER TABLE users ADD COLUMN current_streak INTEGER DEFAULT 0;",
        "ALTER TABLE users ADD COLUMN last_logged_date DATE;",
        "ALTER TABLE users ADD COLUMN unlocked_badges VARCHAR DEFAULT '[]';",
        "ALTER TABLE users ADD COLUMN user_persona VARCHAR DEFAULT 'unmarried_employee';",
        "ALTER TABLE users ADD COLUMN password_hash VARCHAR;",
        "ALTER TABLE users ADD COLUMN role VARCHAR DEFAULT 'user';",
        "ALTER TABLE transactions ADD COLUMN currency VARCHAR;",
        "ALTER TABLE transactions ADD COLUMN original_amount FLOAT;",
    ]
    
    from sqlalchemy import text
    for query in auto_migrations:
        try:
            async with engine.begin() as conn:
                await conn.execute(text(query))
        except Exception:
            pass
