import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LiveApp } from "./app/LiveApp";
import { ReplayPage } from "./replay/ReplayPage";
import { installThemeStyles } from "./theme/themes";
import "./styles/index.css";

installThemeStyles();

// /replay plays a recorded session; every other path is the live app.
const isReplay = window.location.pathname.replace(/\/+$/, "") === "/replay";

createRoot(document.getElementById("root")!).render(<StrictMode>{isReplay ? <ReplayPage /> : <LiveApp />}</StrictMode>);
