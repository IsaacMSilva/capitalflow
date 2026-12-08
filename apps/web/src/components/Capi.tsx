export type CapiMood = 'idle' | 'wave' | 'talk' | 'happy' | 'think';

/**
 * A Capi: uma capivara (o bicho mais tranquilo do Brasil) que equilibra uma moeda na cabeça.
 * Desenho em SVG puro; as animações ficam no CSS e respeitam "reduzir movimento".
 */
export function Capi({ size = 80, mood = 'idle', className = '' }: { size?: number; mood?: CapiMood; className?: string }) {
  const happy = mood === 'happy';
  return (
    <svg className={`capi capi-${mood} ${className}`} width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      <ellipse className="capi-shadow" cx="60" cy="114" rx="34" ry="4" />
      <g className="capi-bob">
        {/* corpo */}
        <path d="M18 104c0-24 18-38 42-38s42 14 42 38c0 6-4 9-10 9H28c-6 0-10-3-10-9z" fill="var(--capi-fur)" />
        <path d="M42 112c0-10 8-16 18-16s18 6 18 16z" fill="var(--capi-belly)" />
        {/* patas */}
        <ellipse cx="38" cy="111" rx="9" ry="5" fill="var(--capi-dark)" />
        <g className="capi-paw">
          <ellipse cx="82" cy="111" rx="9" ry="5" fill="var(--capi-dark)" />
        </g>
        {/* orelhas */}
        <g className="capi-ear capi-ear-l"><ellipse cx="35" cy="27" rx="7" ry="6" fill="var(--capi-dark)" /></g>
        <g className="capi-ear capi-ear-r"><ellipse cx="85" cy="27" rx="7" ry="6" fill="var(--capi-dark)" /></g>
        {/* cabeça e focinho largo */}
        <rect x="27" y="24" width="66" height="60" rx="27" fill="var(--capi-fur-light)" />
        <rect x="35" y="54" width="50" height="30" rx="15" fill="var(--capi-fur)" />
        <ellipse cx="50" cy="63" rx="3.2" ry="2.4" fill="var(--capi-ink)" />
        <ellipse cx="70" cy="63" rx="3.2" ry="2.4" fill="var(--capi-ink)" />
        <path className="capi-mouth" d="M53 74q7 5 14 0" fill="none" stroke="var(--capi-ink)" strokeWidth="2.4" strokeLinecap="round" />
        <ellipse className="capi-talk" cx="60" cy="75" rx="4" ry="2.6" fill="var(--capi-ink)" />
        {/* bochechas */}
        <ellipse cx="34" cy="58" rx="5" ry="3.2" fill="#f08a6c" opacity="0.45" />
        <ellipse cx="86" cy="58" rx="5" ry="3.2" fill="#f08a6c" opacity="0.45" />
        {/* olhos */}
        {happy ? (
          <>
            <path d="M39 45q5-6 10 0" fill="none" stroke="var(--capi-ink)" strokeWidth="2.8" strokeLinecap="round" />
            <path d="M71 45q5-6 10 0" fill="none" stroke="var(--capi-ink)" strokeWidth="2.8" strokeLinecap="round" />
          </>
        ) : (
          <g className="capi-eyes">
            <ellipse cx="44" cy="44" rx="4" ry="4.6" fill="var(--capi-ink)" />
            <ellipse cx="76" cy="44" rx="4" ry="4.6" fill="var(--capi-ink)" />
            <circle cx="45.4" cy="42.4" r="1.3" fill="#fff" />
            <circle cx="77.4" cy="42.4" r="1.3" fill="#fff" />
          </g>
        )}
        {/* moeda equilibrada na cabeça */}
        <g className="capi-coin">
          <ellipse cx="60" cy="16" rx="11" ry="11" fill="var(--gold)" />
          <ellipse cx="60" cy="16" rx="7.6" ry="7.6" fill="none" stroke="var(--gold-deep)" strokeWidth="1.6" />
          <path d="M62.6 12.4c-.8-.9-2-1.4-3.2-1.2-1.6.2-2.6 1.2-2.4 2.4.3 2.6 5.6 1.4 5.8 4.2.1 1.3-1 2.4-2.8 2.5-1.3.1-2.6-.4-3.4-1.4M60 9.4v1.6M60 20.4v1.8"
            fill="none" stroke="var(--gold-deep)" strokeWidth="1.5" strokeLinecap="round" />
        </g>
        {/* pata acenando */}
        <g className="capi-wave-paw">
          <ellipse cx="100" cy="70" rx="7" ry="9" fill="var(--capi-dark)" />
        </g>
      </g>
    </svg>
  );
}
