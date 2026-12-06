// Instant feedback while the sessions page streams in.
export default function Loading() {
  return (
    <div className="content" aria-busy="true">
      <div className="skel" style={{ width: 140, height: 26, marginBottom: 10 }} />
      <div className="skel" style={{ width: 380, height: 14, marginBottom: 22 }} />
      <div className="skel" style={{ height: 72, marginBottom: 18 }} />
      <div className="skel" style={{ height: 36, marginBottom: 10 }} />
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className="skel" style={{ height: 38, marginBottom: 6 }} />
      ))}
    </div>
  );
}
