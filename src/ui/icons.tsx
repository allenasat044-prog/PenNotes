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
  undo: <><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
  redo: <><path d="M15 14l5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>,
  trash: <><path d="M4 7h16" /><path d="M9 7V4.5h6V7" /><path d="M6.2 7l1 13h9.6l1-13" /><path d="M10 11v6M14 11v6" /></>,
  template: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8.5 8h7M8.5 12h7M8.5 16h4" /></>,
  pageAdd: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M12 12.5v5M9.5 15h5" /></>,
  pageRemove: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9.5 15h5" /></>,
  insert: <><rect x="3" y="4.5" width="18" height="15" rx="2" /><circle cx="9" cy="10" r="1.7" /><path d="M21 16l-5-5-9 8.5" /></>,
  export: <><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5" /><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" /></>,
  sidebar: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9.5 4.5v15" /></>,
  more: <><circle cx="6" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="18" cy="12" r="1.2" fill="currentColor" /></>,
  mic: <><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>,
  plus: <><circle cx="12" cy="12" r="8.5" /><path d="M12 8v8M8 12h8" /></>,
  chevUp: <><path d="M6 14l6-6 6 6" /></>,
  chevDown: <><path d="M6 10l6 6 6-6" /></>,
  gear: <><circle cx="12" cy="12" r="3.2" /><path d="M10.4 3.5h3.2l.5 2.2 1.6.9 2.1-.8 2.3 2.3-.8 2.1.9 1.6 2.2.5v3.2l-2.2.5-.9 1.6.8 2.1-2.3 2.3-2.1-.8-1.6.9-.5 2.2h-3.2l-.5-2.2-1.6-.9-2.1.8-2.3-2.3.8-2.1-.9-1.6-2.2-.5v-3.2l2.2-.5.9-1.6-.8-2.1 2.3-2.3 2.1.8 1.6-.9z" /></>,
  gallery: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 15.5l3-3.5 2.5 2.5 2-2 2 3" /><circle cx="9" cy="9" r="1.2" /></>,
  notes: <><path d="M6 3.5h9l3.5 3.5v13H6z" /><path d="M9 11h6M9 14.5h6M9 18h3.5" /></>,
  folderPlus: <><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /><path d="M12 10.5v5M9.5 13h5" /></>,
  copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></>,
  move: <><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /><path d="M9 13.5h6M12.5 11l2.5 2.5-2.5 2.5" /></>,
  stamp: <><path d="M9 14.5V12a3 3 0 1 1 6 0v2.5" /><path d="M5.5 14.5h13a1.5 1.5 0 0 1 1.5 1.5v1.5h-16V16a1.5 1.5 0 0 1 1.5-1.5z" /><path d="M5 20.5h14" /></>,
  shape: <><rect x="3.5" y="11" width="8.5" height="8.5" rx="1.5" /><circle cx="16.5" cy="8" r="4.5" /></>,
  "sh-rect": <><rect x="4" y="6" width="16" height="12" rx="1.5" /></>,
  "sh-ellipse": <><ellipse cx="12" cy="12" rx="8.5" ry="6" /></>,
  "sh-line": <><path d="M5 19L19 5" /></>,
  "sh-arrow": <><path d="M5 19L19 5M10 5h9v9" /></>,
  "sh-diamond": <><path d="M12 4l8 8-8 8-8-8z" /></>,
  "sh-triangle": <><path d="M12 5l8.5 14h-17z" /></>,
  "sh-star": <><path d="M12 3.8l2.5 5.3 5.8.8-4.2 4.1 1 5.8-5.1-2.8-5.1 2.8 1-5.8-4.2-4.1 5.8-.8z" /></>,
  expand: <><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></>,
  shrink: <><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></>,
};
export type IconName = keyof typeof P;
export const hasIcon = (n: string): n is IconName => n in P;
export default function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg className="ico-svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{P[name]}</svg>;
}
