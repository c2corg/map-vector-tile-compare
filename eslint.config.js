import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const noHtmlInjection = [
  'error',
  { object: 'document', property: 'write', message: 'Never write HTML strings into the page.' },
]

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'playwright-report/', 'test-results/', 'public/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      // D8 / §10: tile, style and URL values must never reach the DOM as HTML.
      'no-restricted-properties': noHtmlInjection,
      'no-restricted-syntax': [
        'error',
        {
          selector: 'AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]',
          message: 'Use textContent / the h() helper (src/ui/dom.ts); innerHTML is banned (XSS).',
        },
        {
          selector: 'CallExpression[callee.property.name=/^(insertAdjacentHTML|setHTML|createContextualFragment)$/]',
          message: 'Build DOM nodes instead of HTML strings (XSS).',
        },
      ],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
)
