import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'cpanel-package/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
