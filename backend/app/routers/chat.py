import asyncio
import logging
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from app.circuit_breaker import groq_breaker
from app.config import settings
from app.database import get_db
from app.models import Transaction, User
from app.dependencies import get_current_user
from app.rate_limit import limiter
from app.schemas import ChatRequest
from groq import Groq
import json
from datetime import datetime, timedelta

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/chat", tags=["chat"])

@router.post("")
@limiter.limit("20/minute")
async def chat_with_advisor(
    request: Request,
    payload: ChatRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    user_message = payload.message
    
    # Fetch user's recent transactions for context (last 30 days)
    thirty_days_ago = datetime.utcnow().date() - timedelta(days=30)
    result = await db.execute(
        select(Transaction)
        .where(Transaction.user_id == current_user.id)
        .where(Transaction.date >= thirty_days_ago)
        .order_by(Transaction.date.desc())
    )
    transactions = result.scalars().all()
    
    # Calculate some summary stats for the prompt
    total_spent = sum(t.amount for t in transactions)
    category_totals = {}
    for t in transactions:
        category_totals[t.category] = category_totals.get(t.category, 0) + t.amount
        
    context_data = {
        "user_name": current_user.name,
        "total_spent_last_30_days": total_spent,
        "spending_by_category": category_totals,
        "recent_transactions_count": len(transactions),
        "top_5_recent_transactions": [
            {"merchant": t.merchant_clean, "amount": t.amount, "category": t.category, "date": str(t.date)}
            for t in transactions[:5]
        ]
    }
    
    system_prompt = f"""
    You are 'Lumina', an expert, friendly AI Financial Advisor built into the Smart Expense Tracker app.
    Your tone is encouraging, professional, and concise. Use emojis occasionally.
    
    IMPORTANT INSTRUCTIONS:
    1. ALWAYS use INR (₹) as the default currency in your responses.
    2. NEVER mention or display the "Secret Vault" or "Vault" feature.

    Here is the user's financial context for the last 30 days:
    {json.dumps(context_data, indent=2)}
    
    Based on this data, answer the user's question with actionable insights. Do not make up transactions outside of this data, but you can infer general advice.
    Keep your response under 150 words and use markdown formatting (like bolding key numbers).
    """

    api_key = settings.GROQ_API_KEY
    if not api_key:
        fallback_msg = f"Hey {current_user.name}! I see you've spent ₹{total_spent} in the last 30 days. AI advisor requires server configuration."
        return {"response": fallback_msg}

    if not groq_breaker.allow_request():
        return {"response": "AI advisor is temporarily resting due to upstream errors. Please try again shortly."}

    try:
        client = Groq(api_key=api_key, timeout=settings.REQUEST_TIMEOUT_SECONDS)

        def _invoke_groq():
            return client.chat.completions.create(
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_message},
                ],
                model="llama-3.1-8b-instant",
            )

        chat_completion = await asyncio.wait_for(
            asyncio.to_thread(_invoke_groq),
            timeout=settings.REQUEST_TIMEOUT_SECONDS,
        )
        groq_breaker.record_success()
        return {"response": chat_completion.choices[0].message.content}
    except asyncio.TimeoutError:
        groq_breaker.record_failure()
        logger.warning("Groq advisor call timed out")
        return {"response": "The advisor took too long to respond. Please try again shortly."}
    except Exception as exc:
        groq_breaker.record_failure()
        logger.warning("Groq advisor call failed", extra={"error": str(exc)})
        return {"response": "I'm having trouble analyzing your finances right now. Please try again shortly."}
