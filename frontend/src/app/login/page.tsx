'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { usePageEntrance } from '@/hooks/usePageEntrance';
import { appNavigate } from '@/lib/utils';
import { Spinner } from '@/components/ui/Spinner';
import { LuminaLogo } from '@/components/LuminaLogo';
import { MessageSquareText, Wallet, Repeat, Lock, ArrowRight } from 'lucide-react';

export default function LoginPage() {
  const { loginAsGuest, isAuthenticated, loading } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  const [name, setName] = useState('');
  const pageRef = useRef<HTMLDivElement>(null);

  usePageEntrance(pageRef, { enabled: !loading });

  useEffect(() => {
    if (isAuthenticated && !loading) {
      appNavigate('/');
    }
  }, [isAuthenticated, loading]);

  const handleGuestLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setSigningIn(true);
    const result = await loginAsGuest(name.trim());
    if (!result.success) {
      setSigningIn(false);
      alert(`Login failed: ${result.error}`);
    }
  };

  return (
    <div ref={pageRef} className="min-h-screen flex flex-col justify-between p-6 bg-[#000000] text-white relative">
      {/* Top Header */}
      <div className="gsap-header w-full max-w-sm mx-auto flex justify-between items-center pt-6 safe-pt">
        <LuminaLogo size={28} showText={true} />
        <span className="text-[11px] font-medium text-zinc-300 bg-white/[0.06] border border-white/10 px-2.5 py-1 rounded-full">
          On-Device
        </span>
      </div>

      {/* Center Brand Visual */}
      <div className="w-full max-w-sm mx-auto my-auto py-8">
        <div className="gsap-hero w-20 h-20 rounded-2xl bg-[#111114] border border-white/[0.08] flex items-center justify-center mb-8">
          <LuminaLogo size={52} showText={false} />
        </div>

        <h1 className="gsap-stagger text-3xl sm:text-4xl font-display font-bold leading-tight tracking-tight text-white mb-3">
          Track every rupee, privately.
        </h1>
        <p className="gsap-stagger text-sm text-slate-400 leading-relaxed mb-6">
          Auto-tracking from UPI payments and bank alerts, daily spend limits, and subscription calendars stored locally on your device.
        </p>

        <div className="gsap-stagger flex gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#111114] border border-white/[0.08] rounded-xl text-xs text-slate-300">
            <MessageSquareText className="w-3.5 h-3.5 text-emerald-400" />
            Auto UPI &amp; Alerts
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#111114] border border-white/[0.08] rounded-xl text-xs text-slate-300">
            <Wallet className="w-3.5 h-3.5 text-sky-400" />
            Daily Spend Limit
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#111114] border border-white/[0.08] rounded-xl text-xs text-slate-300">
            <Repeat className="w-3.5 h-3.5 text-purple-400" />
            Subscriptions
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#111114] border border-white/[0.08] rounded-xl text-xs text-slate-300">
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            Secret Vault
          </span>
        </div>
      </div>

      {/* Bottom Sign-in Form */}
      <div className="w-full max-w-sm mx-auto pb-6">
        {loading ? (
          <div className="flex justify-center items-center h-14">
            <Spinner className="w-6 h-6 text-emerald-400" />
          </div>
        ) : (
          <form onSubmit={handleGuestLogin} className="flex flex-col gap-3.5">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter your name"
              className="h-13 bg-[#111114] border border-white/10 rounded-xl px-4 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60 transition-colors"
              required
              maxLength={20}
            />
            <button
              type="submit"
              disabled={signingIn}
              className="btn-12 w-full h-13 text-sm"
            >
              {signingIn ? (
                <Spinner className="w-5 h-5 text-white" />
              ) : (
                <span className="inline-flex items-center gap-2">
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </span>
              )}
            </button>
            <p className="text-[11px] text-slate-500 text-center mt-1">
              By continuing, you agree to Lumina&apos;s{' '}
              <a
                href="/terms/"
                onClick={(e) => { e.preventDefault(); appNavigate('/terms'); }}
                className="underline hover:text-slate-300"
              >
                Terms
              </a>{' '}
              &amp;{' '}
              <a
                href="/privacy/"
                onClick={(e) => { e.preventDefault(); appNavigate('/privacy'); }}
                className="underline hover:text-slate-300"
              >
                Privacy Policy
              </a>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
