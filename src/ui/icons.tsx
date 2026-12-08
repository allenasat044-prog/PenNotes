/** Toolbar icons: original line icons (24 x 24, drawn with currentColor so they follow the light/dark theme).
 *  To use different artwork, replace the markup of an entry below; nothing else needs to change. */
const P: Record<string, JSX.Element> = {
  pen: <><path d="M4 20l1.2-4.4L16.6 4.2a2.1 2.1 0 0 1 3 3L8.2 18.8z" /><path d="M14.6 6.2l3 3" /></>,
  highlighter: <><path d="M14.8 4.6l4.6 4.6-7.6 7.6H7.2v-4.6z" /><path d="M7.2 12.2l4.6 4.6" /><path d="M4 21h10" strokeWidth="2.6" opacity=".55" /></>,
  eraser: <><path d="M5.4 14.6l8.2-8.2a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8l-7.1 7.1H8.1z" /><path d="M10 10.2l5 5" /><path d="M9 20h11" /></>,
  laser: <><circle cx="12" cy="12" r="3" fill="currentColor" /><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2.1 2.1M15.9 15.9L18 18M18 6l-2.1 2.1M8.1 15.9L6 18" /></>,
  lasso: <><ellipse cx="12" cy="10" rx="8" ry="5.8" strokeDasharray="3 2.6" /><path d="M9.2 15.4c-1.2 2-1 3.6 1 4.6" /></>,
  text: <><path d="M5 7V4.5h14V7M12 4.5v15M9 19.5h6" /></>,
  listen: <><path d="M4 10v4h3.2l5 4V6l-5 4z" /><path d="M16 9.2a4 4 0 0 1 0 5.6M18.6 6.6a7.6 7.6 0 0 1 0 10.8" /></>,
  expand: <><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></>,
  shrink: <><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></>,
};
export type IconName = keyof typeof P;
export const hasIcon = (n: string): n is IconName => n in P;
export default function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg className="ico-svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{P[name]}</svg>;
}
