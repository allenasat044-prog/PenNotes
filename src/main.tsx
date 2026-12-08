import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { applyTheme } from "./prefs";
applyTheme(); // before the first paint, so there is no flash of the wrong theme
createRoot(document.getElementById("root")!).render(<App />);
