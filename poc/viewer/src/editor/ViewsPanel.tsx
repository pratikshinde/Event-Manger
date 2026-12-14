import { useEditor } from '../scene/store';

// Saved views double as the guided tour: they play in this order, from the entrance to the stage.
// Closed by default: most managers only need "See from a spot", and the tour is an extra for the customer meeting.
export function ViewsPanel() {
  const views = useEditor((s) => s.views);
  const mode = useEditor((s) => s.viewMode);
  const st = useEditor.getState;

  return (
    <details className="fold">
      <summary>Guided tour (optional) · {views.length} stops</summary>
      <p className="muted">Look from where you want a stop, then save it. The tour plays the stops in this order, so go from the entrance to the stage.</p>
      <ul className="views">
        {views.map((v, i) => (
          <li key={v.id}>
            <span className="n">{i + 1}</span>
            <input value={v.name} onChange={(e) => st().renameView(v.id, e.target.value)} aria-label={`Name of stop ${i + 1}`} />
            <button title="Look from here" onClick={() => st().flyTo({ pos: v.pos, target: v.target })}>Go</button>
            <button title="Earlier in the tour" disabled={i === 0} onClick={() => st().moveView(v.id, -1)}>↑</button>
            <button title="Later in the tour" disabled={i === views.length - 1} onClick={() => st().moveView(v.id, 1)}>↓</button>
            <button className="danger" title="Remove this stop" onClick={() => st().removeView(v.id)}>×</button>
          </li>
        ))}
      </ul>
      <div className="row tight">
        <button onClick={() => st().addView()} title="Saves where the camera is now as a tour stop">Save this view as a stop</button>
        <button onClick={() => st().setViewMode('tour')} disabled={!views.length || mode === 'tour'}>▶ Play tour</button>
      </div>
    </details>
  );
}
