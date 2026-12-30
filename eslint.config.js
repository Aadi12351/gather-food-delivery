import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
export default [
 {ignores:['**/node_modules/**','**/dist/**','coverage/**','reports/**']},
 {files:['**/*.js','**/*.jsx'],languageOptions:{ecmaVersion:2022,sourceType:'module',globals:{...globals.node,...globals.browser},parserOptions:{ecmaFeatures:{jsx:true}}},plugins:{react},rules:{...js.configs.recommended.rules,'react/jsx-uses-vars':'error','react/jsx-uses-react':'error','no-unused-vars':['error',{argsIgnorePattern:'^_',caughtErrorsIgnorePattern:'^_',ignoreRestSiblings:true}]}}
];
