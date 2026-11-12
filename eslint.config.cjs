module.exports = [
  {
    ignores: ['**/node_modules/**', 'public/vendor/**', '**/uploads/**']
  },
  {
    files: ['**/*.{js,cjs,mjs}'],
    rules: {
      'no-var': 'error',
      'no-new-wrappers': 'error',
      'no-eval': 'error',
      'prefer-const': 'warn'
    }
  },
  {
    files: ['src/**/*.js', 'scripts/**/*.js'],
    languageOptions: { sourceType: 'commonjs' }
  },
  {
    files: ['public/**/*.js', 'keycloak-theme/**/*.js', 'ocrtest_lab/public/**/*.js'],
    languageOptions: { sourceType: 'script' }
  }
];
