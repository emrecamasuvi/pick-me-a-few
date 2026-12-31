const shapes = {
  shuffle: <path d="M3 6h2c5 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 3.6-2.1 5-4m4-5c1.5-2 2.5-3 4-3h3m-3-3 3 3-3 3" />,
  arrow: <path d="M4 12h16m-7-7 7 7-7 7" />,
  down: <path d="m6 9 6 6 6-6" />,
  external: <path d="M6 18 18 6M7 6h11v11" />,
  back: <path d="M20 12H4m7 7-7-7 7-7" />,
  close: <path d="M5 5l14 14M19 5 5 19" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M9.3 9a2.8 2.8 0 1 1 4.4 2.3Q12 12.3 12 13.5m0 3.25v.05" />
    </>
  ),
  play: <path d="M7.5 4.7 19 12 7.5 19.3z" fill="currentColor" />,
  link: <path d="m9 15 6-6m-4.5-.5 2.5-2.6a4.5 4.5 0 0 1 6.4 6.4L17 14.8m-3.5.7L11 18.1a4.5 4.5 0 0 1-6.4-6.4L7 9.2" />,
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="3" />
      <path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3" />
    </>
  ),
};

export default function Icon({ name }: { name: keyof typeof shapes }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {shapes[name]}
    </svg>
  );
}
