import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

const MarketContext = createContext(null);
const STORAGE_KEY = 'namat-market';

export function MarketProvider({ children, initialMarket }) {
  const [market, setMarket] = useState(() => initialMarket || (typeof window !== 'undefined' && window.localStorage.getItem(STORAGE_KEY) === 'EG' ? 'EG' : 'SA'));
  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, market);
  }, [market]);
  const value = useMemo(() => ({ market, setMarket }), [market]);
  return <MarketContext.Provider value={value}>{children}</MarketContext.Provider>;
}

export function useMarket() {
  const context = useContext(MarketContext);
  if (!context) throw new Error('useMarket must be used within a MarketProvider.');
  return context;
}

export function MarketSwitcher({ className = '' }) {
  const { market, setMarket } = useMarket();
  return (
    <select className={`market-switcher ${className}`} value={market} onChange={(event) => setMarket(event.target.value)} aria-label="السوق / Market">
      <option value="SA">🇸🇦 السعودية / Saudi Arabia</option>
      <option value="EG">🇪🇬 مصر / Egypt</option>
    </select>
  );
}
