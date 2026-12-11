import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { EntityExplorerPage } from './EntityExplorerPage';
import { TransactionExplorerPage } from './TransactionExplorerPage';
import { PageHeader } from '../components/ui';

/** One search page for accounts, customers and transactions (replaces Entity Explorer + Transactions). */
export const SearchPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const looksLikeEntity = /^(ACC|CUST|SB|IBM)_/i.test(q);
  const tab = params.get('tab') || (q && !looksLikeEntity ? 'transactions' : 'accounts');
  const setTab = (t: string) => { const p = new URLSearchParams(params); p.set('tab', t); setParams(p); };

  return (
    <div>
      <PageHeader title="Search" subtitle={q ? <>Results for <b>{q}</b></> : 'Look up any account, customer or transaction in the ledger.'} />
      <div className="mb-5 flex w-fit gap-1 rounded-xl bg-white p-1 ring-1 ring-line" role="tablist">
        {[['accounts', 'Accounts & customers'], ['transactions', 'Transactions']].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'tab-active' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'accounts'
        ? <EntityExplorerPage key={q} initialId={looksLikeEntity ? q : undefined} embedded />
        : <TransactionExplorerPage key={q} initialSearch={q} embedded />}
    </div>
  );
};

export default SearchPage;
