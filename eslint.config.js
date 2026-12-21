import { defineConfig } from 'eslint/config';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import playwright from 'eslint-plugin-playwright';
import prettier from 'eslint-config-prettier';

export default defineConfig(
  {
    ignores: [
      'node_modules/',
      'playwright-report/',
      'test-results/',
      'blob-report/',
      'evidencias/',
      '.github/modernize/.runtime/',
    ],
  },

  js.configs.recommended,

  // Rules that use TypeScript types. The most important one for tests is
  // `no-floating-promises`: it catches async calls without `await`, which can
  // let a test finish before its checks run and pass without validating anything.
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    // JavaScript configuration files are not part of the TypeScript project.
    files: ['**/*.{js,mjs}'],
    extends: [tseslint.configs.disableTypeChecked],
  },

  // Playwright best practices: `expect` without `await`, tests without assertions,
  // accidentally retained `test.only`, conditionals inside tests, and more.
  {
    files: ['tests/**/*.ts'],
    extends: [playwright.configs['flat/recommended']],
    rules: {
      // Only these tags are allowed. A typo would otherwise cause a test
      // to silently disappear from filtered runs without producing an error.
      'playwright/valid-test-tags': [
        'error',
        {
          allowedTags: ['@regression', '@critical', '@smoke', '@desafio-tecnico'],
        },
      ],
    },
  },

  // Disables style rules that conflict with Prettier, which handles formatting.
  prettier,
);
