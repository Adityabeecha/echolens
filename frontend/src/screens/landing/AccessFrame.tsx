import { ReactNode } from "react";
import { Icon } from "../../components/Icon";
import { FieldController, type TerminalState } from "./FieldController";

interface AccessProps {
  state: TerminalState;
  children: ReactNode;
  themeToggle?: ReactNode;
  onClose?: () => void;
  demo?: boolean;
}

export function AccessFrame({ children, state, onClose, demo, themeToggle }: AccessProps) {
  const failed = state === "TOKEN ERR" || state === "RETRY" || state === "OFFLINE";
  return <div className="access-frame" data-state={state}>
    <header>
      <span><b>EchoLens®</b> [Access portal]</span>
      <span className="access-state"><i className="led" /> [Status // {failed ? "Error · " : ""}{state}]</span>
      <div className="access-tools"><span>{state === "INVITE" ? "Sys-04 // Request access" : "Sys-01 // Field terminal"}</span>{themeToggle}</div>
    </header>
    <aside>
      <FieldController state={state} />
      <i className="terminal-ticks" aria-hidden />
      <div className="terminal-caption">
        <b className="terminal-brand">EchoLens // Field access {demo && "· Demo available"}</b>
        <b className="terminal-readout" role="status" aria-atomic="true">EL-01 // {state}</b>
        <small>Hardware interface · Rotary encoder key-01</small>
        <div className="terminal-serial"><span>Model EL-01</span><span>Spec. TE-B01</span><span>Optical transceiver</span></div>
      </div>
    </aside>
    <div className="el-login-form">
      <div className="el-login-form-content">{children}</div>
      <small>Access protocol // © 2026 EchoLens</small>
    </div>
    {onClose && <button type="button" className="access-close" onClick={onClose} aria-label="Close sign-in"><Icon name="close" size={18}/></button>}
  </div>
}
