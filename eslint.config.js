// ESLint 9 flat config — correctness only, no style rules (codebase style is mixed).
// TypeScript files are parsed with typescript-eslint; bare specifiers
// (three, cannon-es) are bundled by Vite, and ESLint core no-undef does not
// need to resolve imports, and there is intentionally no import plugin.
import tseslint from 'typescript-eslint';

export default [
  {
    ignores: ['node_modules/**', 'dist/**', 'public/**'],
  },
  {
    files: ['src/**/*.ts', 'tools/crashlab.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
      // Hand-listed browser/node globals actually used in src/ (grepped).
      // AudioContext also appears as a type-only reference and
      // webkitAudioContext is reached via window.*; setInterval/clearInterval
      // are not yet used as free variables; all listed read-only for uniformity.
      globals: {
        window: 'readonly',
        document: 'readonly',
        localStorage: 'readonly',
        console: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        requestAnimationFrame: 'readonly',
        URLSearchParams: 'readonly',
        fetch: 'readonly',
        location: 'readonly',
        innerWidth: 'readonly',
        innerHeight: 'readonly',
        devicePixelRatio: 'readonly',
        addEventListener: 'readonly',
        performance: 'readonly',
        AudioContext: 'readonly',
        webkitAudioContext: 'readonly',
        process: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    rules: {
      // Off for TS: strict tsc already reports undefined names, and the core
      // rule false-positives on type-only names (HTMLElement, AudioBuffer...).
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { args: 'after-used', varsIgnorePattern: '^_', argsIgnorePattern: '^_' },
      ],
      eqeqeq: ['warn', 'smart'],
      'prefer-const': 'warn',
      'no-var': 'error',
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-empty': ['warn', { allowEmptyCatch: true }],
    },
  },
];
