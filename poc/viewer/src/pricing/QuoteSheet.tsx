import { createPortal } from 'react-dom';
import { money } from '../decor/util';
import { openPriceList, useAccount } from '../account/store';
import { useEditor } from '../scene/store';
import { quoteLines, totals } from './rates';
import { currentPrices, usePricing } from './store';

/** The quotation as a sheet of paper. "Save as PDF" prints it; the print styles leave out everything else. */
export function QuoteSheet() {
  const items = useEditor((s) => s.items);
  const hall = useEditor((s) => s.hall);
  const saved = usePricing((s) => s.saved);
  const { user, current } = useAccount();
  const prices = currentPrices(saved);
  const lines = quoteLines(items, prices.rates);
  const sum = totals(lines, prices.gst);
  const business = prices.business || user?.company || 'Quotation';
  const event = current?.name ?? hall?.name ?? '';

  const print = () => {
    // the browser offers the page title as the file name
    const title = document.title;
    document.title = `Quotation ${current?.clientName || event || ''}`.trim();
    window.print();
    document.title = title;
  };

  return createPortal(
    <div className="quote-screen" role="dialog" aria-label="Quotation">
      <div className="quote-actions">
        <button onClick={print}>Save as PDF</button>
        <button onClick={() => openPriceList()}>Price list</button>
        <button onClick={() => usePricing.setState({ view: null })}>Close</button>
        <span>In the print window, choose “Save as PDF”.</span>
      </div>
      <article className="quote-sheet">
        <header>
          <div>
            <h1>{business}</h1>
            {prices.phone && <p>{prices.phone}</p>}
          </div>
          <div>
            <h2>Quotation</h2>
            <p>{new Date().toLocaleDateString('en-IN', { dateStyle: 'medium' })}</p>
          </div>
        </header>
        {(current?.clientName || event) && (
          <p>
            {current?.clientName && <>For: <strong>{current.clientName}</strong><br /></>}
            {event && <>Event: {event}</>}
          </p>
        )}
        {!saved && <p className="sample">Sample prices, not a final quotation.</p>}
        <table>
          <thead>
            <tr><th>Item</th><th>Quantity</th><th>Rate</th><th>Amount</th></tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key}>
                <td>{l.name}</td>
                <td>{l.qty}{l.unit === 'metre' ? ' m' : l.unit === 'sq m' ? ' sq m' : ''}</td>
                <td>{money(l.rate)}</td>
                <td>{money(l.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={3}>Subtotal</td><td>{money(sum.subtotal)}</td></tr>
            {prices.gst > 0 && <tr><td colSpan={3}>GST {prices.gst}%</td><td>{money(sum.tax)}</td></tr>}
            <tr className="grand"><td colSpan={3}>Total</td><td>{money(sum.total)}</td></tr>
          </tfoot>
        </table>
        {prices.terms && <p className="terms">{prices.terms}</p>}
      </article>
    </div>,
    document.body,
  );
}
