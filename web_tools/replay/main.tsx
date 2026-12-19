import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installThemeStyles } from "../../src/theme/themes";
import "../../src/styles/index.css";
import "../tools.css";
import "./replay.css";
import { ReplayPage } from "./ReplayPage";

installThemeStyles();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ReplayPage />
  </StrictMode>,
);
