// The index of the web tools: one link per tool in configs/web_tools/web_tools.json.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { config } from "../src/core/config";
import { text } from "../src/core/text";
import "../src/styles/base.css";
import "./tools.css";

function ToolsIndex() {
  return (
    <main className="tools-index">
      <h1>{text("web_tools.title")}</h1>
      <p>{text("web_tools.intro")}</p>
      <ul className="tools-list">
        {config["web_tools/web_tools.json"].tools.map((tool) => (
          <li key={tool}>
            <a href={`./${tool}/`}>
              <strong>{text(`web_tools.${tool}.title`)}</strong>
              <span>{text(`web_tools.${tool}.description`)}</span>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToolsIndex />
  </StrictMode>,
);
