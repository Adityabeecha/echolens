export function Logo({ size = 28, live = false, title = "EchoLens", decorative = false }: {
  size?: number; live?: boolean; title?: string; decorative?: boolean;
}) {
  return <svg width={size} height={size} viewBox="0 0 34 34" className={`el-logo${live ? " is-live" : ""}`}
    role={decorative ? undefined : "img"} aria-hidden={decorative || undefined}
    aria-label={decorative ? undefined : live ? `${title} — investigating now` : title}>
    <path fill="currentColor" d="M10 10V4a3 3 0 0 1 3-3h4c9 0 16 7 16 16v4a3 3 0 0 1-3 3h-6v-7a7 7 0 0 0-7-7Z"/>
    <path className="el-logo__echo" fill="currentColor" d="M24 24v6a3 3 0 0 1-3 3h-4C8 33 1 26 1 17v-4a3 3 0 0 1 3-3h6v7a7 7 0 0 0 7 7Z"/>
  </svg>;
}
export function LogoLockup({ size = 28, live = false, subtitle }: { size?: number; live?: boolean; subtitle?: string }) {
  return <span className="el-logo-lockup"><Logo size={size} live={live} decorative />
    <span className="el-logo-lockup__text"><span className="el-logo-lockup__name">EchoLens</span>
      {subtitle && <span className="el-logo-lockup__sub">{subtitle}</span>}</span></span>;
}
