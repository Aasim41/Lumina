'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Shield, BellRing, CheckCircle2, Lock, ArrowRight } from 'lucide-react';

interface SMSDisclosureModalProps {
  isOpen: boolean;
  onAccept: () => Promise<void> | void;
  onDecline: () => void;
}

export function SMSDisclosureModal({ isOpen, onAccept, onDecline }: SMSDisclosureModalProps) {
  const [requesting, setRequesting] = useState(false);

  if (!isOpen) return null;

  const handleContinue = async () => {
    if (requesting) return;
    setRequesting(true);
    try {
      await onAccept();
    } finally {
      setRequesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80">
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 10 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.94, opacity: 0, y: 10 }}
        className="w-full max-w-sm bg-[#111114] border border-white/[0.08] rounded-3xl p-6 shadow-2xl text-white relative"
      >
        {/* Header Icon */}
        <div className="flex items-center justify-center mb-4">
          <div className="relative">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 flex items-center justify-center text-emerald-400">
              <BellRing className="w-7 h-7" />
            </div>
            <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#111114] border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Shield className="w-3.5 h-3.5" />
            </div>
          </div>
        </div>

        {/* Title & Single Direct Message */}
        <div className="text-center mb-4">
          <h3 className="font-display font-bold text-lg text-white mb-1.5">
            Allow Permissions to Continue
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            Please allow all upcoming permissions as they are necessary for automatic UPI &amp; bank tracking, instant expense notifications, and QR payments.
          </p>
        </div>

        {/* Google Play Prominent Disclosure */}
        <div className="space-y-2.5 mb-5 bg-[#18181C] border border-white/[0.06] p-4 rounded-2xl text-xs text-slate-300 leading-relaxed">
          <div className="flex items-start gap-2 text-zinc-200">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <span><strong>Auto UPI, Bank SMS &amp; Alerts:</strong> Reads payment alerts from PhonePe, GPay, Paytm &amp; banks locally, plus shows instant confirmation alerts.</span>
          </div>
          <div className="flex items-start gap-2 text-zinc-200">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <span><strong>QR Camera:</strong> Used strictly when scanning UPI QR codes to pay and log expenses.</span>
          </div>
          <div className="flex items-start gap-2 text-slate-300">
            <Lock className="w-4 h-4 shrink-0 mt-0.5 text-sky-400" />
            <span><strong>100% On-Device:</strong> Personal chats and OTPs are ignored and <strong>never uploaded</strong> or shared.</span>
          </div>
        </div>

        {/* Single Automatic Permission Flow Trigger */}
        <div className="space-y-2 text-center">
          <button
            type="button"
            disabled={requesting}
            onClick={handleContinue}
            className="btn-12 w-full py-3.5 px-4 text-xs disabled:opacity-60"
          >
            <span className="inline-flex items-center gap-2">
              <span>{requesting ? 'Requesting Permissions...' : 'Continue & Allow All Permissions'}</span>
              <ArrowRight className="w-4 h-4" />
            </span>
          </button>

          <button
            type="button"
            disabled={requesting}
            onClick={onDecline}
            className="text-[11px] text-slate-500 hover:text-slate-300 py-1.5 px-3 transition-colors cursor-pointer"
          >
            Not now
          </button>
        </div>

        <p className="text-[10px] text-slate-500 text-center mt-2">
          You can manage or revoke any permission anytime in Android Settings.
        </p>
      </motion.div>
    </div>
  );
}
