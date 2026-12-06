// Instant feedback while the session detail (transcript, events, recordings) loads.
export default function Loading() {
  return (
    <div className="content" aria-busy="true">
      <div className="skel" style={{ width: 260, height: 26, marginBottom: 10 }} />
      <div className="skel" style={{ width: 420, height: 14, marginBottom: 22 }} />
      <div style={{ display: "flex", gap: 16 }}>
        <div style={{ flex: 1 }}>
          <div className="skel" style={{ height: 220, marginBottom: 12 }} />
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skel" style={{ height: 48, marginBottom: 8 }} />
          ))}
        </div>
        <div className="skel" style={{ width: 280, height: 400 }} />
      </div>
    </div>
  );
}
