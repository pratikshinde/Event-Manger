import { useScan } from '../scan/scanStore';
import { dropPhotoScan, showPhotoScan, usePhotoScan } from './photoScan';

/** Where the photo scan of the real room is up to, and the switch between it and the plain hall. */
export function PhotoScanBar() {
  const { status, seconds, turn, error } = usePhotoScan();
  const shown = useScan((s) => s.file !== null);
  if (status === 'idle') return null;
  return (
    <div className="photo-scan" role="status">
      {status === 'building' && <span>Scanning your real room… {Math.floor(seconds / 60)} min. You can keep designing.</span>}
      {status === 'failed' && <span>{error}</span>}
      {status === 'loading' && <span>Loading your room…</span>}
      {status === 'ready' &&
        (turn === null ? (
          <span>Your room is scanned. Build the design to see it inside.</span>
        ) : shown ? (
          <button onClick={() => useScan.getState().remove()}>Show the plain hall</button>
        ) : (
          <button onClick={() => void showPhotoScan()}>Show my real room</button>
        ))}
      {status === 'ready' && error && <span>{error}</span>}
      <button onClick={() => (status === 'building' && !confirm('Stop making the photo scan?') ? null : dropPhotoScan())} aria-label="Dismiss the photo scan">✕</button>
    </div>
  );
}
