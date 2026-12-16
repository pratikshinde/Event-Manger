import { getDecor, type ParamSpec } from '../decor/registry';
import { money } from '../decor/util';
import { useEditor } from '../scene/store';
import { seatPositions } from '../present/stops';
import { useUi } from '../ui';

function ParamControl({ spec, value, onChange }: { spec: ParamSpec; value: number | string; onChange: (v: number | string) => void }) {
  if (spec.kind === 'number') {
    const v = Number(value);
    return (
      <label className="field">
        <span>{spec.label}</span>
        <input type="range" min={spec.min} max={spec.max} step={spec.step} value={v} onChange={(e) => onChange(Number(e.target.value))} />
        <output>
          {Number.isInteger(spec.step) ? v : v.toFixed(2)}
          {spec.unit ?? ''}
        </output>
      </label>
    );
  }
  if (spec.kind === 'color') {
    return (
      <label className="field">
        <span>{spec.label}</span>
        <input type="color" value={String(value)} onChange={(e) => onChange(e.target.value)} />
        <output>{String(value)}</output>
      </label>
    );
  }
  if (spec.kind === 'text') {
    return (
      <label className="field wide">
        <span>{spec.label}</span>
        <input type="text" maxLength={40} value={String(value)} onChange={(e) => onChange(e.target.value)} />
      </label>
    );
  }
  return (
    <label className="field">
      <span>{spec.label}</span>
      <select value={String(value)} onChange={(e) => onChange(e.target.value)}>
        {spec.options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}

export function Inspector() {
  const items = useEditor((s) => s.items);
  const selectedId = useEditor((s) => s.selectedId);
  const update = useEditor((s) => s.update);
  const updateParam = useEditor((s) => s.updateParam);
  const remove = useEditor((s) => s.remove);
  const duplicate = useEditor((s) => s.duplicate);
  const select = useEditor((s) => s.select);

  const gizmo = useEditor((s) => s.gizmo);
  const setGizmo = useEditor((s) => s.setGizmo);
  const item = items.find((i) => i.id === selectedId);
  const type = item ? getDecor(item.typeId) : undefined;

  const quotes = items.map((i) => {
    const t = getDecor(i.typeId);
    const lines = t ? t.quote(i) : [];
    return { item: i, type: t, lines, total: lines.reduce((s, l) => s + l.amount, 0) };
  });
  const grand = quotes.reduce((s, q) => s + q.total, 0);

  const seats = item ? 0 : seatPositions(items).length;
  const close = () => (select(null), useUi.getState().set({ list: false }));

  return (
    <aside className="inspector">
      <div className="panel-head">
        <h2>{item && type ? type.name : 'Items and price'}</h2>
        <button onClick={close} aria-label="Close panel">✕</button>
      </div>
      {item && type ? (
        <>
          <p className="muted">{type.summary(item)}</p>
          <div className="seg">
            <button className={gizmo === 'translate' ? 'on' : ''} onClick={() => setGizmo('translate')}>Move (W)</button>
            <button className={gizmo === 'rotate' ? 'on' : ''} onClick={() => setGizmo('rotate')}>Rotate (E)</button>
          </div>
          <h3>Style</h3>
          <div className="group">
            {type.params.map((p) => (
              <ParamControl key={p.key} spec={p} value={item.params[p.key] ?? p.default} onChange={(v) => updateParam(item.id, p.key, v)} />
            ))}
          </div>
          <div className="row">
            <button onClick={() => duplicate(item.id)}>Duplicate</button>
            <button className="danger" onClick={() => remove(item.id)}>Delete</button>
          </div>
          <details className="fold">
            <summary>Exact position and size</summary>
          <div className="group">
            <label className="field">
              <span>Position X</span>
              <input type="number" step={0.25} value={Number(item.pos[0].toFixed(2))} onChange={(e) => update(item.id, { pos: [Number(e.target.value), item.pos[1]] }, `x:${item.id}`)} />
              <output>m</output>
            </label>
            <label className="field">
              <span>Position Z</span>
              <input type="number" step={0.25} value={Number(item.pos[1].toFixed(2))} onChange={(e) => update(item.id, { pos: [item.pos[0], Number(e.target.value)] }, `z:${item.id}`)} />
              <output>m</output>
            </label>
            <label className="field">
              <span>Rotation</span>
              <input type="range" min={-180} max={180} step={5} value={Math.round((item.rotY * 180) / Math.PI)} onChange={(e) => update(item.id, { rotY: (Number(e.target.value) * Math.PI) / 180 }, `r:${item.id}`)} />
              <output>{Math.round((item.rotY * 180) / Math.PI)}°</output>
            </label>
            {type.placement !== 'point' && (
              <label className="field">
                <span>{type.placement === 'line' ? 'Length' : 'Width'}</span>
                <input type="range" min={1} max={30} step={0.25} value={item.span[0]} onChange={(e) => update(item.id, { span: [Number(e.target.value), item.span[1]] }, `sl:${item.id}`)} />
                <output>{item.span[0].toFixed(1)} m</output>
              </label>
            )}
            {type.placement === 'area' && (
              <label className="field">
                <span>Depth</span>
                <input type="range" min={1} max={20} step={0.25} value={item.span[1]} onChange={(e) => update(item.id, { span: [item.span[0], Number(e.target.value)] }, `sd:${item.id}`)} />
                <output>{item.span[1].toFixed(1)} m</output>
              </label>
            )}
          </div>
          </details>
        </>
      ) : (
        <>
          {seats > 0 && <p className="muted">Chairs in the design: {seats}</p>}
          <h3>Estimate (demo prices)</h3>
      {quotes.length === 0 && <p className="muted">Nothing placed yet.</p>}
      <ul className="quote">
        {quotes.map((q) => (
          <li key={q.item.id} className={q.item.id === selectedId ? 'on' : ''} onClick={() => select(q.item.id)}>
            <span>{q.type?.name ?? q.item.typeId}</span>
            <span>{money(q.total)}</span>
          </li>
        ))}
      </ul>
      <div className="total">
        <span>Total</span>
        <strong>{money(grand)}</strong>
      </div>
        </>
      )}
    </aside>
  );
}
