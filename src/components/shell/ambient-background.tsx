export function AmbientBackground() {
  return (
    <div className="ambient-background" aria-hidden="true">
      <span className="ambient-background__glow ambient-background__glow--primary" />
      <span className="ambient-background__glow ambient-background__glow--secondary" />
      <span className="ambient-background__veil" />
    </div>
  );
}
