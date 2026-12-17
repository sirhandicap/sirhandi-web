export function BrandLogo({ size = 46 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="relative shrink-0 overflow-hidden rounded-xl border border-gold/45 bg-navy shadow-md shadow-gold/10"
    >
      <img
        src="/logo.png"
        alt="Sir Handicap Logo"
        width={size}
        height={size}
        className="h-full w-full object-cover"
      />
    </div>
  );
}
