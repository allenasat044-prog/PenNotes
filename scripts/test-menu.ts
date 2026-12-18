// Run: npx tsx scripts/test-menu.ts   (pop-up menu placement and arrow-key movement)
import { clampMenu, stepIndex } from "../src/ui/menuPos";
let fails = 0; const ok = (c: unknown, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
ok(JSON.stringify(clampMenu(100, 80, 230, 300, 1000, 800)) === JSON.stringify({ x: 100, y: 80 }), "a menu that fits opens exactly where it was asked to");
ok(clampMenu(950, 80, 230, 300, 1000, 800).x === 1000 - 230 - 8, "near the right edge it slides left to stay on screen");
ok(clampMenu(100, 700, 230, 300, 1000, 800).y === 800 - 300 - 8, "near the bottom it slides up to stay on screen");
ok(clampMenu(-50, -20, 230, 300, 1000, 800).x === 8 && clampMenu(-50, -20, 230, 300, 1000, 800).y === 8, "never past the top-left corner");
const tooBig = clampMenu(500, 500, 400, 900, 300, 600);
ok(tooBig.x === 8 && tooBig.y === 8, "a menu bigger than the window pins to the top-left margin");
const items = [{}, { disabled: true }, {}, {}];
ok(stepIndex(-1, 1, items) === 0 && stepIndex(0, 1, items) === 2 && stepIndex(3, 1, items) === 0, "arrow down: first item, skips disabled ones, wraps round");
ok(stepIndex(-1, -1, items) === 3 && stepIndex(2, -1, items) === 0 && stepIndex(0, -1, items) === 3, "arrow up: starts from the last item, skips disabled ones, wraps round");
ok(stepIndex(-1, 1, []) === -1 && stepIndex(1, 1, [{ disabled: true }, { disabled: true }]) === 1, "empty or all-disabled menus stay put");
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
