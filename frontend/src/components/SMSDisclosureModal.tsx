'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { Shield, MessageSquare, CheckCircle2, Lock, X, ArrowRight } from 'lucide-react';
import { Button } from './ui/Button';

interface SMSDisclosureModalProps {
  isOpen: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

export function SMSDisclosureModal({ isOpen, onAccept, onDecline }: SMSDisclosureModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80">
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 10 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.94, opacity: 0, y: 10 }}
        className="w-full max-w-sm bg-[#121826] border border-white/[0.08] rounded-3xl p-6 shadow-2xl text-white relative"
      >
        {/* Header Icon */}
        <div className="flex items-center justify-center mb-4">
          <div className="relative">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 flex items-center justify-center text-emerald-400">
              <MessageSquare className="w-7 h-7" />
            </div>
            <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#121826] border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Shield className="w-3.5 h-3.5" />
            </div>
          </div>
        </div>

        {/* Title */}
        <div className="text-center mb-4">
          <h3 className="font-display font-bold text-lg text-white mb-1">
            Auto-Track Bank SMS
          </h3>
          <p className="text-xs text-slate-400">
            Reads bank messages on your phone only
          </p>
        </div>

        {/* Google Play Required Prominent Disclosure */}
        <div className="space-y-3 mb-5 bg-[#171F30] border border-white/[0.06] p-4 rounded-2xl text-xs text-slate-300 leading-relaxed">
          <p>
            To add expenses automatically, Lumina needs permission to read incoming bank SMS messages.
          </p>

          <div className="space-y-2 pt-1">
            <div className="flex items-start gap-2 text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span><strong>Stays on your phone:</strong> All messages are read locally on your device.</span>
            </div>
            <div className="flex items-start gap-2 text-slate-300">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-sky-400" />
              <span><strong>Private:</strong> Your SMS and OTPs are <strong>never uploaded</strong> or shared.</span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="space-y-2.5">
          <button
            onClick={onAccept}
            className="w-full py-3.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm rounded-xl flex items-center justify-center gap-2 transition-colors active:scale-95 cursor-pointer"
          >
            <span>Allow Auto-Tracking</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button
            onClick={onDecline}
            className="w-full py-3 px-4 bg-[#171F30] hover:bg-white/10 text-slate-300 font-medium text-xs rounded-xl transition-colors cursor-pointer"
          >
            Enter Manually Instead
          </button>
        </div>

        <p className="text-[10px] text-slate-500 text-center mt-3">
          You can turn this off anytime in Android Settings.
        </p>
      </motion.div>
    </div>
  );
}
