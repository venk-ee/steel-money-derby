// ESLint 9 flat config — correctness only, no style rules (codebase style is mixed).
// Bare specifiers (three, cannon-es) are importmap-resolved at runtime; ESLint core
// no-undef does not need to resolve imports, and there is intentionally no import plugin.
export default [
  {
    ignores: ['node_modules/**', 'assets/**'],
  },
  {
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      // Hand-listed browser globals actually used in src/ (grepped).
      // AudioContext/webkitAudioContext are currently reached via window.*,
      // console/setInterval/clearInterval are not yet used as free variables;
      // all listed read-only for uniformity.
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
      },
    },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': [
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
