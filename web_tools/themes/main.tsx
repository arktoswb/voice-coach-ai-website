import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/index.css";
import "../tools.css";
import "./themes.css";
import { ThemesPage } from "./ThemesPage";

// No installThemeStyles: the page writes the stylesheet of the themes being edited.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemesPage />
  </StrictMode>,
);
