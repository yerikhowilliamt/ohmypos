// @ts-check
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';

/**
 * Shared overrides for `apps/web`. Not a full baseline: Next's own configs
 * already register typescript-eslint, so `apps/web` composes them first.
 */
export const nextOverrides = [
  eslintPluginPrettierRecommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      'prettier/prettier': ['error', { endOfLine: 'auto' }],
      // DEBT-071 / ERR-048: a dashed prop like `<Card bg-surface-muted>` lands in
      // `...props`, so TypeScript cannot see it. Not in packages/ui: that preset
      // does not register eslint-plugin-react (a dependency change).
      'react/no-unknown-property': 'error',
    },
  },
];

export default nextOverrides;
