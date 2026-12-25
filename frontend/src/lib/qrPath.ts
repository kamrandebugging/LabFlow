import qrcode from "qrcode-generator";

/** Quiet zone, in modules, that scanners expect around a code. */
const QUIET = 2;

/** One path of 1x1 squares for every dark module. */
export function qrPath(text: string): { size: number; path: string } {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  let path = "";
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (qr.isDark(row, column)) {
        path += `M${column + QUIET} ${row + QUIET}h1v1h-1z`;
      }
    }
  }
  return { size: count + QUIET * 2, path };
}
