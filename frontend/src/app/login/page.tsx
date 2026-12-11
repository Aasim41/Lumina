'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { appNavigate } from '@/lib/utils';
import { Spinner } from '@/components/ui/Spinner';
import { LuminaLogo } from '@/components/LuminaLogo';
import { motion } from 'framer-motion';
import { MessageSquareText, Wallet, Repeat, Lock, ArrowRight } from 'lucide-react';

export default function LoginPage() {
  const { loginAsGuest, isAuthenticated, loading } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  const [name, setName] = useState('');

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
    <div className="min-h-screen flex flex-col justify-between p-6 bg-[#000000] text-white relative">
      {/* Top Header */}
      <div className="w-full max-w-sm mx-auto flex justify-between items-center pt-6 safe-pt">
        <LuminaLogo size={28} showText={true} />
        <span className="text-[11px] font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full">
          On-Device
        </span>
      </div>

      {/* Center Brand Visual */}
      <div className="w-full max-w-sm mx-auto my-auto py-8">
        <motion.div
          initial={{ scale: 0.94, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="w-20 h-20 rounded-2xl bg-[#111114] border border-white/[0.08] flex items-center justify-center mb-8"
        >
          <LuminaLogo size={52} showText={false} />
        </motion.div>

        <h1 className="text-3xl sm:text-4xl font-display font-bold leading-tight tracking-tight text-white mb-3">
          Track every rupee, privately.
        </h1>
        <p className="text-sm text-slate-400 leading-relaxed mb-6">
          Automatic bank SMS expense tracking, daily spend limits, and subscription alerts stored locally on your device.
        </p>

        <div className="flex gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#111114] border border-white/[0.08] rounded-xl text-xs text-slate-300">
            <MessageSquareText className="w-3.5 h-3.5 text-emerald-400" />
            Auto SMS Sync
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
              className="w-full h-13 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-base rounded-xl transition-colors disabled:opacity-50 flex justify-center items-center gap-2 cursor-pointer active:scale-[0.98]"
            >
              {signingIn ? (
                <Spinner className="w-5 h-5 text-slate-950" />
              ) : (
                <>
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
            <p className="text-[11px] text-slate-500 text-center mt-1">
              By continuing, you agree to Lumina&apos;s{' '}
              <a href="/terms/" className="underline hover:text-slate-300">Terms</a> &amp;{' '}
              <a href="/privacy/" className="underline hover:text-slate-300">Privacy Policy</a>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
