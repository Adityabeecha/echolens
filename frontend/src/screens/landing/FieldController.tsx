import { useId } from "react";

export type TerminalState = "READY" | "RECOVERY" | "INVITE" | "INIT ADMIN" | "VERIFIED"
  | "TOKEN ERR" | "CHECKING" | "SENDING" | "SAVING" | "REQUESTED" | "RETRY" | "OFFLINE";

// Five LED columns per glyph, least significant bit at the top. Drawing
// this small alphabet keeps the physical display independent of web fonts.
const glyphs: Record<string,number[]> = {
  " ": [0,0,0], "-":[8,8,8,8,8], "/":[64,48,8,6,1],
  "0":[62,81,73,69,62], "1":[0,66,127,64,0],
  A:[126,9,9,9,126], B:[127,73,73,73,54], C:[62,65,65,65,34], D:[127,65,65,34,28],
  E:[127,73,73,73,65], F:[127,9,9,9,1], G:[62,65,73,73,122], H:[127,8,8,8,127],
  I:[0,65,127,65,0], K:[127,8,20,34,65], L:[127,64,64,64,64], M:[127,2,12,2,127],
  N:[127,4,8,16,127], O:[62,65,65,65,62], P:[127,9,9,9,6], Q:[62,65,81,33,94],
  R:[127,9,25,41,70], S:[70,73,73,73,49], T:[1,1,127,1,1], U:[63,64,64,64,63],
  V:[31,32,64,32,31], Y:[7,8,112,8,7],
};

function lettering(state: TerminalState) {
  const columns = [..."EL-01 // " + state].flatMap(char => [...glyphs[char], 0]);
  const pitch = Math.min(7, 550 / (columns.length - 1));
  const cells: string[] = [];
  columns.forEach((bits, x) => {
    for (let y=0; y<7; y++) {
      if (bits & (1 << y)) cells.push(`M${x * pitch} ${y * 7}h${pitch * .85}v6h-${pitch * .85}Z`);
    }
  });
  return { path: cells.join(""), x: -pitch * (columns.length - 1) / 2 };
}

export function FieldController({ state }: { state: TerminalState }) {
  const glass = useId();
  const { path, x } = lettering(state);
  // The viewport is the controller photo's native coordinate system. The
  // entire readout scales with the photograph, including at phone widths.
  return <svg className="terminal-art" viewBox="0 0 1448 1086" aria-hidden="true" data-readout={state}>
    <image width="1448" height="1086" href="/field-controller.webp" />
    <defs>
      <linearGradient id={glass} x1="0" y1="1" x2="1" y2="0">
        <stop stopColor="#343335" />
        <stop offset=".24" stopColor="#29282a" />
        <stop offset=".32" stopColor="#100f11" />
        <stop offset=".88" stopColor="#0e0d0f" />
        <stop offset="1" stopColor="#070708" />
      </linearGradient>
    </defs>
    <path fill={`url(#${glass})`} d="M686 724 L1141 410 C1196 376 1270 441 1212 479 L759 793 C700 827 630 761 686 724Z" />
    <g transform="matrix(.822 -.569 .749 .663 950 600)">
      <path key={state} className="terminal-led" transform={`translate(${x} -24)`} d={path} />
    </g>
  </svg>;
}
