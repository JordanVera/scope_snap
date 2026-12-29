import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/.expo/**",
      "**/dist/**",
      "**/src/generated/**",
      "**/.trigger/**",
      "apps/mobile/src/uniwind-types.d.ts",
      "pnpm-lock.yaml",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: [
      "scripts/**/*.mjs",
      "apps/worker/dev.mjs",
      "apps/mobile/babel.config.js",
      "apps/mobile/metro.config.js",
    ],
    languageOptions: {
      globals: {
        __dirname: "readonly",
        console: "readonly",
        module: "readonly",
        process: "readonly",
        require: "readonly",
        setInterval: "readonly",
      },
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    files: ["apps/mobile/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@scopesnap/db",
              message: "The phone cannot import Prisma or the database package.",
            },
            {
              name: "@scopesnap/storage",
              message:
                "The phone receives presigned URLs. It does not import object storage credentials.",
            },
            {
              name: "@scopesnap/ai",
              message: "The phone does not call models or hold provider keys.",
            },
            {
              name: "@scopesnap/estimating",
              message:
                "Money is calculated on the server. The phone displays decimal strings.",
            },
            {
              name: "@scopesnap/api",
              message:
                'Import AppRouter as a type only: import type { AppRouter } from "@scopesnap/api".',
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
);
