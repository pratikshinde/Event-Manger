// The price list in use. Signed in, it is the company's list from the server, with a copy kept in this browser;
// signed out, it lives in this browser only.

import { create } from 'zustand';
import { sampleRates, type Prices } from './rates';

const KEY = 'venue3d-prices-v1';

interface Saved {
  /** the account the copy belongs to; '' for a list made while signed out */
  owner: string;
  prices: Prices;
}

const read = (): Saved | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
};

export const usePricing = create<{ saved: Saved | null; view: 'list' | 'quote' | null }>(() => ({ saved: read(), view: null }));

let samples: Record<string, number> | null = null;

/** The saved list over the sample rates, so an item added to the app later still has a price. */
export function currentPrices(saved = usePricing.getState().saved): Prices {
  samples ??= sampleRates();
  const p = saved?.prices;
  return {
    gst: p?.gst ?? 18,
    business: p?.business ?? '',
    phone: p?.phone ?? '',
    terms: p?.terms ?? 'Prices are valid for 15 days.',
    rates: { ...samples, ...p?.rates },
  };
}

export function keepPrices(owner: string, prices: Prices | null) {
  const saved = prices ? { owner, prices } : null;
  usePricing.setState({ saved });
  if (saved) localStorage.setItem(KEY, JSON.stringify(saved));
  else localStorage.removeItem(KEY);
}
