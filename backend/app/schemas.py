from pydantic import BaseModel, ConfigDict, Field
from datetime import date, datetime
from typing import Optional, List
from uuid import UUID

class TransactionCreate(BaseModel):
    date: date
    merchant: str
    amount: float
    category: Optional[str] = None
    currency: Optional[str] = "INR"
    original_amount: Optional[float] = None

class TransactionUpdate(BaseModel):
    category: Optional[str] = None
    merchant_clean: Optional[str] = None

class TransactionResponse(BaseModel):
    id: UUID
    date: date
    merchant_raw: str
    merchant_clean: str
    amount: float
    currency: str
    original_amount: Optional[float]
    category: str
    source: str
    created_at: datetime
    
    model_config = ConfigDict(from_attributes=True)

class UploadResponse(BaseModel):
    rows_processed: int
    categories_found: int
    skipped_rows: int
    transactions: List[TransactionResponse]

class ReceiptItem(BaseModel):
    name: str
    price: float
    qty: int = 1
    category: Optional[str] = "Miscellaneous"

class ReceiptResponse(BaseModel):
    merchant: str
    date: str
    total_amount: float
    tax_amount: float
    items: List[ReceiptItem]

class ReceiptConfirmRequest(BaseModel):
    merchant: str
    date: str
    items: List[ReceiptItem]

class SummaryResponse(BaseModel):
    total_this_month: float
    total_saved_this_month: float
    total_subscriptions_this_month: float
    total_last_month: float
    month_over_month_change: float
    top_category: str
    top_category_amount: float
    transaction_count: int
    daily_average: float
    vault_balance: float
    badges: List[str]
    next_badge_target: Optional[str] = None
    current_streak: int = 0
    best_streak: int = 0
    streak_status: str = "on_track"

class SubscriptionCreate(BaseModel):
    merchant: str
    amount: float
    billing_day: int

class SubscriptionResponse(BaseModel):
    id: UUID
    merchant: str
    amount: float
    billing_day: int
    created_at: datetime
    
    model_config = ConfigDict(from_attributes=True)

# Advanced Analytics
class WeekdaySpend(BaseModel):
    day: str
    amount: float

class TopMerchant(BaseModel):
    merchant: str
    amount: float
    count: int

class CategoryBreakdown(BaseModel):
    category: str
    amount: float
    percentage: float
    count: int

class MonthlyTrend(BaseModel):
    month: str
    amount: float

class ForecastResponse(BaseModel):
    predicted_next_month: float
    confidence_low: float
    confidence_high: float
    per_category: List[dict]
    historical: List[MonthlyTrend]
    projected: List[MonthlyTrend]
    last_month_predicted: Optional[float] = None
    last_month_actual: Optional[float] = None
    accuracy_percent: Optional[float] = None

class UpdateBudgetRequest(BaseModel):
    monthly_budget: float

class FCMTokenRequest(BaseModel):
    fcm_token: str

class GoogleAuthRequest(BaseModel):
    id_token: str

class GuestAuthRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    age: int = Field(..., ge=10, le=120)
    dob: date
    monthly_budget: float = Field(..., ge=0)
    user_persona: Optional[str] = None

class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    email: str = Field(..., min_length=5, max_length=254)
    password: str = Field(..., min_length=8, max_length=128)
    monthly_budget: Optional[float] = Field(default=0.0, ge=0)
    user_persona: Optional[str] = "unmarried_employee"

class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)

class UserUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    age: Optional[int] = Field(default=None, ge=10, le=120)
    monthly_budget: Optional[float] = Field(default=None, ge=0)
    avatar_url: Optional[str] = None
    preferred_currency: Optional[str] = None
    user_persona: Optional[str] = None

class UserResponse(BaseModel):
    id: UUID
    email: str
    name: str
    role: str = "user"
    avatar_url: Optional[str] = None
    age: Optional[int] = None
    dob: Optional[date] = None
    monthly_budget: Optional[float] = None
    last_budget_update: Optional[date] = None
    preferred_currency: str = "INR"
    current_streak: int = 0
    last_logged_date: Optional[date] = None
    unlocked_badges: str = "[]"
    user_persona: Optional[str] = None
    
    model_config = ConfigDict(from_attributes=True)

class ChatRequest(BaseModel):
    message: str

class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse

# Insights
class InsightItem(BaseModel):
    message: str
    type: str  # "warning", "positive", "info"
    icon: str  # emoji

# Wishlist
class WishlistCreate(BaseModel):
    name: str
    price: float
    priority: str = "medium"
    image_url: Optional[str] = None
    link_url: Optional[str] = None

class WishlistResponse(BaseModel):
    id: UUID
    name: str
    price: float
    priority: str
    is_purchased: str
    image_url: Optional[str] = None
    link_url: Optional[str] = None
    days_to_save: Optional[int] = None
    progress_percent: Optional[float] = None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

# Split Bills
class SplitMemberCreate(BaseModel):
    name: str
    share_amount: float

class SplitMemberResponse(BaseModel):
    id: UUID
    name: str
    share_amount: float
    is_paid: str
    model_config = ConfigDict(from_attributes=True)

class SplitBillCreate(BaseModel):
    title: str
    total_amount: float
    date: date
    category: str = "Miscellaneous"
    payer_name: str = "You"
    members: List[SplitMemberCreate]

class SplitBillResponse(BaseModel):
    id: UUID
    title: str
    total_amount: float
    date: date
    category: str
    payer_name: str
    members: List[SplitMemberResponse]
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

class FriendBalanceResponse(BaseModel):
    name: str
    net_balance: float

# Streaks
class StreakInfo(BaseModel):
    current_streak: int
    best_streak: int
    streak_status: str  # "on_track" or "broken"

# Budgets
class CategoryBudgetCreate(BaseModel):
    category: str
    amount: float

class CategoryBudgetUpdate(BaseModel):
    amount: float

class CategoryBudgetResponse(BaseModel):
    id: UUID
    category: str
    amount: float
    rollover_balance: float
    month_updated: Optional[date] = None
    created_at: datetime
    
    # Computed fields dynamically added by the backend
    spent_this_month: Optional[float] = 0.0
    
    model_config = ConfigDict(from_attributes=True)

class WrapUpResponse(BaseModel):
    month: str
    total_spent: float
    top_category: str
    top_category_amount: float
    top_category_percentage: float
    biggest_splurge_merchant: str
    biggest_splurge_amount: float
    savings_vs_last_month: float
    is_positive_savings: bool

class DebtCreate(BaseModel):
    name: str
    total_amount: float
    paid_amount: float = 0.0
    interest_rate: Optional[float] = None
    next_emi_date: Optional[date] = None

class DebtUpdate(BaseModel):
    name: Optional[str] = None
    total_amount: Optional[float] = None
    paid_amount: Optional[float] = None
    interest_rate: Optional[float] = None
    next_emi_date: Optional[date] = None

class DebtResponse(BaseModel):
    id: UUID
    name: str
    total_amount: float
    paid_amount: float
    interest_rate: Optional[float] = None
    next_emi_date: Optional[date] = None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

class InvestmentCreate(BaseModel):
    name: str
    ticker: Optional[str] = None
    asset_class: str
    quantity: float = 0
    average_buy_price: float = 0
    invested_amount: float = 0

class InvestmentUpdate(BaseModel):
    name: Optional[str] = None
    ticker: Optional[str] = None
    asset_class: Optional[str] = None
    quantity: Optional[float] = None
    average_buy_price: Optional[float] = None
    invested_amount: Optional[float] = None

class InvestmentResponse(BaseModel):
    id: str
    user_id: str
    name: str
    ticker: Optional[str] = None
    asset_class: str
    quantity: float
    average_buy_price: float
    invested_amount: float
    current_price: Optional[float] = None
    current_value: Optional[float] = None
    created_at: datetime
    
    model_config = ConfigDict(from_attributes=True)

# Financial Goals
class GoalCreate(BaseModel):
    name: str
    target_amount: float
    target_date: Optional[date] = None
    icon: str = "🎯"

class GoalContribute(BaseModel):
    amount: float

class GoalResponse(BaseModel):
    id: UUID
    name: str
    target_amount: float
    saved_amount: float
    target_date: Optional[date] = None
    icon: str
    progress_percent: float = 0.0
    monthly_needed: float = 0.0
    weekly_needed: float = 0.0
    daily_needed: float = 0.0
    strategy: str = ""
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

# Smart Alerts
class AlertItem(BaseModel):
    id: str
    type: str  # "warning", "danger", "info", "reminder"
    title: str
    message: str
    icon: str
