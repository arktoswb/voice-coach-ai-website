import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LiveApp } from "./app/LiveApp";
import { installThemeStyles } from "./theme/themes";
import "./styles/index.css";

installThemeStyles();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LiveApp />
  </StrictMode>,
);
