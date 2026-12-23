import { useState, type FormEvent } from 'react';
import { CATEGORIES, allDecor } from '../decor/registry';
import { savePrices, useAccount } from '../account/store';
import { unitOf } from './rates';
import { currentPrices, usePricing } from './store';

export function PriceList() {
  const { user, busy, error, note } = useAccount();
  const [prices] = useState(currentPrices);
  const close = () => usePricing.setState({ view: null });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const rates: Record<string, number> = {};
    for (const [key, value] of form) if (key.startsWith('rate:')) rates[key.slice(5)] = Number(value) || 0;
    void savePrices({
      rates,
      gst: Number(form.get('gst')) || 0,
      business: String(form.get('business')),
      phone: String(form.get('phone')),
      terms: String(form.get('terms')),
    });
  };

  const row = (key: string, name: string, unit: string) => (
    <label key={key} className="rate">
      <span>{name}</span>
      <input name={`rate:${key}`} type="number" min={0} max={100000000} step="any" defaultValue={prices.rates[key]} />
      <small>per {unit}</small>
    </label>
  );

  return (
    <div className="planner projects" role="dialog" aria-label="Price list">
      <header>
        <strong>Price list (₹)</strong>
        <button onClick={close} aria-label="Close">✕</button>
      </header>
      <div className="talk">
        {!usePricing.getState().saved && <p className="warn">These are made-up sample prices. Enter your own and save.</p>}
        <p className="muted">{user ? `Saved for everyone at ${user.company}.` : 'Saved in this browser only. Sign in under Projects to keep it with your account.'}</p>
        <form onSubmit={submit}>
          <h3>On your quotes</h3>
          <label>Business name<input name="business" type="text" maxLength={120} defaultValue={prices.business || user?.company} /></label>
          <label>Phone<input name="phone" type="text" maxLength={60} defaultValue={prices.phone} /></label>
          <label>GST %<input name="gst" type="number" min={0} max={50} step="any" defaultValue={prices.gst} /></label>
          <label>Terms<input name="terms" type="text" maxLength={1000} defaultValue={prices.terms} /></label>
          {CATEGORIES.map((c) => (
            <fieldset key={c}>
              <legend>{c}</legend>
              {c === 'Seating' && row('chair', 'Chair', 'chair')}
              {allDecor().filter((t) => t.category === c && t.id !== 'chairRows').map((t) => row(t.id, t.name, unitOf(t)))}
            </fieldset>
          ))}
          <div className="save-bar">
            {error && <p className="error" role="alert">{error}</p>}
            {note && <p className="muted" role="status">{note}</p>}
            <button className="main" disabled={busy}>Save price list</button>
          </div>
        </form>
      </div>
    </div>
  );
}
