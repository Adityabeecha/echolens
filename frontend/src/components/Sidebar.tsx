import { Screen } from "../nav";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { useMediaQuery } from "../hooks";

const ITEMS: { key: Screen; label: string; icon: string }[] = [
  { key: "today", label: "Today", icon:"calendar" },
  { key: "cases", label: "Problems", icon:"warning" },
  { key: "plan", label: "Plan", icon:"clipboard" },
  { key: "intelligence", label: "Learned", icon:"book" },
  { key: "sources", label: "Sources", icon:"database" },
  { key: "settings", label: "Settings", icon:"settings" },
];
export function Sidebar({ screen, go, onLogo, onMore, moreOpen, onLogout, guest }: {
  screen: Screen; go: (screen: Screen) => void; onLogo: () => void; onMore: () => void; moreOpen: boolean;
  guest: boolean; onLogout: () => void;
}) {
  const current = screen === "case" ? "cases" : ["patterns", "memory"].includes(screen) ? "intelligence" : screen;
  const mobile = useMediaQuery("(max-width: 767px)");
  const items = mobile ? ITEMS.slice(0,3) : ITEMS;
  return <nav className={mobile ? "el-bottom-nav" : "instrument-rail"} aria-label="Main navigation">
    {!mobile && <button className="rail-brand" onClick={onLogo} aria-label="EchoLens home"><Logo size={34} decorative /></button>}
    {items.map(item => <button key={item.key} type="button" data-tour={item.key}
      aria-current={current === item.key ? "page" : undefined} onClick={() => go(item.key)}>
      <Icon name={item.icon} size={mobile ? 19 : 24} />{item.label}
    </button>)}
    {mobile ? <>
      <button type="button" onClick={() => go("ask")} aria-current={current === "ask" ? "page" : undefined}>
        <Icon name="ask" size={19} />Ask</button>
      <button type="button" onClick={onMore} aria-expanded={moreOpen} aria-controls="el-workspace-menu"
        aria-current={!items.some(i => i.key === current) && current !== "ask" ? "page" : undefined}>
        <Icon name="more" size={19} />More</button>
    </> : <>
      <span className="rail-model" aria-hidden="true">ECHO-01<br />v2.4</span>
      <button className="rail-exit" onClick={guest ? onLogo : onLogout} aria-label={guest ? "Exit demo" : "Sign out"}>
        <Icon name="power" size={21} /></button>
    </>}
  </nav>;
}
