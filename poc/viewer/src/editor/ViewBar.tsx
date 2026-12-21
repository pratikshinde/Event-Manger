import { entrancePose, outsidePose, sidePose, useEditor } from '../scene/store';
import { Pop } from './Pop';
import { useUi } from '../ui';

/** one click between working daylight and how the event will look at night */
function LightButton() {
  const evening = useUi((s) => s.light === 'evening');
  return (
    <button className={`big${evening ? ' on' : ''}`} onClick={() => useUi.getState().setLight(evening ? 'day' : 'evening')} title={evening ? 'Back to daylight' : 'See it lit for an evening event'}>
      {evening ? '☀ Day' : '☾ Evening'}
    </button>
  );
}

// The strip over the 3D view. One main action, "See from a spot": click anywhere (a chair, the floor, outside the
// gate) and you are standing there looking around. "Walk in" starts at the entrance. Everything else (the side
// views, see-through walls, the saved tour) sits behind "More views".
// In the preview modes (walk, seat, tour) it turns into a small "where am I / how do I get out" bar.

const icon = { width: 17, height: 17, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const EyeIcon = () => (
  <svg {...icon}>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
const EnterIcon = () => (
  <svg {...icon}>
    <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
    <path d="M10 17l5-5-5-5" />
    <path d="M15 12H3" />
  </svg>
);

export function ViewBar() {
  const mode = useEditor((s) => s.viewMode);
  const planFocus = useEditor((s) => s.planFocus);
  const clearWalls = useEditor((s) => s.clearWalls);
  const softShadows = useUi((s) => s.softShadows);
  const spotPick = useEditor((s) => s.spotPick);
  const entrance = useEditor((s) => s.entrance);
  const hall = useEditor((s) => s.hall);
  const st = useEditor.getState;

  if (mode === 'walk' || mode === 'seat' || mode === 'tour') {
    return (
      <div className="viewbar preview">
        {mode === 'tour' ? (
          <>
            <span id="tour-label" className="tour-label" />
            <button onClick={() => st().backToDesign()}>Stop tour</button>
          </>
        ) : (
          <>
            <strong>{mode === 'walk' ? 'Walking' : 'Sitting'}</strong>
            {mode === 'seat' && <button onClick={() => st().standUp()}>Stand up</button>}
            <LightButton />
            <button className="big" onClick={() => st().backToDesign()}>Back to design</button>
          </>
        )}
      </div>
    );
  }

  const fly = (side: 'front' | 'back' | 'left' | 'right') => st().flyTo(sidePose(side), { clearWalls: true });

  return (
    <div className="viewbar simple">
      <button className={`big${spotPick ? ' on' : ''}`} onClick={() => st().setSpotPick(!spotPick)} title="Click a chair, the floor, or anywhere outside, and look around from there">
        <EyeIcon />
        {spotPick ? 'Now click a spot…' : 'See from a spot'}
      </button>
      <button className="big" onClick={() => st().setViewMode('walk')} title="Start at the entrance and walk in, as a guest would">
        <EnterIcon />
        Walk in
      </button>
      <LightButton />
      <Pop label="Views" up right>
        {(close) => (
          <>
            <div className="pop-title">Look from</div>
            <div className="pop-grid">
              <button onClick={() => (fly('front'), close())}>Front</button>
              <button onClick={() => (fly('back'), close())}>Back</button>
              <button onClick={() => (fly('left'), close())}>Left</button>
              <button onClick={() => (fly('right'), close())}>Right</button>
              <button className={mode === 'plan' ? 'on' : ''} onClick={() => (st().setViewMode(mode === 'plan' ? '3d' : 'plan'), close())}>
                From above
              </button>
              <button onClick={() => (st().flyTo(entrancePose(entrance), { clearWalls: false, dur: 1.2 }), close())}>Entrance</button>
              {hall?.model && <button onClick={() => (st().flyTo(outsidePose(hall), { clearWalls: false, dur: 1.2 }), close())}>Outside</button>}
            </div>
            {mode === 'plan' && (
              <div className="pop-grid two">
                <button className={planFocus === 'hall' ? 'on' : ''} onClick={() => st().setPlanFocus('hall')}>Hall</button>
                <button className={planFocus === 'entrance' ? 'on' : ''} onClick={() => st().setPlanFocus('entrance')}>Outside too</button>
              </div>
            )}
            <label className="inline check">
              <input type="checkbox" checked={clearWalls} onChange={(e) => st().setClearWalls(e.target.checked)} />
              See through walls
            </label>
            <label className="inline check">
              <input type="checkbox" checked={softShadows} onChange={(e) => useUi.getState().setSoftShadows(e.target.checked)} />
              Soft shadows
            </label>
          </>
        )}
      </Pop>
    </div>
  );
}
