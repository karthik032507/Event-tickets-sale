import { useMemo } from "react";
import { categoryOf } from "../lib/categories.js";

// Events have no uploaded images, so every event gets generated poster art: the category picks the
// colours and the motif, the event id seeds the randomness, so the same event always looks the same.

function seeded(text) {
  let h = 1779033703;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function motif(category, rnd, [a, b, c]) {
  const cx = 60 + rnd() * 180;
  const cy = 60 + rnd() * 200;
  switch (category) {
    case "music": // sound rings
      return Array.from({ length: 9 }, (_, i) => (
        <circle key={i} cx={cx} cy={cy} r={22 + i * 26} fill="none" stroke={i % 2 ? c : "#fff"} strokeOpacity={0.5 - i * 0.04} strokeWidth={i % 3 === 0 ? 6 : 2} />
      ));
    case "sports": // speed stripes
      return Array.from({ length: 10 }, (_, i) => (
        <rect key={i} x={-200 + i * 70 + rnd() * 20} y={-40} width={18 + rnd() * 22} height={520} fill={i % 3 ? "#fff" : c} opacity={0.12 + rnd() * 0.18} transform="rotate(28 150 200)" />
      ));
    case "festival": // sunburst
      return Array.from({ length: 18 }, (_, i) => {
        const angle = (i / 18) * Math.PI * 2;
        const x = cx + Math.cos(angle) * 420;
        const y = cy + Math.sin(angle) * 420;
        return <polygon key={i} points={`${cx},${cy} ${x},${y} ${cx + Math.cos(angle + 0.12) * 420},${cy + Math.sin(angle + 0.12) * 420}`} fill={i % 2 ? c : "#fff"} opacity={0.16} />;
      });
    case "theatre": // stage arches
      return Array.from({ length: 6 }, (_, i) => (
        <path key={i} d={`M ${20 + i * 22} 420 V ${200 - i * 18} A ${130 - i * 22} ${130 - i * 22} 0 0 1 ${280 - i * 22} ${200 - i * 18} V 420`} fill="none" stroke={i % 2 ? c : "#fff"} strokeOpacity={0.35} strokeWidth={i === 0 ? 8 : 3} />
      ));
    case "comedy": // confetti
      return Array.from({ length: 34 }, (_, i) => (
        <circle key={i} cx={rnd() * 300} cy={rnd() * 400} r={4 + rnd() * 22} fill={[a, c, "#fff"][i % 3]} opacity={0.2 + rnd() * 0.45} />
      ));
    default: // grid
      return Array.from({ length: 12 }, (_, i) => (
        <line key={i} x1={i * 28} y1={0} x2={i * 28 - 120} y2={400} stroke="#fff" strokeOpacity={0.12} strokeWidth={2} />
      ));
  }
}

// variant "card": title over the art (a real poster). "plain": art only (backgrounds, thumbnails).
export function Poster({ event, variant = "card", className = "" }) {
  const cat = categoryOf(event.category);
  const art = useMemo(() => {
    const rnd = seeded(String(event._id ?? event.title));
    const [a, b, c] = cat.colors;
    return { a, b, c, angle: Math.floor(rnd() * 360), shapes: motif(event.category, rnd, cat.colors), glowX: 30 + rnd() * 240, glowY: 40 + rnd() * 200 };
  }, [event._id, event.title, event.category, cat]);
  const id = `p${String(event._id ?? event.title).replace(/\W/g, "")}`;

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-bg`} gradientTransform={`rotate(${art.angle} .5 .5)`}>
            <stop offset="0" stopColor={art.a} />
            <stop offset="1" stopColor={art.b} />
          </linearGradient>
          <radialGradient id={`${id}-glow`}>
            <stop offset="0" stopColor={art.c} stopOpacity="0.9" />
            <stop offset="1" stopColor={art.c} stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="300" height="400" fill={`url(#${id}-bg)`} />
        <circle cx={art.glowX} cy={art.glowY} r="170" fill={`url(#${id}-glow)`} />
        {art.shapes}
      </svg>
      <div className="absolute inset-0 bg-[radial-gradient(transparent_0,rgb(0_0_0/0.25)_100%)]" />
      {variant === "card" && (
        <>
          <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
          <span className="absolute top-3 left-3 rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-white/90 uppercase backdrop-blur">
            {cat.icon} {cat.label}
          </span>
          <p className="absolute inset-x-4 bottom-4 font-display text-xl leading-tight font-bold text-white drop-shadow sm:text-2xl">{event.title}</p>
        </>
      )}
    </div>
  );
}
