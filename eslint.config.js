import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "dist-web-tools", "node_modules"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx,js}"],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.browser, ...globals.node } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Code reads configs/ only through src/core/config.ts (CLAUDE.md).
      "no-restricted-syntax": [
        "error",
        {
          selector: "ImportDeclaration[source.value=/configs\\//]",
          message: "Read configs through src/core/config.ts.",
        },
      ],
    },
  },
);
