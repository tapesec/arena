// A coin of the arena: its money, in the shop and at the end of a round.
export function Coin() {
  return (
    <svg className="ec-coin" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="15" fill="#8a5a14" />
      <circle cx="16" cy="15" r="14" fill="#f3c04a" />
      <circle cx="16" cy="15" r="10.5" fill="none" stroke="#b27a1e" strokeWidth="1.6" />
      <path d="M16 6.5 18 13l6.500 2-6.500 2-2 6.500-2-6.500-6.500-2 6.500-2z" fill="#9a6415" />
    </svg>
  );
}
