const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const prettier = require('eslint-config-prettier/flat');

module.exports = defineConfig([
  expoConfig,
  prettier,
  { ignores: ['dist/*', '.expo/*', 'node_modules/*'] },
  {
    // Architecture rule: Supabase SDK only inside the Supabase adapter.
    files: ['**/*.{ts,tsx}'],
    ignores: ['src/services/api/supabase/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@supabase/supabase-js',
              message: 'Import only from src/services/api/supabase/.',
            },
          ],
        },
      ],
    },
  },
]);
