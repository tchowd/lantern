export function ErrorPanel({ message }: { message: string }) {
  return (
    <div className="panel">
      <div className="empty">{message}</div>
    </div>
  );
}

export function NoDataPanel() {
  return (
    <div className="panel">
      <div className="empty">No data yet. Once pageviews start arriving, they&apos;ll show up here.</div>
    </div>
  );
}
