import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'

export default [
  {ignores:['dist/**','node_modules/**','tmp/**','.wrangler/**','shared/pdf-fonts.ts']},
  ...tseslint.configs.recommended,
  {files:['**/*.{ts,tsx,js,mjs}'],rules:{...eslint.configs.recommended.rules,
    'no-undef':'off','no-unused-vars':'off','no-control-regex':'off',
    '@typescript-eslint/no-unused-vars':['error',{argsIgnorePattern:'^_'}]
  }}
]

