import js from "@eslint/js";
import tseslint from "typescript-eslint";
import svelte from "eslint-plugin-svelte";
import prettier from "eslint-plugin-prettier";
import globals from "globals";

export default tseslint.config(
	{
		ignores: [
			"node_modules/",
			"build/",
			"main.js",
			"**/*.js",
			"**/*.mjs",
			"src/dg-testVault/",
		],
	},
	js.configs.recommended,
	...tseslint.configs.recommended,
	...svelte.configs.recommended,
	{
		languageOptions: {
			globals: globals.browser,
			sourceType: "module",
		},
		plugins: { prettier },
		rules: {
			"prettier/prettier": "error",
			"@typescript-eslint/ban-ts-comment": "warn",
			"@typescript-eslint/no-unused-vars": [
				"error",
				{
					argsIgnorePattern: "^_",
					varsIgnorePattern: "^_",
					caughtErrorsIgnorePattern: "^_",
				},
			],
			"@typescript-eslint/no-explicit-any": ["error"],
			// allow prettier to use SmartTabs
			"no-mixed-spaces-and-tabs": "off",
			"padding-line-between-statements": [
				"warn",
				{
					blankLine: "always",
					prev: "*",
					next: [
						"return",
						"if",
						"multiline-const",
						"function",
						"multiline-expression",
						"multiline-let",
						"block-like",
					],
				},
				{
					blankLine: "always",
					prev: ["function"],
					next: "*",
				},
			],
			"svelte/no-at-html-tags": "off",
		},
	},
	{
		files: ["**/*.svelte", "**/*.svelte.ts"],
		languageOptions: {
			parserOptions: {
				parser: tseslint.parser,
				extraFileExtensions: [".svelte"],
			},
		},
	},
);
