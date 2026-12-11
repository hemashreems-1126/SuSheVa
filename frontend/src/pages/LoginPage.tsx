import React, { useState } from 'react';
import { ArrowRight, KeyRound } from 'lucide-react';
import {
  BANK_CODE,
  BANK_NAME,
  DEMO_ACCOUNTS,
  DemoSession,
  setDemoSession,
} from '../auth/demoAuth';

interface LoginPageProps {
  onLogin: (session: DemoSession) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const [analystName, setAnalystName] = useState(DEMO_ACCOUNTS[0].analystName);
  const [employeeId, setEmployeeId] = useState(DEMO_ACCOUNTS[0].employeeId);
  const [role, setRole] = useState<DemoSession['role']>(DEMO_ACCOUNTS[0].role);
  const [branch, setBranch] = useState(DEMO_ACCOUNTS[0].branch);
  const [passcode, setPasscode] = useState('SUSHEVA-DEMO');
  const [error, setError] = useState<string | null>(null);

  const selectPreset = (acct: (typeof DEMO_ACCOUNTS)[number]) => {
    setAnalystName(acct.analystName);
    setEmployeeId(acct.employeeId);
    setRole(acct.role);
    setBranch(acct.branch);
    setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = analystName.trim();
    const cleanId = employeeId.trim().toUpperCase();
    if (!cleanName || !cleanId) {
      setError('Enter both an analyst name and employee ID to open a session.');
      return;
    }
    const session: DemoSession = {
      analystName: cleanName,
      employeeId: cleanId,
      role,
      branch: branch.trim() || 'Mumbai HQ · FIU-IND Desk',
      signedInAt: new Date().toISOString(),
    };
    setDemoSession(session);
    onLogin(session);
  };

  return (
    <div className="min-h-screen bw-grid-bg text-black flex flex-col justify-between p-4 sm:p-8">
      {/* Top Bank Pill Bar */}
      <header className="max-w-5xl w-full mx-auto flex flex-wrap items-center justify-between gap-3 border-2 border-black rounded-full bg-white px-5 py-3 shadow-brutal-sm">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-black text-white flex items-center justify-center font-mono font-bold text-sm border-2 border-black shrink-0">
            SB
          </div>
          <div>
            <div className="font-display font-bold text-base uppercase tracking-tight leading-none">
              {BANK_NAME}
            </div>
            <div className="font-mono text-[11px] uppercase tracking-wider mt-0.5">
              FIU-IND · PMLA AML Compliance Portal
            </div>
          </div>
        </div>
        <span className="font-mono text-[11px] font-bold uppercase px-3.5 py-1.5 rounded-full border-2 border-black bg-white">
          {BANK_CODE} · DEMO ACCESS
        </span>
      </header>

      {/* Center Auth Grid */}
      <main className="max-w-5xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Bank Identity & Quick Demo Presets */}
        <section className="lg:col-span-6 brutal-card p-6 sm:p-8 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="inline-block font-mono text-[11px] font-bold uppercase tracking-widest bg-black text-white px-3.5 py-1 rounded-full">
              SENTINELGRAPH WORKBENCH
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase tracking-tight leading-[1.08]">
              Susheva Bank
              <br />
              Compliance Desk
            </h1>
            <p className="text-sm leading-relaxed border-2 border-black rounded-2xl p-3.5 bg-white">
              Investigate post-transaction alerts, inspect ledger-verified STR claims, and record Principal
              Officer sign-offs on a tamper-evident SHA-256 audit chain.
            </p>
          </div>

          <div className="space-y-2.5 pt-3 border-t-2 border-dashed border-black">
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider">
              Quick-fill demo bank credentials
            </div>
            <div className="space-y-2.5">
              {DEMO_ACCOUNTS.map((acct) => {
                const selected = employeeId === acct.employeeId && analystName === acct.analystName;
                return (
                  <button
                    key={acct.employeeId}
                    type="button"
                    onClick={() => selectPreset(acct)}
                    className={`w-full text-left px-4 py-3 rounded-2xl border-2 border-black transition-all flex items-center justify-between gap-3 ${
                      selected
                        ? 'bg-black text-white shadow-brutal-sm'
                        : 'bg-white text-black hover:bg-black hover:text-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-display font-bold text-sm leading-tight">{acct.analystName}</div>
                      <div className="font-mono text-[11px] mt-0.5 opacity-90">
                        {acct.role} · {acct.branch}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-bold px-3 py-1 rounded-full border shrink-0 ${
                        selected ? 'border-white text-white' : 'border-black'
                      }`}
                    >
                      {acct.employeeId}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Login Form */}
        <section className="lg:col-span-6 brutal-card p-6 sm:p-8 flex flex-col justify-between">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="border-b-2 border-dashed border-black pb-3.5 flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold uppercase tracking-tight">Officer Sign-In</h2>
                <p className="font-mono text-[11px] mt-0.5">
                  Identity is stamped onto every approval &amp; override
                </p>
              </div>
              <div className="h-10 w-10 rounded-full border-2 border-black flex items-center justify-center shrink-0">
                <KeyRound className="h-4 w-4" />
              </div>
            </div>

            {error && (
              <div className="px-4 py-2.5 rounded-2xl border-2 border-black bg-black text-white text-xs font-mono">
                [!] {error}
              </div>
            )}

            <div>
              <label htmlFor="login-name" className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">
                Officer full name *
              </label>
              <input
                id="login-name"
                type="text"
                value={analystName}
                onChange={(e) => setAnalystName(e.target.value)}
                placeholder="e.g. Meera Kulkarni"
                className="w-full px-4 py-2.5 rounded-full bg-white border-2 border-black text-sm font-medium focus:outline-none focus:shadow-brutal-sm"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="login-id" className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">
                  Employee ID *
                </label>
                <input
                  id="login-id"
                  type="text"
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  placeholder="SB-PO-1042"
                  className="w-full px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-sm uppercase focus:outline-none focus:shadow-brutal-sm"
                  required
                />
              </div>

              <div>
                <label htmlFor="login-role" className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">
                  Designation
                </label>
                <select
                  id="login-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as DemoSession['role'])}
                  className="w-full px-4 py-2.5 rounded-full bg-white border-2 border-black text-sm font-medium focus:outline-none focus:shadow-brutal-sm"
                >
                  <option value="Principal Officer">Principal Officer</option>
                  <option value="Senior AML Analyst">Senior AML Analyst</option>
                  <option value="Compliance Auditor">Compliance Auditor</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="login-branch" className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">
                Desk / Branch
              </label>
              <input
                id="login-branch"
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full px-4 py-2.5 rounded-full bg-white border-2 border-black text-sm focus:outline-none focus:shadow-brutal-sm"
              />
            </div>

            <div>
              <label htmlFor="login-passcode" className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">
                Demo Passcode
              </label>
              <input
                id="login-passcode"
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                autoComplete="off"
                className="w-full px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-sm focus:outline-none focus:shadow-brutal-sm"
              />
            </div>

            <button
              type="submit"
              className="w-full mt-2 px-5 py-3 bg-black text-white font-display font-bold text-sm uppercase tracking-wider brutal-btn hover:bg-white hover:text-black flex items-center justify-center gap-2"
            >
              <span>Enter Susheva Bank Workbench</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <p className="mt-5 pt-3 border-t-2 border-dashed border-black font-mono text-[11px] leading-relaxed">
            DEMO NOTICE: Local browser-tab session only (no external SSO). Your entered officer name and ID are
            attached to every case sign-off and audit entry.
          </p>
        </section>
      </main>

      {/* Bottom Pill Strip */}
      <footer className="max-w-5xl w-full mx-auto font-mono text-[11px] flex flex-wrap items-center justify-between gap-2 border-2 border-black rounded-full bg-white px-5 py-2.5">
        <span>SUSHEVA BANK LTD. · INTERNAL AML INVESTIGATION SYSTEM</span>
        <span>SENTINELGRAPH · PMLA / FIU-IND</span>
      </footer>
    </div>
  );
};
