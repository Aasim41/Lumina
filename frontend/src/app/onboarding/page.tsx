'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { updateUserProfile } from '@/lib/api';
import { todayISO } from '@/lib/db';
import { appNavigate, PERSONA_CONFIGS } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { LuminaLogo } from '@/components/LuminaLogo';
import toast from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';

export default function OnboardingPage() {
  const { user, loading: authLoading } = useAuth();
  const [step, setStep] = useState(1);
  const [persona, setPersona] = useState<string>('');
  const [budget, setBudget] = useState('');
  const [budgetDays, setBudgetDays] = useState('30');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // If not authenticated and not loading, redirect to login
    if (!authLoading && !user) {
      appNavigate('/login');
    }
  }, [user, authLoading]);

  // Pre-fill if they already have some data
  useEffect(() => {
    if (user && persona === '') {
      setPersona(user.user_persona || '');
      setBudget(user.monthly_budget ? user.monthly_budget.toString() : '');
      setBudgetDays(user.budget_days ? user.budget_days.toString() : '30');
    }
  }, [user]);

  const handleNextFromStep1 = () => {
    if (persona) setStep(2);
  };

  const handleFinalSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const parsedBudget = parseFloat(budget);
    const parsedDays = parseInt(budgetDays.toString(), 10);
    if (isNaN(parsedBudget) || parsedBudget <= 0) {
      toast.error('Please enter a valid budget amount');
      return;
    }
    if (isNaN(parsedDays) || parsedDays < 1 || parsedDays > 365) {
      toast.error('Please enter between 1 and 365 days');
      return;
    }
    if (!persona) {
      setStep(1);
      return;
    }

    setLoading(true);
    try {
      // Save user profile & budget settings
      await updateUserProfile({
        monthly_budget: parsedBudget,
        budget_days: parsedDays,
        last_budget_update: todayISO(),
        user_persona: persona
      });

      toast.success('Setup complete! Create your 3D avatar!');
      appNavigate('/create-avatar');
    } catch (error: any) {
      const msg = error?.message || 'Unknown error';
      toast.error(`Failed to save settings: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  if (authLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-black text-white">
        <div className="w-[300px] h-[300px] absolute bg-[#7cc544]/20 rounded-full blur-[100px] pointer-events-none" />
        <div className="animate-spin w-8 h-8 border-4 border-[#7cc544] border-t-transparent rounded-full z-10" />
      </div>
    );
  }

  const selectedConfig = persona ? PERSONA_CONFIGS[persona] : null;

  return (
    <div className="min-h-screen flex flex-col items-center justify-between p-6 bg-[#0A0E17] text-white overflow-hidden relative">
      {/* Top Header */}
      <div className="w-full max-w-sm flex justify-between items-center z-10 pt-4">
        <LuminaLogo size={28} showText={true} />
        <div className="text-xs font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 rounded-full">
          Step {step} of 2
        </div>
      </div>

      <div className="relative w-full max-w-sm z-10 mt-6 mb-auto flex-1 flex flex-col justify-center">
        <AnimatePresence mode="wait">
          {/* STEP 1 */}
          {step === 1 && (
            <motion.div
              key="step1"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="space-y-6"
            >
              <div>
                <h2 className="text-2xl font-display font-bold text-white mb-2">Choose Profile</h2>
                <p className="text-sm text-slate-400">
                  Pick what fits you best.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {Object.entries(PERSONA_CONFIGS).map(([key, config]) => (
                  <button
                    type="button"
                    key={key}
                    onClick={(e) => { e.preventDefault(); setPersona(key); }}
                    className={`cursor-pointer p-4 rounded-2xl border transition-colors flex flex-col items-center text-center gap-2.5 ${
                      persona === key 
                        ? 'bg-emerald-500/15 border-emerald-500/50' 
                        : 'bg-[#121826] border-white/[0.07] hover:border-white/15'
                    }`}
                  >
                    <span className="text-3xl pointer-events-none">{config.icon}</span>
                    <span className="text-sm font-medium text-white pointer-events-none">{config.label}</span>
                  </button>
                ))}
              </div>

              <div className="pt-4">
                <Button 
                  onClick={handleNextFromStep1} 
                  size="lg" 
                  className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold border-none" 
                  disabled={!persona}
                >
                  Continue
                </Button>
              </div>
            </motion.div>
          )}

          {/* STEP 2: SET BUDGET */}
          {step === 2 && (
            <motion.div
              key="step2"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="space-y-6"
            >
              <div>
                <h2 className="text-2xl font-display font-bold text-white mb-2">Set Your Budget</h2>
                <p className="text-sm text-slate-400">
                  How much do you plan to spend, and for how many days?
                </p>
              </div>

              <form onSubmit={handleFinalSubmit} className="space-y-5">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">Budget Amount (₹)</label>
                  <input
                    type="number"
                    step="1"
                    required
                    min="0"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    className="w-full bg-[#121826] border border-white/10 rounded-xl px-4 py-3.5 text-lg text-white focus:outline-none focus:border-emerald-500/50"
                    placeholder={selectedConfig?.budgetPlaceholder || '50000'}
                  />
                  {selectedConfig && (
                    <p className="text-xs text-emerald-400 mt-2 flex justify-between">
                      <span>Suggested:</span>
                      <span className="font-medium tabular-nums">₹{selectedConfig.budgetRange[0]} - ₹{selectedConfig.budgetRange[1]}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">
                    Number of Days
                  </label>
                  <input 
                    type="number" 
                    required
                    min="1"
                    max="365"
                    value={budgetDays}
                    onChange={(e) => setBudgetDays(e.target.value)}
                    className="w-full bg-[#121826] border border-white/10 rounded-xl px-4 py-3.5 text-lg text-white focus:outline-none focus:border-emerald-500/50"
                    placeholder="30"
                  />
                  <p className="text-xs text-slate-500 mt-2">
                    Can be a week (7), two weeks (14), month (30), or any custom days
                  </p>
                </div>

                <div className="pt-6 flex gap-3">
                  <Button 
                    type="button" 
                    onClick={() => setStep(1)} 
                    className="w-1/3 bg-[#121826] hover:bg-[#171F30] text-white border border-white/10 cursor-pointer"
                  >
                    Back
                  </Button>
                  <Button 
                    type="submit" 
                    size="lg" 
                    className="flex-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold border-none cursor-pointer" 
                    isLoading={loading}
                  >
                    Finish Setup
                  </Button>
                </div>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
