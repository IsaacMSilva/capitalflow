/** Marca: uma curva de crescimento que vira seta, dentro de um selo de moeda. */
export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className={`logo ${light ? 'logo-light' : ''}`}>
      <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="var(--forest)" />
        <circle cx="16" cy="16" r="11.5" fill="none" stroke="var(--gold)" strokeWidth="1.4" strokeDasharray="2 2.2" />
        <path d="M8.5 21.5c3.5 0 5-1.5 6.5-4.5s3-6 8-6.5" fill="none" stroke="var(--gold)" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M19.5 9.6l3.6.9-1.2 3.4" fill="none" stroke="var(--gold)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="logo-word">capital<b>flow</b></span>
    </span>
  );
}
