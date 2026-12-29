export function Identicon({ seed, label }: { seed: string; label: string }) {
  const hues = [198, 210, 186, 222];
  const n = seed.toLowerCase().split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const hue = hues[n % hues.length];
  return (
    <div
      className="identicon"
      style={{
        background: `linear-gradient(145deg, hsl(${hue} 80% 42%), hsl(${hue + 24} 70% 22%))`,
      }}
      aria-hidden="true"
    >
      {label.slice(0, 2).toUpperCase()}
    </div>
  );
}
