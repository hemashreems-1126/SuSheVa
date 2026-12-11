export interface DemoSession {
  analystName: string;
  employeeId: string;
  role: 'Principal Officer' | 'Senior AML Analyst' | 'Compliance Auditor';
  branch: string;
  signedInAt: string;
}

const SESSION_KEY = 'susheva.demoSession';

export const BANK_NAME = 'Susheva Bank';
export const BANK_CODE = 'SUSH-IN-AML';

export const DEMO_ACCOUNTS: Array<{
  analystName: string;
  employeeId: string;
  role: DemoSession['role'];
  branch: string;
  passcodeHint: string;
}> = [
  {
    analystName: 'Meera Kulkarni',
    employeeId: 'SB-PO-1042',
    role: 'Principal Officer',
    branch: 'Mumbai HQ · FIU-IND Desk',
    passcodeHint: 'Any passcode (demo)',
  },
  {
    analystName: 'Rohan Deshmukh',
    employeeId: 'SB-AML-2189',
    role: 'Senior AML Analyst',
    branch: 'Bengaluru · UPI Fraud Ops',
    passcodeHint: 'Any passcode (demo)',
  },
  {
    analystName: 'Ananya Iyer',
    employeeId: 'SB-AUD-3014',
    role: 'Compliance Auditor',
    branch: 'Mumbai HQ · Internal Audit',
    passcodeHint: 'Any passcode (demo)',
  },
];

export const getDemoSession = (): DemoSession | null => {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoSession;
    if (!parsed?.analystName || !parsed?.employeeId) return null;
    return parsed;
  } catch {
    return null;
  }
};

export const setDemoSession = (session: DemoSession): void => {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* sessionStorage blocked */
  }
};

export const clearDemoSession = (): void => {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* sessionStorage blocked */
  }
};

/** Identifier sent to backend audit trail when approving or overriding a case. */
export const getAnalystAuditId = (): string => {
  const s = getDemoSession();
  return s ? `${s.analystName} (${s.employeeId})` : 'Susheva Analyst';
};
